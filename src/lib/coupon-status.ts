import type {
  AuditActor as DbAuditActor,
  CouponStatus as DbCouponStatus,
} from "@/generated/prisma/enums"

/**
 * Coupon status vocabulary (names, labels, the happy path), shared by every role's UI
 * and by the server. Which changes are allowed, and by whom, is decided only by the
 * state machine in src/server/coupons/state-machine.ts.
 */

export const COUPON_STATUSES = [
  "COUPON_ISSUED",
  "APPLIED",
  "ADMITTED",
  "FEE_PAID",
  "REJECTED",
  "EXPIRED",
  "CANCELLED",
] as const

export type CouponStatus = (typeof COUPON_STATUSES)[number]

/** The happy path, in order. Every other status ends the journey early. */
export const COUPON_JOURNEY = ["COUPON_ISSUED", "APPLIED", "ADMITTED", "FEE_PAID"] as const

export type JourneyStatus = (typeof COUPON_JOURNEY)[number]

/**
 * Statuses that block a second coupon for the same student and course
 * (partial unique index enrollments_one_active_coupon_per_student_course).
 */
export const ACTIVE_COUPON_STATUSES = ["COUPON_ISSUED", "APPLIED", "ADMITTED"] as const

export type StatusTone = "brand" | "info" | "progress" | "success" | "danger" | "neutral"

type StatusMeta = {
  label: string
  /** Short label for the journey stepper. */
  stepLabel: string
  tone: StatusTone
  description: string
  /** No further change is expected (an admin can still void a FEE_PAID admission). */
  terminal: boolean
}

export const COUPON_STATUS_META: Record<CouponStatus, StatusMeta> = {
  COUPON_ISSUED: {
    label: "Coupon issued",
    stepLabel: "Issued",
    tone: "brand",
    description: "Ready to use at the class before it expires.",
    terminal: false,
  },
  APPLIED: {
    label: "Applied",
    stepLabel: "Applied",
    tone: "info",
    description: "The class verified the coupon and the student's identity.",
    terminal: false,
  },
  ADMITTED: {
    label: "Admitted",
    stepLabel: "Admitted",
    tone: "progress",
    description: "The class confirmed admission. Fee payment is pending.",
    terminal: false,
  },
  FEE_PAID: {
    label: "Fee paid",
    stepLabel: "Fee paid",
    tone: "success",
    description: "Fee paid at the class. Admission is complete.",
    terminal: true,
  },
  REJECTED: {
    label: "Rejected",
    stepLabel: "Rejected",
    tone: "danger",
    description: "The class declined the application.",
    terminal: true,
  },
  EXPIRED: {
    label: "Expired",
    stepLabel: "Expired",
    tone: "neutral",
    description: "The coupon was not used before its expiry date.",
    terminal: true,
  },
  CANCELLED: {
    label: "Cancelled",
    stepLabel: "Cancelled",
    tone: "neutral",
    description: "Withdrawn by the student, the class or an admin.",
    terminal: true,
  },
}

export function isJourneyStatus(status: CouponStatus): status is JourneyStatus {
  return (COUPON_JOURNEY as readonly CouponStatus[]).includes(status)
}

export type JourneyPosition = {
  /** Index of the step in progress; COUPON_JOURNEY.length when every step is done. */
  current: number
  /** The off-path status the journey stopped at (shown in place of step `current`). */
  halted: Exclude<CouponStatus, JourneyStatus> | null
}

/**
 * Where a journey is on the issued -> applied -> admitted -> fee paid path, given its
 * status and the statuses it has reached (from the audit log, in order).
 */
export function journeyPosition(
  status: CouponStatus,
  reached: readonly CouponStatus[],
): JourneyPosition {
  if (isJourneyStatus(status)) return { current: COUPON_JOURNEY.indexOf(status) + 1, halted: null }
  const lastOnPath = reached.filter(isJourneyStatus).at(-1) ?? "COUPON_ISSUED"
  // Clamp so a correction after payment still shows on the last step.
  return {
    current: Math.min(COUPON_JOURNEY.indexOf(lastOnPath) + 1, COUPON_JOURNEY.length - 1),
    halted: status,
  }
}

/**
 * An unused coupon past its expiry that the daily expiry job hasn't marked EXPIRED yet.
 * It can't be applied any more (the database refuses), so pages show it as expired.
 */
export function isLapsed(
  enrollment: { status: CouponStatus; coupon: { expiresAt: Date } | null },
  now: number = Date.now(),
): boolean {
  return (
    enrollment.status === "COUPON_ISSUED" &&
    !!enrollment.coupon &&
    enrollment.coupon.expiresAt.getTime() <= now
  )
}

/** Who performed a change. SYSTEM is scheduled work with no signed-in user. */
export type AuditActor = "STUDENT" | "CLASS" | "ADMIN" | "SYSTEM"

// The transition rules live with the code that enforces them, in
// src/server/coupons/state-machine.ts.

// Compile-time guard: these unions must equal the Prisma enums generated from the schema.
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Expect<T extends true> = T
export type _CouponStatusMatchesDatabase = Expect<Equal<CouponStatus, DbCouponStatus>>
export type _AuditActorMatchesDatabase = Expect<Equal<AuditActor, DbAuditActor>>
