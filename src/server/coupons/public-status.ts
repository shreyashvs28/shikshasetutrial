import "server-only"

import type { CouponStatus } from "@/generated/prisma/enums"
import { isLapsed } from "@/lib/coupon-status"
import { db } from "@/server/db"

/**
 * The status of a coupon, for the public check. Selects the status and the expiry date
 * only: who holds the coupon, the class, the course and the fee never leave this
 * function. An unused coupon past its expiry date shows as expired, as everywhere else.
 * Null when no coupon has this code.
 */
export async function publicCouponStatus(code: string, now: Date): Promise<CouponStatus | null> {
  const coupon = await db.coupon.findUnique({
    where: { code },
    select: { expiresAt: true, enrollment: { select: { status: true } } },
  })
  if (!coupon) return null
  const status = coupon.enrollment.status
  return isLapsed({ status, coupon: { expiresAt: coupon.expiresAt } }, now.getTime())
    ? "EXPIRED"
    : status
}
