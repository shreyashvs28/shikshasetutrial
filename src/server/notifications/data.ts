import type { CouponStatus, NotificationType } from "@/generated/prisma/enums"

/**
 * The facts behind a notification, stored with it (notifications.data) so its email can
 * show a details block exactly as things were when it happened. Dates are ISO strings.
 * Types without an entry carry no data.
 */
export type NotificationData = {
  COUPON_ISSUED: CouponFacts
  COUPON_EXPIRING: CouponFacts
  COUPON_STATUS_CHANGED: {
    status: CouponStatus
    className: string
    courseTitle: string
    code: string
    finalFeePaise?: number
    amountCollectedPaise?: number
    receiptNumber?: string
    note?: string
  }
  REFERRAL_QUALIFIED: {
    friendName: string
    className: string
    amountPaise: number
    availableAt: string
  }
  REFERRAL_TIER_UNLOCKED: {
    tier: number
    badge: string
    bonusPaise: number
    availableAt: string
    nextTier?: number
    nextBadge?: string
  }
  REFERRAL_REVERSED: {
    kind: "reward" | "bonus"
    amountPaise: number
    friendName?: string
    badge?: string
  }
  PAYOUT_PAID: { amountPaise: number; upiId: string; reference: string }
  PAYOUT_REJECTED: { amountPaise: number; upiId: string; note: string }
  DISPUTE_CLOSED: {
    outcome: "RESOLVED" | "DISMISSED"
    className: string
    courseTitle?: string
    code?: string
    reply: string
  }
}

type CouponFacts = {
  className: string
  courseTitle: string
  code: string
  baseFeePaise: number
  finalFeePaise: number
  expiresAt: string
  classAddress?: string
  classPhone?: string
}

export type NotificationDataFor<T extends NotificationType> = T extends keyof NotificationData
  ? NotificationData[T]
  : never

/**
 * `value` cut to at most `maxBytes` of UTF-8 (with an ellipsis when cut). The stored facts
 * are limited to 4,000 bytes (CHECK notifications_data_object).
 */
export function fitBytes(value: string, maxBytes: number): string {
  const encoder = new TextEncoder()
  if (encoder.encode(value).length <= maxBytes) return value
  let cut = value.slice(0, maxBytes)
  while (cut && encoder.encode(`${cut}…`).length > maxBytes) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

/**
 * Stored data, read back for an email. Fields may be missing (older rows, the seed), so
 * every field is optional and the template checks each one.
 */
export function readNotificationData<T extends keyof NotificationData>(
  _type: T,
  value: unknown,
): Partial<NotificationData[T]> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Partial<NotificationData[T]>)
    : {}
}
