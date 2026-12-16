"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import { parseRupees } from "@/lib/class-leads"
import { COUPON_STATUSES, type CouponStatus } from "@/lib/coupon-status"
import { logActivity } from "@/server/activity"
import { reportError } from "@/server/monitoring"
import { consumeFixedWindow, rateLimitKey } from "@/server/rate-limit"
import { uploadReceiptObject } from "@/server/storage/receipts"
import {
  applyTransition,
  getTransitionRule,
  NOTE_MAX_LENGTH,
  RECEIPT_MAX_LENGTH,
  type TransitionRequest,
  TransitionError,
  transitionEnrollment,
} from "@/server/coupons/state-machine"
import { db } from "@/server/db"

import { checkCoupon, type CouponCheck } from "./leads"
import { couponLookupEntry } from "./lookups"
import {
  attachReceipt,
  discardStoredReceipt,
  pickedFile,
  prepareReceipt,
  type PreparedReceipt,
  recordReceipt,
} from "./receipts"
import { classActor, getClassScope } from "./scope"

/**
 * Class staff actions. Each one starts from getClassScope() (the signed-in class
 * member's own class) and changes statuses only through the state machine, which also
 * refuses another class's admissions.
 */

export type LeadActionState =
  | { status: "idle" }
  | { status: "success"; message: string; submittedAt: number }
  | {
      status: "error"
      message?: string
      fieldErrors?: Record<string, string>
      /** What was submitted, so the form can be shown again as typed. */
      values: Record<string, string>
      submittedAt: number
    }

const DONE: Partial<Record<CouponStatus, string>> = {
  APPLIED: "Marked as applied. The student can see it in their account.",
  ADMITTED: "Marked as admitted. Record the fee once it’s paid.",
  REJECTED: "Application declined. The student has been told why.",
  FEE_PAID: "Fee recorded. The admission is complete.",
  CANCELLED: "Marked as withdrawn.",
}

const status = z.enum(COUPON_STATUSES)

const updateSchema = z.object({
  enrollmentId: z.uuid(),
  from: status,
  to: status,
  note: z
    .string()
    .trim()
    .max(NOTE_MAX_LENGTH, {
      error: `Keep the note under ${NOTE_MAX_LENGTH.toLocaleString("en-IN")} characters.`,
    })
    .optional(),
  idChecked: z.literal("on").optional(),
  amount: z.string().max(20).optional(),
  receiptNumber: z
    .string()
    .trim()
    .max(RECEIPT_MAX_LENGTH, {
      error: `Up to ${RECEIPT_MAX_LENGTH} characters.`,
    })
    .optional(),
})

function textValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {}
  for (const key of ["enrollmentId", "from", "to", "note", "amount", "receiptNumber"]) {
    const value = formData.get(key)
    if (typeof value === "string") values[key] = value
  }
  return values
}

/**
 * Moves a lead to its next status: applied (after an ID check), admitted, declined
 * (with a reason), fee paid (amount, receipt number, optional receipt file) or
 * withdrawn (with a reason). Re-renders the page on success.
 */
export async function updateLeadStatusAction(
  _previous: LeadActionState,
  formData: FormData,
): Promise<LeadActionState> {
  const scope = await getClassScope()
  const values = textValues(formData)
  const rejected = (errors: { message?: string; fieldErrors?: Record<string, string> }) =>
    ({ status: "error", ...errors, values, submittedAt: Date.now() }) as const

  const parsed = updateSchema.safeParse({
    ...values,
    idChecked: formData.get("idChecked") ?? undefined,
    note: values.note || undefined,
    amount: values.amount || undefined,
    receiptNumber: values.receiptNumber || undefined,
  })
  if (!parsed.success) {
    const issues = Object.fromEntries(
      parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
    )
    const known = ["note", "amount", "receiptNumber"].some((key) => key in issues)
    return rejected(
      known
        ? { fieldErrors: issues }
        : { message: "Something went wrong. Reload the page and try again." },
    )
  }
  const input = parsed.data

  // Only changes a class may make (the state machine checks again).
  if (!getTransitionRule(input.from, input.to)?.actors.includes("CLASS")) {
    return rejected({ message: "That change isn’t available for this coupon." })
  }
  if (input.to === "APPLIED" && !input.idChecked) {
    return rejected({
      fieldErrors: { idChecked: "Check the student’s photo ID first, then tick the box." },
    })
  }
  if ((input.to === "REJECTED" || input.to === "CANCELLED") && !input.note) {
    return rejected({
      fieldErrors: {
        note:
          input.to === "REJECTED"
            ? "Say why the application is declined. The student sees this."
            : "Say why the student withdrew.",
      },
    })
  }

  let fee: TransitionRequest["fee"]
  let prepared: PreparedReceipt | null = null
  if (input.to === "FEE_PAID") {
    const amount = parseRupees(input.amount ?? "")
    const errors: Record<string, string> = {}
    if (amount === null) errors.amount = "Enter the amount collected in rupees, e.g. 38250."
    if (!input.receiptNumber) errors.receiptNumber = "Enter the number on the class’s receipt."
    const file = pickedFile(formData.get("receipt"))
    if (file && Object.keys(errors).length === 0) {
      const checked = await prepareReceipt(scope, input.enrollmentId, file)
      if (!checked.ok) errors.receipt = checked.message
      else prepared = checked.receipt
    }
    if (Object.keys(errors).length > 0) return rejected({ fieldErrors: errors })
    fee = { amountCollectedPaise: amount!, receiptNumber: input.receiptNumber! }
  }

  const request: TransitionRequest = {
    enrollmentId: input.enrollmentId,
    from: input.from,
    to: input.to,
    actor: classActor(scope),
    note: input.note ?? null,
    fee,
  }

  if (!prepared) {
    const result = await transitionEnrollment(request)
    if (!result.ok) {
      if (result.reason === "STALE") refresh()
      if (
        result.reason === "FEE_DETAILS" &&
        input.to === "FEE_PAID" &&
        result.message.includes("note")
      ) {
        return rejected({ fieldErrors: { note: result.message } })
      }
      if (result.reason === "NOTE_REQUIRED")
        return rejected({ fieldErrors: { note: result.message } })
      return rejected({ message: result.message })
    }
    refresh()
    return { status: "success", message: DONE[input.to] ?? "Updated.", submittedAt: Date.now() }
  }

  // Fee paid with a receipt file: store the file, then record the fee and the file
  // together. If either part fails the status stays as it was and the file is removed.
  try {
    await uploadReceiptObject(prepared.storagePath, prepared.bytes, prepared.contentType)
  } catch (error) {
    void reportError(error, { source: "receipts", action: "upload" })
    return rejected({
      fieldErrors: {
        receipt: "The receipt couldn’t be uploaded. Try again, or record the fee without it.",
      },
    })
  }
  try {
    await db.$transaction(async (tx) => {
      await applyTransition(tx, request)
      await recordReceipt(tx, scope, input.enrollmentId, prepared)
    })
  } catch (error) {
    await discardStoredReceipt(prepared)
    if (error instanceof TransitionError) {
      if (error.reason === "STALE") refresh()
      if (error.reason === "FEE_DETAILS" && error.message.includes("note")) {
        return rejected({ fieldErrors: { note: error.message } })
      }
      return rejected({ message: error.message })
    }
    void reportError(error, {
      source: "class",
      action: "fee-with-receipt",
      enrollmentId: input.enrollmentId,
    })
    return rejected({ message: "We couldn’t record the fee. Try again in a moment." })
  }
  refresh()
  return { status: "success", message: DONE.FEE_PAID!, submittedAt: Date.now() }
}

const attachSchema = z.object({ enrollmentId: z.uuid() })

/** Adds a receipt file to an admission that is already fee paid. */
export async function attachReceiptAction(
  _previous: LeadActionState,
  formData: FormData,
): Promise<LeadActionState> {
  const scope = await getClassScope()
  const values = textValues(formData)
  const rejected = (fieldErrors: Record<string, string>) =>
    ({ status: "error", fieldErrors, values, submittedAt: Date.now() }) as const
  const parsed = attachSchema.safeParse(values)
  if (!parsed.success) return rejected({ receipt: "Reload the page and try again." })
  const file = pickedFile(formData.get("receipt"))
  if (!file) return rejected({ receipt: "Choose the receipt photo or PDF." })

  const result = await attachReceipt(scope, parsed.data.enrollmentId, file)
  if (!result.ok) return rejected({ receipt: result.message })
  refresh()
  return { status: "success", message: "Receipt attached.", submittedAt: Date.now() }
}

export type CouponCheckResult =
  | { status: "invalid" }
  | { status: "limited" }
  | { status: "not-found"; code: string }
  | { status: "found"; lead: CouponCheck }

/** Coupon checks per staff member per minute: plenty for a front desk, too few to guess codes. */
const CHECK_LIMIT = { windowSeconds: 60, max: 60 }

/** The instant coupon check, among this class's coupons only. */
export async function checkCouponAction(input: string): Promise<CouponCheckResult> {
  const scope = await getClassScope()
  const typed = z.string().max(200).safeParse(input)
  if (!typed.success) return { status: "invalid" }
  const limit = await consumeFixedWindow(
    rateLimitKey("user:coupon-check", scope.userId),
    CHECK_LIMIT,
  )
  if (!limit.allowed) return { status: "limited" }
  const { code, lead } = await checkCoupon(scope, typed.data, new Date())
  if (!code) return { status: "invalid" }
  // Recorded before the result is shown: no student's details without a trace.
  await logActivity(db, couponLookupEntry(scope, code, lead, "typed"))
  return lead ? { status: "found", lead } : { status: "not-found", code }
}
