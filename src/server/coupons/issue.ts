import "server-only"

import { ACTIVE_COUPON_STATUSES, isLapsed } from "@/lib/coupon-status"
import { generateCouponCode } from "@/lib/codes"
import { db } from "@/server/db"
import { databaseError } from "@/server/db/errors"
import { reportError } from "@/server/monitoring"

import {
  applyTransition,
  openEnrollment,
  type StudentActor,
  SYSTEM_ACTOR,
  TransitionError,
} from "./state-machine"

export type IssueCouponInput = {
  actor: StudentActor
  courseId: string
  /** The price the student saw. The database rejects the coupon if it has changed. */
  shown: { baseFeePaise: number; discountBps: number; finalFeePaise: number }
}

export type IssueCouponResult =
  | { ok: true; enrollmentId: string }
  | { ok: false; reason: "ACTIVE_EXISTS"; enrollmentId: string }
  | { ok: false; reason: "UNAVAILABLE" | "PRICE_CHANGED" | "FAILED" }

const MAX_CODE_ATTEMPTS = 4

/** The student's open coupon for a course (issued, applied or admitted), if any. */
export async function findActiveCoupon(studentId: string, courseId: string) {
  return db.enrollment.findFirst({
    where: { studentId, courseId, status: { in: [...ACTIVE_COUPON_STATUSES] } },
    select: { id: true, status: true, coupon: { select: { expiresAt: true } } },
  })
}

/**
 * Issues a single-use coupon through the state machine. The database does the
 * important work: it snapshots the price from the live course fee and class terms,
 * refuses classes or courses that aren't accepting coupons, and allows one open
 * coupon per student per course.
 *
 * A previous coupon for the course that ran out unused is first marked EXPIRED (as the
 * system, the same change the scheduled job makes), so the student can get a fresh one.
 */
export async function issueCoupon(input: IssueCouponInput): Promise<IssueCouponResult> {
  const { actor } = input
  const course = await db.course.findUnique({
    where: { id: input.courseId },
    select: { id: true, partnerId: true, isActive: true, partner: { select: { status: true } } },
  })
  if (!course || !course.isActive || course.partner.status !== "ACTIVE") {
    return { ok: false, reason: "UNAVAILABLE" }
  }

  const existing = await findActiveCoupon(actor.studentId, course.id)
  const lapsedId = existing && isLapsed(existing) ? existing.id : null
  if (existing && !lapsedId) {
    return { ok: false, reason: "ACTIVE_EXISTS", enrollmentId: existing.id }
  }

  for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt++) {
    try {
      const enrollmentId = await db.$transaction(async (tx) => {
        if (lapsedId) {
          await applyTransition(tx, {
            enrollmentId: lapsedId,
            from: "COUPON_ISSUED",
            to: "EXPIRED",
            actor: SYSTEM_ACTOR,
          })
        }
        const opened = await openEnrollment(tx, {
          actor,
          course: { id: course.id, partnerId: course.partnerId },
          code: generateCouponCode(),
          shown: input.shown,
        })
        return opened.enrollmentId
      })
      return { ok: true, enrollmentId }
    } catch (error) {
      if (error instanceof TransitionError && lapsedId) {
        // NOT_YET_EXPIRED: the database clock says the old coupon is still valid, so keep
        // using it. STALE: the job (or another tab) changed it first; look again.
        if (error.reason === "NOT_YET_EXPIRED") {
          return { ok: false, reason: "ACTIVE_EXISTS", enrollmentId: lapsedId }
        }
        if (error.reason === "STALE") {
          const current = await findActiveCoupon(actor.studentId, course.id)
          if (current && !isLapsed(current)) {
            return { ok: false, reason: "ACTIVE_EXISTS", enrollmentId: current.id }
          }
          // It was expired in the meantime: issue again, now with nothing to expire.
          if (!current) return issueCoupon(input)
        }
        return { ok: false, reason: "FAILED" }
      }
      const { code, constraint } = databaseError(error)
      if (code === "23505" && constraint === "coupons_code_key") continue // 50-bit code clash: retry
      if (code === "23505" && constraint === "enrollments_one_active_coupon_per_student_course") {
        // Another tab or a double click got there first.
        const winner = await findActiveCoupon(actor.studentId, course.id)
        if (winner) return { ok: false, reason: "ACTIVE_EXISTS", enrollmentId: winner.id }
      }
      if (code === "CR008") return { ok: false, reason: "PRICE_CHANGED" }
      if (code === "CR009") return { ok: false, reason: "UNAVAILABLE" }
      void reportError(error, { source: "coupons", action: "issue", courseId: course.id, code })
      return { ok: false, reason: "FAILED" }
    }
  }
  void reportError(new Error("Could not allocate a unique coupon code"), {
    source: "coupons",
    action: "issue",
    courseId: course.id,
  })
  return { ok: false, reason: "FAILED" }
}
