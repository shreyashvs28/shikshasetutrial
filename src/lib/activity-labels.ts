import type { ActivityAction, ActivityActor, ActivityTarget } from "@/generated/prisma/enums"
import { formatDateTime, formatINR } from "@/lib/format"

/** Labels for the activity log on /admin/audit. */

export const ACTIVITY_ACTION_LABEL: Record<ActivityAction, string> = {
  SIGNED_UP: "Signed up",
  SIGNED_IN: "Signed in",
  SIGN_IN_FAILED: "Sign-in failed",
  SIGNED_OUT: "Signed out",
  PASSWORD_RESET_REQUESTED: "Password reset requested",
  PASSWORD_RESET: "Password reset",
  CLASS_INVITE_ACCEPTED: "Class invite accepted",
  EMAIL_VERIFIED: "Email confirmed",
  TWO_FACTOR_ENABLED: "Two-factor turned on",
  TWO_FACTOR_DISABLED: "Two-factor turned off",
  BACKUP_CODES_REGENERATED: "Backup codes replaced",
  PAYOUT_REQUESTED: "Payout requested",
  DISPUTE_OPENED: "Problem reported",
  PHONE_ADDED: "Phone number added",
  LEADERBOARD_CHANGED: "Leaderboard setting changed",
  EMAIL_SETTINGS_CHANGED: "Email settings changed",
  UNSUBSCRIBED: "Unsubscribed from emails",
  COUPON_LOOKED_UP: "Coupon looked up",
  RECEIPT_UPLOADED: "Receipt uploaded",
  RECEIPT_OPENED: "Receipt opened",
  DATA_EXPORTED: "Data exported",
  REWARD_CREDITED: "Referral reward credited",
  TIER_BONUS_CREDITED: "Tier bonus credited",
  FRAUD_FLAG_RAISED: "Fraud flag raised automatically",
  DAILY_JOB_RAN: "Daily job ran",
  FRAUD_SCAN_RUN: "Fraud checks run",
  AUDIT_LOG_VERIFIED: "Audit log checked",
  EMAIL_RETRIED: "Failed email retried",
}

/** The action filter, grouped. */
export const ACTIVITY_ACTION_GROUPS: { label: string; actions: ActivityAction[] }[] = [
  {
    label: "Account and security",
    actions: [
      "SIGNED_UP",
      "SIGNED_IN",
      "SIGN_IN_FAILED",
      "SIGNED_OUT",
      "PASSWORD_RESET_REQUESTED",
      "PASSWORD_RESET",
      "CLASS_INVITE_ACCEPTED",
      "EMAIL_VERIFIED",
      "TWO_FACTOR_ENABLED",
      "TWO_FACTOR_DISABLED",
      "BACKUP_CODES_REGENERATED",
    ],
  },
  {
    label: "Students",
    actions: [
      "PAYOUT_REQUESTED",
      "DISPUTE_OPENED",
      "PHONE_ADDED",
      "LEADERBOARD_CHANGED",
      "EMAIL_SETTINGS_CHANGED",
      "UNSUBSCRIBED",
    ],
  },
  {
    label: "Looking at data",
    actions: ["COUPON_LOOKED_UP", "RECEIPT_UPLOADED", "RECEIPT_OPENED", "DATA_EXPORTED"],
  },
  {
    label: "System",
    actions: ["REWARD_CREDITED", "TIER_BONUS_CREDITED", "FRAUD_FLAG_RAISED", "DAILY_JOB_RAN"],
  },
  {
    label: "Admins",
    actions: ["FRAUD_SCAN_RUN", "AUDIT_LOG_VERIFIED", "EMAIL_RETRIED"],
  },
]

export const ACTIVITY_ACTOR_LABEL: Record<ActivityActor, string> = {
  STUDENT: "Student",
  CLASS: "Class",
  ADMIN: "Admin",
  SYSTEM: "System",
  ANONYMOUS: "Not signed in",
}

export const ACTIVITY_TARGET_LABEL: Record<ActivityTarget, string> = {
  USER: "Account",
  ENROLLMENT: "Enrollment",
  PAYOUT: "Payout",
  DISPUTE: "Dispute",
  RECEIPT: "Receipt",
  REFERRAL: "Referral",
  FRAUD_FLAG: "Fraud flag",
  NOTIFICATION: "Notification",
}

const DETAIL_LABEL: Record<string, string> = {
  method: "How",
  twoFactor: "Second step",
  reason: "Reason",
  step: "Step",
  email: "Email",
  knownAccount: "Account exists",
  referralCode: "Referral code",
  amountPaise: "Amount",
  upiId: "UPI ID",
  category: "Category",
  enrollmentId: "Enrollment",
  phone: "Phone",
  shown: "On the leaderboard",
  channel: "Channel",
  before: "Before",
  after: "After",
  categories: "Categories",
  changed: "Changed",
  via: "From",
  code: "Code",
  found: "Found",
  status: "Status",
  student: "Student",
  fileName: "File",
  contentType: "Type",
  sizeBytes: "Size",
  sha256: "SHA-256",
  export: "Export",
  filters: "Filters",
  rows: "Rows",
  period: "Period",
  friend: "Friend",
  availableAt: "Withdrawable from",
  tier: "Tier",
  badge: "Badge",
  signal: "Signal",
  summary: "Summary",
  expired: "Coupons expired",
  skipped: "Skipped",
  failed: "Failed",
  reminded: "Reminders",
  complete: "Finished",
  fraudRaised: "New fraud flags",
  emailsSent: "Emails sent",
  emailsFailed: "Emails failed",
  emailsRetrying: "Emails to retry",
  durationMs: "Took",
  raised: "New",
  adminChain: "Admin log",
  statusChains: "Status histories",
  activityChain: "Activity log",
  deliveryId: "Delivery",
  type: "Kind",
  lastError: "Last error",
  otherSessionsSignedOut: "Other sessions signed out",
}

/** Better Auth's error codes on failed sign-ins and two-factor steps. Others show as is. */
const FAILURE_REASON_LABEL: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Wrong email or password",
  EMAIL_NOT_VERIFIED: "Email not confirmed",
  INVALID_CODE: "Wrong code",
  INVALID_BACKUP_CODE: "Wrong backup code",
  OTP_HAS_EXPIRED: "Code expired",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "Too many wrong codes",
  INVALID_TWO_FACTOR_COOKIE: "Two-factor step expired",
  "429": "Too many attempts (rate limited)",
}

export const detailLabel = (key: string) =>
  DETAIL_LABEL[key] ??
  key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (first) => first.toUpperCase())

/** A detail value for display. */
export function detailValue(key: string, value: unknown): string {
  if (value === null || value === undefined) return "none"
  if (typeof value === "boolean") return value ? "yes" : "no"
  if (typeof value === "number") {
    if (key === "amountPaise") return formatINR(value)
    if (key === "sizeBytes") return `${Math.round(value / 1024)} KB`
    if (key === "durationMs") return `${(value / 1000).toFixed(1)} s`
    return value.toLocaleString("en-IN")
  }
  if (typeof value === "string") {
    if (key === "reason") return FAILURE_REASON_LABEL[value] ?? value
    if (key === "availableAt" && !Number.isNaN(Date.parse(value))) return formatDateTime(value)
    if (key === "sha256") return `${value.slice(0, 16)}…`
    return value
  }
  if (Array.isArray(value))
    return value.length ? value.map((item) => detailValue("", item)).join(", ") : "none"
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, item]) => item !== undefined,
  )
  return entries.length
    ? entries
        .map(([inner, item]) => `${detailLabel(inner)}: ${detailValue(inner, item)}`)
        .join("; ")
    : "none"
}

/** "Mozilla/5.0 (Windows NT 10.0; ...) Chrome/131 ..." -> "Chrome on Windows". */
export function describeUserAgent(userAgent: string | null): string | null {
  if (!userAgent) return null
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /OPR\//.test(userAgent)
      ? "Opera"
      : /Chrome\//.test(userAgent)
        ? "Chrome"
        : /Firefox\//.test(userAgent)
          ? "Firefox"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : /node|undici|curl|bot/i.test(userAgent)
              ? "A script or bot"
              : "A browser"
  const os = /Android/.test(userAgent)
    ? "Android"
    : /iPhone|iPad|iPod/.test(userAgent)
      ? "iOS"
      : /Windows/.test(userAgent)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(userAgent)
          ? "macOS"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null
  return os ? `${browser} on ${os}` : browser
}
