"use server"

import type { Route } from "next"
import { redirect } from "next/navigation"
import { z } from "zod"

import {
  DISPUTE_CATEGORIES,
  DISPUTE_MESSAGE_LENGTH,
  DISPUTE_REPLY_MAX,
  DISPUTES_PER_DAY,
} from "@/lib/disputes"
import { fieldErrors } from "@/lib/validation/auth"
import { requireAdmin, requireStudent } from "@/server/auth/session"
import { consumeFixedWindow, rateLimitKey } from "@/server/rate-limit"

import { closeDispute, openDispute } from "./disputes"

export type DisputeFormState =
  | { status: "idle" }
  | {
      status: "error"
      message?: string
      fieldErrors?: Record<string, string>
      /** What was submitted, so the form can be shown again as typed. */
      values: Record<string, string>
      submittedAt: number
    }

const rejected = (
  values: Record<string, string>,
  errors: { message?: string; fieldErrors?: Record<string, string> },
): DisputeFormState => ({ status: "error", ...errors, values, submittedAt: Date.now() })

const reportSchema = z.object({
  enrollmentId: z.uuid(),
  category: z.enum(DISPUTE_CATEGORIES, { error: "Choose what the problem is about." }),
  message: z
    .string()
    .trim()
    .min(DISPUTE_MESSAGE_LENGTH.min, {
      error: `Tell us a bit more: at least ${DISPUTE_MESSAGE_LENGTH.min} characters.`,
    })
    .max(DISPUTE_MESSAGE_LENGTH.max, {
      error: `Keep it under ${DISPUTE_MESSAGE_LENGTH.max.toLocaleString("en-IN")} characters.`,
    }),
})

const coupon = (enrollmentId: string, query: string) =>
  `/student/coupons/${enrollmentId}?${query}#problem-reports` as Route

/** "Report a problem" on one of the student's enrollments. */
export async function reportProblemAction(
  _previous: DisputeFormState,
  formData: FormData,
): Promise<DisputeFormState> {
  const { user, profile } = await requireStudent()
  const values = {
    enrollmentId: String(formData.get("enrollmentId") ?? ""),
    category: String(formData.get("category") ?? ""),
    message: String(formData.get("message") ?? ""),
  }
  const parsed = reportSchema.safeParse(values)
  if (!parsed.success) return rejected(values, { fieldErrors: fieldErrors(parsed.error) })

  const limit = await consumeFixedWindow(rateLimitKey("user:dispute-open", user.id), {
    windowSeconds: 24 * 60 * 60,
    max: DISPUTES_PER_DAY,
  })
  if (!limit.allowed) {
    return rejected(values, {
      message: `You can send ${DISPUTES_PER_DAY} reports a day. Try again tomorrow, or email the ClassRefer team if it’s urgent.`,
    })
  }

  const result = await openDispute({
    student: { userId: user.id, studentId: profile.id, name: user.name },
    enrollmentId: parsed.data.enrollmentId,
    category: parsed.data.category,
    message: parsed.data.message,
  })
  if (result.ok) redirect(coupon(parsed.data.enrollmentId, "reported=1"))
  if (result.reason === "ALREADY_OPEN") redirect(coupon(parsed.data.enrollmentId, "open=1"))
  if (result.reason === "NOT_FOUND") redirect("/student/coupons")
  return rejected(values, {
    message:
      result.reason === "INVALID"
        ? "Check your message and try again."
        : "We couldn’t send your report. Try again in a moment.",
  })
}

const closeSchema = z.object({
  disputeId: z.uuid(),
  outcome: z.enum(["RESOLVED", "DISMISSED"], { error: "Choose resolved or dismissed." }),
  reply: z
    .string()
    .trim()
    .min(1, { error: "Write a reply. The student sees it." })
    .max(DISPUTE_REPLY_MAX, {
      error: `Keep it under ${DISPUTE_REPLY_MAX.toLocaleString("en-IN")} characters.`,
    }),
})

/** Admin: closes an open report with a reply to the student. */
export async function closeDisputeAction(
  _previous: DisputeFormState,
  formData: FormData,
): Promise<DisputeFormState> {
  const { user } = await requireAdmin()
  const values = {
    disputeId: String(formData.get("disputeId") ?? ""),
    outcome: String(formData.get("outcome") ?? ""),
    reply: String(formData.get("reply") ?? ""),
  }
  const parsed = closeSchema.safeParse(values)
  if (!parsed.success) return rejected(values, { fieldErrors: fieldErrors(parsed.error) })

  const result = await closeDispute({
    admin: { userId: user.id },
    disputeId: parsed.data.disputeId,
    outcome: parsed.data.outcome,
    reply: parsed.data.reply,
  })
  const page = `/admin/disputes/${parsed.data.disputeId}`
  if (result.ok) redirect(`${page}?closed=1` as Route)
  if (result.reason === "ALREADY_CLOSED") redirect(`${page}?already=1` as Route)
  if (result.reason === "NOT_FOUND") redirect("/admin/disputes")
  return rejected(values, {
    message:
      result.reason === "INVALID"
        ? "Check the reply and try again."
        : "We couldn’t close this report. Try again in a moment.",
  })
}
