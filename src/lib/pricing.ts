/**
 * Coupon pricing rule. The database computes the same numbers when it snapshots a
 * coupon (cr_discount_paise / cr_commission_paise) and CHECK constraints reject any
 * row that disagrees, so this function is the preview the student sees, never the
 * source of truth.
 *
 * - discount = base fee × discount%, rounded half-up to whole rupees, because the
 *   student pays the final fee in person at the class
 * - final fee = base fee − discount
 * - commission = final fee × commission%, rounded half-up to the paisa
 */

export type CouponPricing = {
  baseFeePaise: number
  discountBps: number
  discountPaise: number
  finalFeePaise: number
  commissionBps: number
  commissionPaise: number
}

/** Limits shared with the class_partners / coupons CHECK constraints. */
export const DISCOUNT_BPS_RANGE = { min: 1, max: 7500 } as const
export const COMMISSION_BPS_RANGE = { min: 0, max: 5000 } as const

function assertInt(name: string, value: number, min: number, max: number) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer between ${min} and ${max}, received ${value}`)
  }
}

export function computeCouponPricing(input: {
  baseFeePaise: number
  discountBps: number
  commissionBps: number
}): CouponPricing {
  const { baseFeePaise, discountBps, commissionBps } = input
  assertInt("baseFeePaise", baseFeePaise, 100, 2_147_483_600)
  if (baseFeePaise % 100 !== 0) throw new RangeError("baseFeePaise must be whole rupees")
  assertInt("discountBps", discountBps, DISCOUNT_BPS_RANGE.min, DISCOUNT_BPS_RANGE.max)
  assertInt("commissionBps", commissionBps, COMMISSION_BPS_RANGE.min, COMMISSION_BPS_RANGE.max)

  // BigInt keeps the products exact; integer division floors, +half rounds half-up.
  const discountRupees = (BigInt(baseFeePaise) * BigInt(discountBps) + 500_000n) / 1_000_000n
  const discountPaise = Number(discountRupees * 100n)
  const finalFeePaise = baseFeePaise - discountPaise
  const commissionPaise = Number((BigInt(finalFeePaise) * BigInt(commissionBps) + 5_000n) / 10_000n)

  return { baseFeePaise, discountBps, discountPaise, finalFeePaise, commissionBps, commissionPaise }
}
