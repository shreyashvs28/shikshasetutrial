"use server"

import type { Route } from "next"
import { refresh, updateTag } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import { parseRupees } from "@/lib/class-leads"
import { COUPON_STATUSES } from "@/lib/coupon-status"
import { type FormState, formValues } from "@/lib/form-state"
import { FRAUD_NOTE_MAX, FRAUD_SUMMARY_LENGTH } from "@/lib/fraud"
import { normalizePayoutReference } from "@/lib/payouts"
import { logActivity } from "@/server/activity"
import { requireAdmin } from "@/server/auth/session"
import {
  applyTransition,
  getTransitionRule,
  NOTE_MAX_LENGTH,
  RECEIPT_MAX_LENGTH,
  TransitionError,
} from "@/server/coupons/state-machine"
import { db } from "@/server/db"
import {
  FraudReviewError,
  raiseManualFlag,
  reviewFlag,
  scanFraudSignals,
} from "@/server/fraud/review"
import { reportError } from "@/server/monitoring"
import { consumeFixedWindow, rateLimitKey } from "@/server/rate-limit"
import { CATALOG_TAG, classTag } from "@/server/queries/catalog"
import { markPayoutPaid, PayoutReviewError, rejectPayout } from "@/server/wallet/payouts"

import { recordAdminAction } from "./audit"
import { ClassChangeError } from "./classes"

/**
 * Admin server actions for enrollments, the fraud queue and payouts. Each starts with
 * requireAdmin() and writes its audit record in the same transaction as the change.
 */

const now = () => Date.now()
const error = (
  values: Record<string, string>,
  detail: { message?: string; fieldErrors?: Record<string, string> },
): FormState => ({ status: "error", ...detail, values, submittedAt: now() })
const success = (message: string): FormState => ({ status: "success", message, submittedAt: now() })

function knownFailure(values: Record<string, string>, cause: unknown, what: string): FormState {
  if (
    cause instanceof FraudReviewError ||
    cause instanceof PayoutReviewError ||
    cause instanceof ClassChangeError
  ) {
    return error(
      values,
      cause.field ? { fieldErrors: { [cause.field]: cause.message } } : { message: cause.message },
    )
  }
  if (cause instanceof TransitionError) {
    if (cause.reason === "STALE") refresh()
    if (cause.reason === "NOTE_REQUIRED")
      return error(values, { fieldErrors: { note: cause.message } })
    if (cause.reason === "FEE_DETAILS") {
      return error(values, {
        fieldErrors: cause.message.includes("note")
          ? { note: cause.message }
          : { amount: cause.message },
      })
    }
    return error(values, { message: cause.message })
  }
  void reportError(cause, { source: "admin", action: what })
  return error(values, { message: "That didn't save. Try again in a moment." })
}

// ---------------------------------------------------------------------------
// Enrollments
// ---------------------------------------------------------------------------

const status = z.enum(COUPON_STATUSES)
const transitionSchema = z.object({
  enrollmentId: z.uuid(),
  from: status,
  to: status,
  note: z
    .string()
    .trim()
    .min(1, { error: "Say why. Admin changes always need a note; the student may see it." })
    .max(NOTE_MAX_LENGTH, { error: `Keep it under ${NOTE_MAX_LENGTH} characters.` }),
  amount: z.string().max(20).optional(),
  receiptNumber: z.string().trim().max(RECEIPT_MAX_LENGTH).optional(),
})

/** An admin override of a coupon's status, through the state machine. */
export async function adminTransitionAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const parsed = transitionSchema.safeParse(values)
  if (!parsed.success) {
    const issues = Object.fromEntries(
      parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
    )
    return issues.note
      ? error(values, { fieldErrors: { note: issues.note } })
      : error(values, { message: "Reload the page and try again." })
  }
  const input = parsed.data
  if (!getTransitionRule(input.from, input.to)?.actors.includes("ADMIN")) {
    return error(values, { message: "That change isn't available for this coupon." })
  }

  let fee: { amountCollectedPaise: number; receiptNumber: string } | undefined
  if (input.to === "FEE_PAID") {
    const amount = parseRupees(input.amount ?? "")
    const errors: Record<string, string> = {}
    if (amount === null) errors.amount = "Enter the amount collected in rupees."
    if (!input.receiptNumber) errors.receiptNumber = "Enter the class's receipt number."
    if (Object.keys(errors).length > 0) return error(values, { fieldErrors: errors })
    fee = { amountCollectedPaise: amount!, receiptNumber: input.receiptNumber! }
  }

  try {
    await db.$transaction(async (tx) => {
      const applied = await applyTransition(tx, {
        enrollmentId: input.enrollmentId,
        from: input.from,
        to: input.to,
        actor: { role: "ADMIN", userId: user.id },
        note: input.note,
        fee,
      })
      const enrollment = await tx.enrollment.findUnique({
        where: { id: input.enrollmentId },
        select: { partnerId: true },
      })
      await recordAdminAction(tx, user.id, {
        action: "ENROLLMENT_STATUS_CHANGED",
        target: { type: "ENROLLMENT", id: input.enrollmentId },
        partnerId: enrollment?.partnerId,
        reason: input.note,
        before: { status: input.from },
        after: {
          status: input.to,
          seq: applied.seq,
          amountCollectedPaise: fee?.amountCollectedPaise,
          receiptNumber: fee?.receiptNumber,
        },
      })
    })
  } catch (cause) {
    return knownFailure(values, cause, "change enrollment status")
  }
  refresh()
  return success("Status changed. The student has been notified.")
}

// ---------------------------------------------------------------------------
// Fraud queue
// ---------------------------------------------------------------------------

const flagSchema = z.object({
  subjectType: z.enum(["ENROLLMENT", "CLASS", "PAYOUT", "REFERRAL"]),
  subjectId: z.uuid(),
  summary: z
    .string()
    .trim()
    .min(FRAUD_SUMMARY_LENGTH.min, { error: "Say what looks wrong, in a sentence or two." })
    .max(FRAUD_SUMMARY_LENGTH.max, {
      error: `Keep it under ${FRAUD_SUMMARY_LENGTH.max} characters.`,
    }),
})

/** "Flag for review": a manual item in the fraud queue. */
export async function raiseFlagAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const parsed = flagSchema.safeParse(values)
  if (!parsed.success) {
    const summary = parsed.error.issues.find((issue) => issue.path[0] === "summary")
    return summary
      ? error(values, { fieldErrors: { summary: summary.message } })
      : error(values, { message: "Reload the page and try again." })
  }
  let id: string
  try {
    const flag = await raiseManualFlag({
      adminId: user.id,
      subject: { type: parsed.data.subjectType, id: parsed.data.subjectId },
      summary: parsed.data.summary,
    })
    id = flag.id
  } catch (cause) {
    return knownFailure(values, cause, "raise flag")
  }
  redirect(`/admin/fraud/${id}?raised=1` as Route)
}

const reviewSchema = z.object({
  flagId: z.uuid(),
  outcome: z.enum(["DISMISSED", "CONFIRMED"], { error: "Choose dismiss or confirm." }),
  note: z
    .string()
    .trim()
    .min(5, { error: "Write what you found. It's saved with the decision." })
    .max(FRAUD_NOTE_MAX, { error: `Keep it under ${FRAUD_NOTE_MAX} characters.` }),
})

export async function reviewFlagAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const parsed = reviewSchema.safeParse(values)
  if (!parsed.success) {
    const issues = Object.fromEntries(
      parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
    )
    return error(values, { fieldErrors: issues })
  }
  try {
    const result = await reviewFlag({
      admin: { role: "ADMIN", userId: user.id },
      flagId: parsed.data.flagId,
      outcome: parsed.data.outcome,
      note: parsed.data.note,
      fixes: {
        cancelAdmission: values.cancelAdmission === "on",
        voidReferral: values.voidReferral === "on",
        suspendClass: values.suspendClass === "on",
      },
    })
    if (result.classSlug) {
      updateTag(CATALOG_TAG)
      updateTag(classTag(result.classSlug))
    }
  } catch (cause) {
    return knownFailure(values, cause, "review flag")
  }
  redirect(`/admin/fraud/${parsed.data.flagId}?reviewed=1` as Route)
}

/** "Check now": runs the automatic rules. Limited so a stuck button can't hammer the database. */
export async function scanFraudAction(
  _previous: FormState,
  _formData: FormData,
): Promise<FormState> {
  const { user } = await requireAdmin()
  const limit = await consumeFixedWindow(rateLimitKey("admin:fraud-scan", user.id), {
    windowSeconds: 60,
    max: 3,
  })
  if (!limit.allowed) return error({}, { message: "Checked a moment ago. Try again in a minute." })
  try {
    const report = await scanFraudSignals()
    await logActivity(db, {
      action: "FRAUD_SCAN_RUN",
      actor: { role: "ADMIN", userId: user.id },
      details: { found: report.found, raised: report.raised },
    })
    refresh()
    return success(
      report.raised === 0
        ? "Checked. Nothing new to review."
        : `Checked. ${report.raised} new item${report.raised === 1 ? "" : "s"} added to the queue.`,
    )
  } catch (cause) {
    return knownFailure({}, cause, "fraud scan")
  }
}

// ---------------------------------------------------------------------------
// Payouts
// ---------------------------------------------------------------------------

const markPaidSchema = z.object({
  payoutId: z.uuid(),
  reference: z
    .string()
    .max(60)
    .transform((value, ctx) => {
      const reference = normalizePayoutReference(value)
      if (!reference) {
        ctx.addIssue({
          code: "custom",
          message: "Enter the bank reference (UTR): 6 to 30 letters and digits.",
        })
        return z.NEVER
      }
      return reference
    }),
  confirmSent: z.literal("on", { error: "Tick this once the money has actually been sent." }),
})

export async function markPayoutPaidAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const parsed = markPaidSchema.safeParse({
    payoutId: values.payoutId ?? "",
    reference: values.reference ?? "",
    confirmSent: values.confirmSent ?? "",
  })
  if (!parsed.success) {
    const fields = Object.fromEntries(
      parsed.error.issues
        .filter((issue) => issue.path[0] !== "payoutId")
        .map((issue) => [String(issue.path[0]), issue.message]),
    )
    return parsed.error.issues.some((issue) => issue.path[0] === "payoutId")
      ? error(values, { message: "Reload the page and try again." })
      : error(values, { fieldErrors: fields })
  }
  const { payoutId, reference } = parsed.data
  try {
    await markPayoutPaid({ adminId: user.id, payoutId, reference })
  } catch (cause) {
    return knownFailure(values, cause, "mark payout paid")
  }
  refresh()
  return success("Marked as paid. The student has been told.")
}

export async function rejectPayoutAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const parsed = z
    .object({
      payoutId: z.uuid(),
      note: z
        .string()
        .trim()
        .min(5, { error: "Tell the student why. They see this." })
        .max(500, { error: "Keep it under 500 characters." }),
    })
    .safeParse(values)
  if (!parsed.success) {
    const note = parsed.error.issues.find((issue) => issue.path[0] === "note")
    return note
      ? error(values, { fieldErrors: { note: note.message } })
      : error(values, { message: "Reload the page and try again." })
  }
  try {
    await rejectPayout({ adminId: user.id, payoutId: parsed.data.payoutId, note: parsed.data.note })
  } catch (cause) {
    return knownFailure(values, cause, "reject payout")
  }
  refresh()
  return success("Rejected. The money is back in the student's wallet.")
}
