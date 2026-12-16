import type {
  DeliverySkipReason,
  DeliveryStatus,
  NotificationCategory,
  NotificationChannel,
  NotificationType,
} from "@/generated/prisma/enums"

/**
 * Which notifications go beyond the in-app list. Every notification is shown in the app;
 * those with a category are also sent on every channel the person hasn't turned off for
 * that category (email today). Students can turn categories off; account emails
 * (password reset, verification, invites) aren't notifications and always send.
 */
export const NOTIFICATION_CATEGORY: Record<NotificationType, NotificationCategory | null> = {
  COUPON_ISSUED: "COUPON_UPDATES",
  COUPON_STATUS_CHANGED: "COUPON_UPDATES",
  DISPUTE_CLOSED: "COUPON_UPDATES",
  COUPON_EXPIRING: "REMINDERS",
  REFERRAL_QUALIFIED: "REWARDS",
  REFERRAL_TIER_UNLOCKED: "REWARDS",
  REFERRAL_REVERSED: "REWARDS",
  PAYOUT_PAID: "REWARDS",
  PAYOUT_REJECTED: "REWARDS",
  // In the app only.
  REFERRAL_JOINED: null,
  ADMISSION_ACTION_NEEDED: null,
  PAYOUT_REQUESTED: null,
  DISPUTE_OPENED: null,
}

/** The notification types that are sent beyond the app, in a stable order. */
export const SENT_NOTIFICATION_TYPES = (
  Object.keys(NOTIFICATION_CATEGORY) as NotificationType[]
).filter((type) => NOTIFICATION_CATEGORY[type] !== null)

export const NOTIFICATION_CATEGORIES = [
  "COUPON_UPDATES",
  "REWARDS",
  "REMINDERS",
] as const satisfies readonly NotificationCategory[]

export const CATEGORY_META: Record<NotificationCategory, { label: string; description: string }> = {
  COUPON_UPDATES: {
    label: "Coupon updates",
    description:
      "Your coupon is ready, a class verifies it, admits you or records your fee, and our replies to problem reports.",
  },
  REWARDS: {
    label: "Rewards and wallet",
    description:
      "Referral rewards and bonuses, a reward taken back, and withdrawals sent or not sent.",
  },
  REMINDERS: {
    label: "Reminders",
    description: "A day or two before an unused coupon expires.",
  },
}

export const CHANNELS = ["EMAIL"] as const satisfies readonly NotificationChannel[]

export const CHANNEL_LABEL: Record<NotificationChannel, string> = { EMAIL: "Email" }

export const NOTIFICATION_TYPE_LABEL: Record<NotificationType, string> = {
  COUPON_ISSUED: "Coupon issued",
  COUPON_STATUS_CHANGED: "Coupon status changed",
  COUPON_EXPIRING: "Coupon expiring",
  ADMISSION_ACTION_NEEDED: "Admission waiting",
  REFERRAL_JOINED: "Friend joined",
  REFERRAL_QUALIFIED: "Reward earned",
  REFERRAL_TIER_UNLOCKED: "Tier bonus earned",
  REFERRAL_REVERSED: "Reward taken back",
  PAYOUT_REQUESTED: "Payout requested",
  PAYOUT_PAID: "Payout sent",
  PAYOUT_REJECTED: "Payout not sent",
  DISPUTE_OPENED: "Problem reported",
  DISPUTE_CLOSED: "Reply to a problem report",
}

export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  PENDING: "Waiting",
  SENT: "Sent",
  SKIPPED: "Not sent",
  FAILED: "Failed",
}

export const SKIP_REASON_LABEL: Record<DeliverySkipReason, string> = {
  UNVERIFIED: "Email address not confirmed",
  OPTED_OUT: "Turned off in email settings",
  NO_ADDRESS: "No address",
}

/** Where each role reads all of its notifications. */
export const NOTIFICATIONS_PATH = {
  STUDENT: "/student/notifications",
  CLASS: "/class/notifications",
  ADMIN: "/admin/notifications",
} as const

export const EMAIL_SETTINGS_PATH = "/student/notifications/settings"
