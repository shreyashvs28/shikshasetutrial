import "server-only"

import { type CouponStatus } from "@/lib/coupon-status"
import { db } from "@/server/db"

import { countOpenDisputes } from "./admin-disputes"

/** Platform-wide numbers for the admin home page. */
export async function getAdminOverview() {
  const [
    students,
    partnersByStatus,
    enrollmentsByStatus,
    commission,
    payouts,
    pendingInvites,
    openDisputes,
    openFlags,
  ] = await Promise.all([
    db.user.count({ where: { role: "STUDENT" } }),
    db.classPartner.groupBy({ by: ["status"], _count: { _all: true } }),
    db.enrollment.groupBy({ by: ["status"], _count: { _all: true } }),
    db.coupon.aggregate({
      where: { enrollment: { status: "FEE_PAID" } },
      _sum: { commissionPaise: true },
    }),
    db.walletTransaction.aggregate({
      where: { type: "PAYOUT", payoutStatus: "REQUESTED" },
      _count: { _all: true },
      _sum: { amountPaise: true },
    }),
    // Class accounts whose invite hasn't been accepted (no password set yet).
    db.user.count({ where: { role: "CLASS", accounts: { none: { providerId: "credential" } } } }),
    countOpenDisputes(),
    db.fraudFlag.count({ where: { status: "OPEN" } }),
  ])

  const partners = Object.fromEntries(partnersByStatus.map((row) => [row.status, row._count._all]))
  const enrollments = Object.fromEntries(
    enrollmentsByStatus.map((row) => [row.status, row._count._all]),
  ) as Partial<Record<CouponStatus, number>>

  return {
    students,
    activeClasses: partners.ACTIVE ?? 0,
    pendingClasses: partners.PENDING ?? 0,
    couponsIssued: enrollmentsByStatus.reduce((sum, row) => sum + row._count._all, 0),
    feePaid: enrollments.FEE_PAID ?? 0,
    commissionPaise: commission._sum.commissionPaise ?? 0,
    payoutRequests: payouts._count._all,
    // Payout rows are debits (negative amounts).
    payoutRequestedPaise: Math.abs(payouts._sum.amountPaise ?? 0),
    pendingInvites,
    openDisputes,
    openFlags,
  }
}
