"use server"

import type { Route } from "next"
import { redirect } from "next/navigation"
import { z } from "zod"

import { loginPath } from "@/lib/auth-routes"
import { isLapsed } from "@/lib/coupon-status"
import { normalizeIndianMobile } from "@/lib/phone"
import { logActivity } from "@/server/activity"
import { getSession, requireStudent } from "@/server/auth/session"
import { db } from "@/server/db"
import { databaseError } from "@/server/db/errors"
import { consumeFixedWindow, rateLimitKey } from "@/server/rate-limit"

import { findActiveCoupon, issueCoupon } from "./issue"

export type GetCouponState =
  | { status: "idle" }
  | {
      status: "error"
      message: string
      /** Set when the problem is the mobile number field. */
      field?: "phone"
      /** The number as typed, so the form can show it again. */
      phone?: string
      submittedAt: number
    }

/** New coupons per student per day. Generous for real use, a wall for scripted abuse. */
const DAILY_COUPON_LIMIT = { windowSeconds: 24 * 60 * 60, max: 10 }
/**
 * Tries at saving a first mobile number per student per day. "Already on another
 * account" tells whether a number is registered, so this can't be asked without limit.
 */
const PHONE_SAVE_LIMIT = { windowSeconds: 24 * 60 * 60, max: 10 }

const slug = z.string().regex(/^[a-z0-9-]{1,80}$/)
const paise = z.coerce.number().int().nonnegative().max(2_147_483_647)

const getCouponSchema = z.object({
  classSlug: slug,
  courseSlug: slug,
  courseId: z.uuid(),
  baseFeePaise: paise,
  discountBps: z.coerce.number().int().min(1).max(7500),
  finalFeePaise: paise,
  /** Only sent by students who haven't given a mobile number yet. */
  phone: z.string().max(40).optional(),
})

const MESSAGES = {
  UNAVAILABLE: "This course isn't accepting new coupons right now. Pick another course or class.",
  PRICE_CHANGED: "The fee for this course has just changed. Reload the page to see the new price.",
  FAILED: "We couldn't create your coupon. Try again in a moment.",
  RATE_LIMITED:
    "You've created a lot of coupons today. Try again tomorrow, or open one from your dashboard.",
  INVALID: "Choose a course and try again.",
} as const

const failed = (reason: keyof typeof MESSAGES): GetCouponState => ({
  status: "error",
  message: MESSAGES[reason],
  submittedAt: Date.now(),
})

const phoneFailed = (message: string, phone: string): GetCouponState => ({
  status: "error",
  message,
  field: "phone",
  phone,
  submittedAt: Date.now(),
})

/**
 * Saves the student's first mobile number. Classes see it for their own leads, so a
 * student must give one before their first coupon. Returns an error state, or null.
 */
async function savePhone(
  student: { studentId: string; userId: string },
  typed: string | undefined,
) {
  const { studentId } = student
  const raw = typed?.trim() ?? ""
  if (!raw) return phoneFailed("Enter your mobile number. The class uses it to reach you.", raw)
  const phone = normalizeIndianMobile(raw)
  if (!phone) {
    return phoneFailed("Enter a 10-digit Indian mobile number, for example 98220 12345.", raw)
  }
  try {
    // Only fills an empty number: a number already on the profile is never replaced here.
    await db.$transaction(async (tx) => {
      const { count } = await tx.studentProfile.updateMany({
        where: { id: studentId, phone: null },
        data: { phone },
      })
      if (count > 0) {
        await logActivity(tx, {
          action: "PHONE_ADDED",
          actor: { role: "STUDENT", userId: student.userId },
          details: { phone: `${phone.slice(0, 5)}*****${phone.slice(-2)}` },
        })
      }
    })
    return null
  } catch (error) {
    if (databaseError(error).code === "23505") {
      return phoneFailed(
        "This number is already on another ClassRefer account. Use your own number, or sign in to that account.",
        raw,
      )
    }
    throw error
  }
}

/** "Get my coupon" on a class page. Students only; everyone else is redirected. */
export async function getCouponAction(
  _previous: GetCouponState,
  formData: FormData,
): Promise<GetCouponState> {
  const parsed = getCouponSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return failed("INVALID")
  const input = parsed.data
  const classPath = `/classes/${input.classSlug}?${new URLSearchParams({ course: input.courseSlug })}`

  // Signed out (or the session ended since the page loaded): sign in, then come back.
  if (!(await getSession())) redirect(loginPath({ next: classPath }))
  const { user, profile } = await requireStudent()

  // Already holding an open coupon for this course: show it instead (no duplicates).
  const existing = await findActiveCoupon(profile.id, input.courseId)
  if (existing && !isLapsed(existing)) {
    redirect(`/student/coupons/${existing.id}?existing=1` as Route)
  }

  if (!profile.phone) {
    const phoneLimit = await consumeFixedWindow(
      rateLimitKey("user:phone-save", user.id),
      PHONE_SAVE_LIMIT,
    )
    if (!phoneLimit.allowed) {
      return phoneFailed(
        "You've tried a lot of numbers today. Try again tomorrow.",
        input.phone ?? "",
      )
    }
    const phoneError = await savePhone({ studentId: profile.id, userId: user.id }, input.phone)
    if (phoneError) return phoneError
  }

  const limit = await consumeFixedWindow(
    rateLimitKey("user:coupon-issue", user.id),
    DAILY_COUPON_LIMIT,
  )
  if (!limit.allowed) return failed("RATE_LIMITED")

  const result = await issueCoupon({
    actor: { role: "STUDENT", userId: user.id, studentId: profile.id },
    courseId: input.courseId,
    shown: {
      baseFeePaise: input.baseFeePaise,
      discountBps: input.discountBps,
      finalFeePaise: input.finalFeePaise,
    },
  })
  if (result.ok) redirect(`/student/coupons/${result.enrollmentId}?new=1` as Route)
  if (result.reason === "ACTIVE_EXISTS")
    redirect(`/student/coupons/${result.enrollmentId}?existing=1` as Route)
  return failed(result.reason)
}
