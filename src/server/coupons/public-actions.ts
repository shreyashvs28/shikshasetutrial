"use server"

import { z } from "zod"

import type { CouponStatus } from "@/generated/prisma/enums"
import { normalizeCouponCode } from "@/lib/codes"
import { consumeClientLimit } from "@/server/client-limit"

import { publicCouponStatus } from "./public-status"

export type PublicCouponCheckState =
  | { status: "idle" }
  | { status: "invalid"; submittedAt: number }
  | { status: "limited"; submittedAt: number }
  | { status: "not-found"; code: string; submittedAt: number }
  | { status: "found"; code: string; couponStatus: CouponStatus; submittedAt: number }

/**
 * Checks per visitor (by IP address). Codes have 50 random bits, so guessing one is
 * hopeless anyway; the limit keeps the check from being used to load the database.
 */
const CHECK_LIMITS = [
  { windowSeconds: 60, max: 10 },
  { windowSeconds: 24 * 60 * 60, max: 100 },
] as const

const checkSchema = z.object({ code: z.string().max(200) })

/**
 * The public "Check a coupon" form. Sent as a POST so the code stays out of the URL,
 * browser history and server logs. Answers with the status only. Not written to the
 * activity log: it reveals nothing about a person, and logging it would let anyone fill
 * the log.
 */
export async function checkPublicCouponAction(
  _previous: PublicCouponCheckState,
  formData: FormData,
): Promise<PublicCouponCheckState> {
  const submittedAt = Date.now()
  const parsed = checkSchema.safeParse({ code: formData.get("code") ?? "" })
  const code = parsed.success ? normalizeCouponCode(parsed.data.code) : null
  // A malformed code never reaches the database, so it doesn't count against the limit.
  if (!code) return { status: "invalid", submittedAt }

  const limit = await consumeClientLimit("public-coupon-status", CHECK_LIMITS)
  if (!limit.allowed) return { status: "limited", submittedAt }

  const couponStatus = await publicCouponStatus(code, new Date())
  return couponStatus
    ? { status: "found", code, couponStatus, submittedAt }
    : { status: "not-found", code, submittedAt }
}
