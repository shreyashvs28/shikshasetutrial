import type {
  DisputeCategory as DbDisputeCategory,
  DisputeStatus as DbDisputeStatus,
} from "@/generated/prisma/enums"

/**
 * "Report a problem": what a student can report about an enrollment, and how a report
 * is shown. The database enforces the same limits (disputes CHECK constraints).
 */

export const DISPUTE_CATEGORIES = [
  "COUPON_NOT_ACCEPTED",
  "WRONG_FEE",
  "WRONG_STATUS",
  "OTHER",
] as const

export type DisputeCategory = (typeof DISPUTE_CATEGORIES)[number]

export const DISPUTE_CATEGORY_META: Record<DisputeCategory, { label: string; hint: string }> = {
  COUPON_NOT_ACCEPTED: {
    label: "The class didn’t accept my coupon",
    hint: "They refused the code, or said they don’t take ClassRefer coupons.",
  },
  WRONG_FEE: {
    label: "I was charged a different fee",
    hint: "The class asked for more than the fee on the coupon, or added extra charges.",
  },
  WRONG_STATUS: {
    label: "The status is wrong",
    hint: "For example, it says admitted or paid when that hasn’t happened.",
  },
  OTHER: { label: "Something else", hint: "Anything else about this coupon or admission." },
}

export const DISPUTE_STATUSES = ["OPEN", "RESOLVED", "DISMISSED"] as const

export type DisputeStatus = (typeof DISPUTE_STATUSES)[number]

export const DISPUTE_STATUS_META: Record<
  DisputeStatus,
  { label: string; studentLabel: string; tone: "info" | "success" | "neutral" }
> = {
  OPEN: { label: "Open", studentLabel: "Under review", tone: "info" },
  RESOLVED: { label: "Resolved", studentLabel: "Resolved", tone: "success" },
  DISMISSED: { label: "Dismissed", studentLabel: "Closed", tone: "neutral" },
}

/** Report text, after trimming. */
export const DISPUTE_MESSAGE_LENGTH = { min: 20, max: 2000 } as const
/** The admin's reply to the student. */
export const DISPUTE_REPLY_MAX = 2000
/** New reports per student per day. */
export const DISPUTES_PER_DAY = 5

export function isDisputeCategory(value: unknown): value is DisputeCategory {
  return typeof value === "string" && (DISPUTE_CATEGORIES as readonly string[]).includes(value)
}

// Compile-time guard: these unions must equal the Prisma enums generated from the schema.
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Expect<T extends true> = T
export type _DisputeCategoryMatchesDatabase = Expect<Equal<DisputeCategory, DbDisputeCategory>>
export type _DisputeStatusMatchesDatabase = Expect<Equal<DisputeStatus, DbDisputeStatus>>
