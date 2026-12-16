import "server-only"

import { db } from "@/server/db"

/** One of the student's own coupons, with its class and status history. Null if not theirs. */
export async function getStudentCoupon(studentId: string, enrollmentId: string) {
  return db.enrollment.findFirst({
    where: { id: enrollmentId, studentId },
    select: {
      id: true,
      status: true,
      createdAt: true,
      amountCollectedPaise: true,
      coupon: {
        select: {
          code: true,
          issuedAt: true,
          expiresAt: true,
          baseFeePaise: true,
          discountBps: true,
          discountPaise: true,
          finalFeePaise: true,
        },
      },
      course: {
        select: {
          slug: true,
          title: true,
          examTrack: true,
          mode: true,
          durationMonths: true,
          batchStartsOn: true,
        },
      },
      partner: {
        select: {
          slug: true,
          name: true,
          status: true,
          addressLine: true,
          locality: true,
          city: true,
          pincode: true,
          phone: true,
        },
      },
      history: {
        orderBy: { seq: "asc" },
        select: { toStatus: true, createdAt: true, note: true, actorRole: true },
      },
      disputes: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          category: true,
          message: true,
          status: true,
          resolution: true,
          createdAt: true,
          closedAt: true,
        },
      },
    },
  })
}

export type StudentCoupon = NonNullable<Awaited<ReturnType<typeof getStudentCoupon>>>
