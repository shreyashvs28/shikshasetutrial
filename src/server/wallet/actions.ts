"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import { type FormState, formValues } from "@/lib/form-state"
import { formatINR } from "@/lib/format"
import { normalizeUpiId, PAYOUT_MIN_PAISE, PAYOUTS_PER_DAY } from "@/lib/payouts"
import { parseWholeRupees } from "@/lib/validation/admin"
import { fieldErrors } from "@/lib/validation/auth"
import { requireStudent } from "@/server/auth/session"
import { consumeFixedWindow, rateLimitKey } from "@/server/rate-limit"

import { requestPayout } from "./payouts"

const payoutSchema = z.object({
  amount: z
    .string()
    .max(20, { error: "Enter the amount in whole rupees." })
    .transform((value, ctx) => {
      const paise = parseWholeRupees(value)
      if (paise === null || paise < PAYOUT_MIN_PAISE) {
        ctx.addIssue({
          code: "custom",
          message: `Enter whole rupees, at least ${formatINR(PAYOUT_MIN_PAISE)}.`,
        })
        return z.NEVER
      }
      return paise
    }),
  upiId: z
    .string()
    .max(100, { error: "That UPI ID is too long." })
    .transform((value, ctx) => {
      const upiId = normalizeUpiId(value)
      if (!upiId) {
        ctx.addIssue({ code: "custom", message: "Enter your UPI ID, for example yourname@okaxis." })
        return z.NEVER
      }
      return upiId
    }),
})

/** "Withdraw to UPI" on the student dashboard. */
export async function requestPayoutAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user, profile } = await requireStudent()
  const values = formValues(formData, ["amount", "upiId"])
  const rejected = (detail: { message?: string; fieldErrors?: Record<string, string> }) =>
    ({ status: "error", ...detail, values, submittedAt: Date.now() }) as const

  // Money leaves the platform: only from an email address the student has confirmed.
  if (!user.emailVerified) {
    return rejected({
      message:
        "Confirm your email address first. Use the link we emailed you, or ask for a new one at the top of this page.",
    })
  }
  const parsed = payoutSchema.safeParse({ amount: values.amount ?? "", upiId: values.upiId ?? "" })
  if (!parsed.success) return rejected({ fieldErrors: fieldErrors(parsed.error) })
  const { amount, upiId } = parsed.data

  const limit = await consumeFixedWindow(rateLimitKey("user:payout-request", user.id), {
    windowSeconds: 24 * 60 * 60,
    max: PAYOUTS_PER_DAY,
  })
  if (!limit.allowed) return rejected({ message: "Too many requests today. Try again tomorrow." })

  const result = await requestPayout({
    student: { userId: user.id, studentId: profile.id, name: user.name },
    amountPaise: amount,
    upiId,
  })
  if (result.ok) {
    refresh()
    return {
      status: "success",
      message: `Request sent. We'll send ${formatINR(amount)} to ${upiId} and let you know, usually within 2 working days.`,
      submittedAt: Date.now(),
    }
  }
  switch (result.reason) {
    case "ALREADY_OPEN":
      return rejected({ message: "You already have a withdrawal waiting. Wait for it to be sent." })
    case "NOT_ENOUGH":
      return rejected({
        fieldErrors: {
          amount:
            result.availablePaise !== undefined
              ? `You can withdraw up to ${formatINR(result.availablePaise)} now.`
              : "That's more than you can withdraw now.",
        },
      })
    case "TOO_SMALL":
      return rejected({ fieldErrors: { amount: `At least ${formatINR(PAYOUT_MIN_PAISE)}.` } })
    case "FAILED":
      return rejected({ message: "We couldn't send your request. Try again in a moment." })
  }
}
