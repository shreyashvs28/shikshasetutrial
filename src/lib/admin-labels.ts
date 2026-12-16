import type {
  AdminActionType,
  AdminTarget,
  ClassPartnerStatus,
  CourseMode,
  ExamTrack,
  PayoutStatus,
} from "@/generated/prisma/enums"
import { examLabel, modeLabel } from "@/lib/catalog"
import { COUPON_STATUS_META } from "@/lib/coupon-status"
import { formatINR, formatPercentFromBps } from "@/lib/format"

/** Labels for admin screens: class statuses, payout statuses and audit log entries. */

export const CLASS_STATUS_META: Record<
  ClassPartnerStatus,
  { label: string; tone: "warning" | "success" | "danger" }
> = {
  PENDING: { label: "Pending review", tone: "warning" },
  ACTIVE: { label: "Active", tone: "success" },
  SUSPENDED: { label: "Suspended", tone: "danger" },
}

export const PAYOUT_STATUS_META: Record<
  PayoutStatus,
  { label: string; tone: "warning" | "success" | "danger" }
> = {
  REQUESTED: { label: "Waiting", tone: "warning" },
  PAID: { label: "Paid", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
}

export const ADMIN_ACTION_LABEL: Record<AdminActionType, string> = {
  CLASS_CREATED: "Class added",
  CLASS_DETAILS_CHANGED: "Class details changed",
  CLASS_TERMS_CHANGED: "Terms changed",
  CLASS_APPROVED: "Class approved",
  CLASS_SUSPENDED: "Class suspended",
  CLASS_REACTIVATED: "Class reactivated",
  COURSE_CREATED: "Course added",
  COURSE_CHANGED: "Course changed",
  COURSE_OPENED: "Course opened",
  COURSE_CLOSED: "Course closed",
  CLASS_ACCOUNT_CREATED: "Class login created",
  CLASS_INVITE_SENT: "Invite sent",
  ENROLLMENT_STATUS_CHANGED: "Coupon status changed",
  REFERRAL_VOIDED: "Referral voided",
  PAYOUT_PAID: "Payout marked paid",
  PAYOUT_REJECTED: "Payout rejected",
  DISPUTE_CLOSED: "Dispute closed",
  FRAUD_FLAG_RAISED: "Flag raised",
  FRAUD_FLAG_DISMISSED: "Flag dismissed",
  FRAUD_FLAG_CONFIRMED: "Flag confirmed",
}

export const ADMIN_TARGET_LABEL: Record<AdminTarget, string> = {
  CLASS: "Class",
  COURSE: "Course",
  USER: "Class login",
  ENROLLMENT: "Enrollment",
  REFERRAL: "Referral",
  PAYOUT: "Payout",
  DISPUTE: "Dispute",
  FRAUD_FLAG: "Fraud flag",
}

/** Field names in before/after values, as people read them. */
export const AUDIT_FIELD_LABEL: Record<string, string> = {
  name: "Name",
  slug: "Web address",
  tagline: "Tagline",
  description: "Description",
  addressLine: "Address",
  locality: "Area",
  city: "City",
  pincode: "PIN code",
  phone: "Phone",
  email: "Email",
  website: "Website",
  establishedYear: "Established",
  status: "Status",
  discountBps: "Discount",
  commissionBps: "Commission",
  couponValidityDays: "Coupon validity",
  openCouponsKeepingOldTerms: "Open coupons on old terms",
  title: "Title",
  examTrack: "Exam",
  mode: "Mode",
  durationMonths: "Length",
  baseFeePaise: "Fee",
  batchStartsOn: "Batch starts",
  isActive: "Open for coupons",
  partnerRole: "Role",
  amountPaise: "Amount",
  amountCollectedPaise: "Amount collected",
  receiptNumber: "Receipt number",
  upiId: "UPI ID",
  reference: "Bank reference",
  reversedPaise: "Taken back",
  notRecoveredPaise: "Not recovered",
  bonusesReversed: "Tier bonuses taken back",
  sessionsEnded: "Sessions ended",
  seq: "History row",
  signal: "Signal",
  fixes: "Fixes applied",
  subject: "About",
  subjectId: "Record",
  fraudFlagId: "Fraud flag",
}

export const FRAUD_FIX_LABEL: Record<string, string> = {
  cancelAdmission: "Admission cancelled",
  voidReferral: "Referral voided",
  suspendClass: "Class suspended",
}

const STATUS_WORDS: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(COUPON_STATUS_META).map(([status, meta]) => [status, meta.label]),
  ),
  PENDING: "Pending review",
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  REQUESTED: "Waiting",
  PAID: "Paid",
  OPEN: "Open",
  RESOLVED: "Resolved",
  DISMISSED: "Dismissed",
  CONFIRMED: "Confirmed",
  QUALIFIED: "Rewarded",
  CAP_REACHED: "Over the reward limit",
  VOID: "Void",
  OWNER: "Owner",
  STAFF: "Staff",
}

/** One before/after value from the audit log, formatted for its field. */
export function formatAuditValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—"
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (Array.isArray(value)) {
    if (value.length === 0) return "None"
    return value.map((item) => FRAUD_FIX_LABEL[String(item)] ?? String(item)).join(", ")
  }
  if (typeof value === "number") {
    if (key.endsWith("Bps")) return formatPercentFromBps(value)
    if (key.endsWith("Paise")) return formatINR(value)
    if (key === "couponValidityDays") return `${value} day${value === 1 ? "" : "s"}`
    if (key === "durationMonths") return `${value} month${value === 1 ? "" : "s"}`
    return value.toLocaleString("en-IN")
  }
  if (typeof value === "string") {
    if (key === "examTrack") return examLabel(value as ExamTrack)
    if (key === "mode") return modeLabel(value as CourseMode)
    if (key === "status" || key === "partnerRole" || key === "subject") {
      return STATUS_WORDS[value] ?? ADMIN_TARGET_LABEL[value as AdminTarget] ?? value
    }
    return value
  }
  return JSON.stringify(value)
}
