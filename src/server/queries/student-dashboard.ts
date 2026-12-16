import "server-only"

import { cache } from "react"

import type { Prisma } from "@/generated/prisma/client"
import { REFERRAL_REWARD_LIMIT } from "@/lib/referrals"
import { db } from "@/server/db"
import { walletHolds } from "@/server/wallet/holds"

/**
 * Read models for the student area: the dashboard sections and the coupon history.
 * Each dashboard section has its own query so it can stream on its own.
 */

export const ENROLLMENTS_PAGE_SIZE = 10

/** Everything an enrollment card shows: coupon, class, the timeline and its latest report. */
const ENROLLMENT_CARD_SELECT = {
  id: true,
  status: true,
  createdAt: true,
  coupon: {
    select: {
      code: true,
      expiresAt: true,
      baseFeePaise: true,
      discountBps: true,
      discountPaise: true,
      finalFeePaise: true,
    },
  },
  course: { select: { slug: true, title: true } },
  partner: { select: { slug: true, name: true, locality: true } },
  history: { orderBy: { seq: "asc" }, select: { toStatus: true, createdAt: true } },
  disputes: {
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { id: true, status: true, createdAt: true },
  },
} satisfies Prisma.EnrollmentSelect

export type EnrollmentCardData = Prisma.EnrollmentGetPayload<{
  select: typeof ENROLLMENT_CARD_SELECT
}>

/** Open coupons: applied, admitted, or issued and not yet expired. */
function activeWhere(studentId: string, now: Date): Prisma.EnrollmentWhereInput {
  return {
    studentId,
    OR: [
      { status: { in: ["APPLIED", "ADMITTED"] } },
      { status: "COUPON_ISSUED", coupon: { expiresAt: { gt: now } } },
    ],
  }
}

/** Finished journeys, including unused coupons past their expiry. */
function pastWhere(studentId: string, now: Date): Prisma.EnrollmentWhereInput {
  return {
    studentId,
    OR: [
      { status: { in: ["FEE_PAID", "REJECTED", "EXPIRED", "CANCELLED"] } },
      { status: "COUPON_ISSUED", coupon: { expiresAt: { lte: now } } },
    ],
  }
}

export async function getActiveEnrollments(studentId: string, now: Date) {
  return db.enrollment.findMany({
    where: activeWhere(studentId, now),
    orderBy: { createdAt: "desc" },
    // One open coupon per course and 10 new coupons a day keep this small.
    take: 50,
    select: ENROLLMENT_CARD_SELECT,
  })
}

export async function getRecentPastEnrollments(studentId: string, now: Date, take = 3) {
  const [items, total] = await Promise.all([
    db.enrollment.findMany({
      where: pastWhere(studentId, now),
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take,
      select: ENROLLMENT_CARD_SELECT,
    }),
    db.enrollment.count({ where: pastWhere(studentId, now) }),
  ])
  return { items, total }
}

/** Every enrollment, newest first, for /student/coupons. */
export async function listStudentEnrollments(studentId: string, page: number) {
  const [items, total] = await Promise.all([
    db.enrollment.findMany({
      where: { studentId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * ENROLLMENTS_PAGE_SIZE,
      take: ENROLLMENTS_PAGE_SIZE,
      select: ENROLLMENT_CARD_SELECT,
    }),
    db.enrollment.count({ where: { studentId } }),
  ])
  return { items, total, pages: Math.max(1, Math.ceil(total / ENROLLMENTS_PAGE_SIZE)) }
}

/**
 * The request's "now", shared by every section of a page so they agree on what has
 * expired (and so the memoized queries below see the same argument).
 */
export const requestTime = cache(() => new Date())

/** Headline numbers: savings, open coupons and the wallet's held rewards. Memoized per request. */
export const getStudentSummary = cache(async (studentId: string, now: Date) => {
  const [saved, open, holds] = await Promise.all([
    db.coupon.aggregate({
      where: { enrollment: { studentId, status: "FEE_PAID" } },
      _sum: { discountPaise: true },
      _count: { _all: true },
    }),
    db.coupon.aggregate({
      where: { enrollment: activeWhere(studentId, now) },
      _sum: { discountPaise: true },
      _count: { _all: true },
    }),
    // Rewards and bonuses still on hold or under review (the payout trigger's rule).
    walletHolds(studentId, now),
  ])
  return {
    savedPaise: saved._sum.discountPaise ?? 0,
    paidAdmissions: saved._count._all,
    openSavingsPaise: open._sum.discountPaise ?? 0,
    activeCoupons: open._count._all,
    heldPaise: holds.heldPaise,
    reviewPaise: holds.reviewPaise,
    nextRelease: holds.nextRelease,
  }
})

/** Friends who joined with the student's code, and how many earned a reward. Memoized per request. */
export const getReferralProgress = cache(async (studentId: string) => {
  const byStatus = await db.referral.groupBy({
    by: ["status"],
    where: { referrerId: studentId },
    _count: { _all: true },
  })
  const counts = Object.fromEntries(byStatus.map((row) => [row.status, row._count._all]))
  return {
    rewarded: counts.QUALIFIED ?? 0,
    limit: REFERRAL_REWARD_LIMIT,
    pending: counts.PENDING ?? 0,
    joined: byStatus.reduce((sum, row) => sum + row._count._all, 0),
  }
})
