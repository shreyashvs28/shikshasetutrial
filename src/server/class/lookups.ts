import "server-only"

import type { ActivityEntry } from "@/server/activity/log"

import type { CouponCheck } from "./leads"
import type { ClassScope } from "./scope"

/**
 * A coupon code looked up at the front desk (typed, scanned, or opened from a QR link),
 * for the activity log: who looked, which code, and whose coupon it was, if any.
 */
export function couponLookupEntry(
  scope: ClassScope,
  code: string,
  lead: CouponCheck | null,
  via: "typed" | "link",
): ActivityEntry {
  return {
    action: "COUPON_LOOKED_UP",
    actor: { role: "CLASS", userId: scope.userId },
    target: lead ? { type: "ENROLLMENT", id: lead.enrollmentId } : null,
    partnerId: scope.partnerId,
    details: {
      code,
      found: Boolean(lead),
      status: lead?.status ?? null,
      student: lead?.studentName ?? null,
      via,
    },
  }
}
