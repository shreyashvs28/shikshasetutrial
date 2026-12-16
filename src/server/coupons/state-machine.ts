import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import {
  type AuditActor,
  COUPON_STATUS_META,
  COUPON_STATUSES,
  type CouponStatus,
} from "@/lib/coupon-status"
import { formatDate, formatDateTime, formatINR } from "@/lib/format"
import { db } from "@/server/db"
import { databaseError } from "@/server/db/errors"
import { overchargedFlag, raiseAutomaticFlags } from "@/server/fraud/signals"
import { reportError } from "@/server/monitoring"
import { notify } from "@/server/notifications/notify"
import {
  qualifyReferralOnFeePaid,
  referralQualifiedBy,
  voidReferral,
} from "@/server/referrals/rewards"

/**
 * The coupon status state machine. Every status change in the app goes through this
 * module, and it is the only app code that writes StatusHistory:
 *
 * - `openEnrollment`: none -> COUPON_ISSUED (the enrollment, its coupon and the first row)
 * - `applyTransition` / `transitionEnrollment`: every later change
 *
 * Each change is validated here first (allowed transition, actor role, ownership, note,
 * expiry, fee details), then written as one StatusHistory row in the same transaction as
 * the student's notification. A database trigger applies the row to the enrollment and
 * re-checks the same rules (cr_transition_rule and cr_status_history_apply in
 * prisma/migrations), so a bug here can't corrupt data. Keep COUPON_TRANSITIONS and
 * cr_transition_rule identical.
 *
 * Queries here follow the rule in src/server/referrals/rewards.ts: no `select` with
 * several relations inside a transaction, because Prisma loads them at the same time on
 * one connection and node-postgres is dropping support for that.
 */

type Tx = Prisma.TransactionClient

// ---------------------------------------------------------------------------
// The transition table
// ---------------------------------------------------------------------------

type TransitionRule = {
  actors: readonly AuditActor[]
  /** "admin": required only when an admin makes the change (an override). */
  noteRequired: "never" | "admin" | "always"
}

type TransitionKey = `${CouponStatus | "NONE"}>${CouponStatus}`

/**
 * Every allowed change. Anything not listed is rejected here and by the database.
 * Class staff may act only on their own class; students only on their own coupons.
 * Time rules: APPLIED needs an unexpired coupon, EXPIRED needs an expired one.
 * FEE_PAID also records the amount collected and the receipt number.
 */
export const COUPON_TRANSITIONS = {
  "NONE>COUPON_ISSUED": { actors: ["STUDENT"], noteRequired: "never" },
  "COUPON_ISSUED>APPLIED": { actors: ["CLASS", "ADMIN"], noteRequired: "admin" },
  "COUPON_ISSUED>EXPIRED": { actors: ["SYSTEM"], noteRequired: "never" },
  "COUPON_ISSUED>CANCELLED": { actors: ["STUDENT", "ADMIN"], noteRequired: "admin" },
  "APPLIED>ADMITTED": { actors: ["CLASS", "ADMIN"], noteRequired: "admin" },
  "APPLIED>REJECTED": { actors: ["CLASS", "ADMIN"], noteRequired: "always" },
  "APPLIED>CANCELLED": { actors: ["STUDENT", "ADMIN"], noteRequired: "always" },
  "ADMITTED>FEE_PAID": { actors: ["CLASS", "ADMIN"], noteRequired: "admin" },
  "ADMITTED>CANCELLED": { actors: ["STUDENT", "CLASS", "ADMIN"], noteRequired: "always" },
  // Correction path for refunds or fraud. Admin only.
  "FEE_PAID>CANCELLED": { actors: ["ADMIN"], noteRequired: "always" },
} as const satisfies Partial<Record<TransitionKey, TransitionRule>>

export function getTransitionRule(
  from: CouponStatus | null,
  to: CouponStatus,
): TransitionRule | undefined {
  const key = `${from ?? "NONE"}>${to}` as TransitionKey
  return (COUPON_TRANSITIONS as Partial<Record<TransitionKey, TransitionRule>>)[key]
}

/** Statuses an actor role may move an enrollment to from `from`, in journey order. */
export function nextStatusesFor(from: CouponStatus, role: AuditActor): CouponStatus[] {
  return COUPON_STATUSES.filter((to) => getTransitionRule(from, to)?.actors.includes(role))
}

// ---------------------------------------------------------------------------
// Actors
// ---------------------------------------------------------------------------

/** Who is making a change, built from a verified session (or SYSTEM for scheduled work). */
export type StudentActor = { role: "STUDENT"; userId: string; studentId: string }
export type ClassActor = { role: "CLASS"; userId: string; partnerId: string }
export type AdminActor = { role: "ADMIN"; userId: string }
export type SystemActor = { role: "SYSTEM" }
export type Actor = StudentActor | ClassActor | AdminActor | SystemActor

export const SYSTEM_ACTOR: SystemActor = { role: "SYSTEM" }

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Expect<T extends true> = T
export type _ActorRolesMatchDatabase = Expect<Equal<Actor["role"], AuditActor>>

function actorId(actor: Actor): string | null {
  return actor.role === "SYSTEM" ? null : actor.userId
}

// ---------------------------------------------------------------------------
// Requests and results
// ---------------------------------------------------------------------------

/** Matches the status_history_note_length CHECK. */
export const NOTE_MAX_LENGTH = 1000
export const RECEIPT_MAX_LENGTH = 64
const MAX_PAISE = 2_147_483_647

export type TransitionRequest = {
  enrollmentId: string
  /** The status the caller last saw. If it has changed since, the request fails as STALE. */
  from: CouponStatus
  to: CouponStatus
  actor: Actor
  note?: string | null
  /** Required for ADMITTED -> FEE_PAID, and accepted only there. */
  fee?: { amountCollectedPaise: number; receiptNumber: string }
}

export type TransitionFailure =
  | "NOT_FOUND"
  | "NOT_ALLOWED"
  | "STALE"
  | "NOTE_REQUIRED"
  | "INVALID_NOTE"
  | "COUPON_EXPIRED"
  | "NOT_YET_EXPIRED"
  | "FEE_DETAILS"
  | "FAILED"

/** An expected refusal, with a message that can be shown to the person who asked. */
export class TransitionError extends Error {
  override readonly name = "TransitionError"

  constructor(
    readonly reason: TransitionFailure,
    message: string,
    /** The enrollment's actual status, when the refusal was about it. */
    readonly current?: CouponStatus,
  ) {
    super(message)
  }
}

export type TransitionApplied = {
  enrollmentId: string
  from: CouponStatus
  to: CouponStatus
  /** Position of the new StatusHistory row in the enrollment's chain. */
  seq: number
  at: Date
}

export type TransitionResult =
  | ({ ok: true } & TransitionApplied)
  | { ok: false; reason: TransitionFailure; message: string; current?: CouponStatus }

const FAILED_MESSAGE = "We couldn't update this coupon. Try again in a moment."
const NOT_FOUND_MESSAGE = "We couldn't find that coupon."

const label = (status: CouponStatus) => COUPON_STATUS_META[status].label.toLowerCase()

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

/** A new coupon with the details its email needs (snake_case: straight from SQL). */
type IssuedCoupon = {
  class_name: string
  address_line: string
  locality: string
  phone: string
  course_title: string
  code: string
  expires_at: Date
  base_fee_paise: number
  final_fee_paise: number
}

type LockedEnrollment = {
  id: string
  status: CouponStatus
  student_id: string
  partner_id: string
  student_user_id: string
  student_name: string
  class_name: string
  course_title: string
  code: string | null
  expires_at: Date | null
  final_fee_paise: number | null
  /** Judged by the database clock, the same one the trigger uses. */
  expired: boolean | null
}

/**
 * Reads the enrollment and locks it until the transaction ends, so concurrent changes
 * to the same coupon are applied one at a time (the second one sees the first's result).
 */
async function lockEnrollment(tx: Tx, enrollmentId: string) {
  const rows = await tx.$queryRaw<LockedEnrollment[]>`
    SELECT e.id, e.status::text AS status, e.student_id, e.partner_id,
           sp.user_id AS student_user_id, su.name AS student_name, p.name AS class_name,
           c.title AS course_title,
           cp.code, cp.expires_at, cp.final_fee_paise, cp.expires_at <= now() AS expired
    FROM enrollments e
    JOIN student_profiles sp ON sp.id = e.student_id
    JOIN users su ON su.id = sp.user_id
    JOIN class_partners p ON p.id = e.partner_id
    JOIN courses c ON c.id = e.course_id
    LEFT JOIN coupons cp ON cp.enrollment_id = e.id
    WHERE e.id = ${enrollmentId}
    FOR UPDATE OF e`
  return rows[0]
}

/** Students see only their own coupons, class staff only their own class's. */
function canAccess(actor: Actor, row: LockedEnrollment): boolean {
  if (actor.role === "STUDENT") return row.student_id === actor.studentId
  if (actor.role === "CLASS") return row.partner_id === actor.partnerId
  return true
}

function normalizeNote(note: string | null | undefined): string | null {
  const trimmed = note?.trim() ?? ""
  if (trimmed.length > NOTE_MAX_LENGTH) {
    throw new TransitionError(
      "INVALID_NOTE",
      `Keep the note under ${NOTE_MAX_LENGTH.toLocaleString("en-IN")} characters.`,
    )
  }
  return trimmed || null
}

function checkFee(request: TransitionRequest, row: LockedEnrollment, note: string | null) {
  if (request.to !== "FEE_PAID") {
    if (request.fee) {
      throw new TransitionError(
        "FEE_DETAILS",
        "Fee details are recorded only when marking the fee as paid.",
      )
    }
    return null
  }
  const amount = request.fee?.amountCollectedPaise
  const receipt = request.fee?.receiptNumber.trim() ?? ""
  if (amount === undefined || !Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_PAISE) {
    throw new TransitionError("FEE_DETAILS", "Enter the amount collected.")
  }
  if (!receipt || receipt.length > RECEIPT_MAX_LENGTH) {
    throw new TransitionError(
      "FEE_DETAILS",
      `Enter the receipt number (up to ${RECEIPT_MAX_LENGTH} characters).`,
    )
  }
  if (amount !== row.final_fee_paise && !note) {
    throw new TransitionError(
      "FEE_DETAILS",
      `The coupon fee is ${formatINR(row.final_fee_paise ?? 0)}. Add a note explaining the different amount.`,
    )
  }
  return { amountCollectedPaise: amount, receiptNumber: receipt }
}

/** Turns a refusal from the database trigger into the same errors the checks above raise. */
function fromDatabaseError(error: unknown, request: TransitionRequest): TransitionError {
  const { code } = databaseError(error)
  switch (code) {
    case "CR003":
      return new TransitionError("STALE", "This coupon was just updated. Reload to see the latest.")
    case "CR002":
    case "CR004":
      return new TransitionError("NOT_ALLOWED", "Your account can't make this change.")
    case "CR005":
      return new TransitionError("NOTE_REQUIRED", "Add a note explaining this change.")
    case "CR006":
      return request.to === "APPLIED"
        ? new TransitionError("COUPON_EXPIRED", "This coupon has expired. It can't be applied.")
        : new TransitionError("NOT_YET_EXPIRED", "This coupon hasn't expired yet.")
    case "CR010":
      return new TransitionError("FEE_DETAILS", "Check the amount collected and receipt number.")
    case "CR014":
      return new TransitionError("NOT_FOUND", NOT_FOUND_MESSAGE)
  }
  void reportError(error, {
    source: "coupons",
    action: "status-change",
    enrollmentId: request.enrollmentId,
    from: request.from,
    to: request.to,
    code,
  })
  return new TransitionError("FAILED", FAILED_MESSAGE)
}

/**
 * Applies one status change inside the caller's transaction: validates it, writes the
 * StatusHistory row (the trigger updates the enrollment) and notifies the student.
 * Throws TransitionError when the change isn't allowed; the caller's transaction should
 * then roll back.
 */
export async function applyTransition(
  tx: Tx,
  request: TransitionRequest,
): Promise<TransitionApplied> {
  const { enrollmentId, from, to, actor } = request

  const row = await lockEnrollment(tx, enrollmentId)
  // Someone else's coupon is reported as missing, not forbidden.
  if (!row || row.code === null || !canAccess(actor, row)) {
    throw new TransitionError("NOT_FOUND", NOT_FOUND_MESSAGE)
  }
  if (row.status !== from) {
    throw new TransitionError(
      "STALE",
      `This coupon was just updated and is now ${label(row.status)}. Reload to see the latest.`,
      row.status,
    )
  }

  const rule = getTransitionRule(from, to)
  if (!rule) {
    throw new TransitionError(
      "NOT_ALLOWED",
      `A coupon that is ${label(from)} can't be marked ${label(to)}.`,
      row.status,
    )
  }
  if (!rule.actors.includes(actor.role)) {
    throw new TransitionError("NOT_ALLOWED", "Your account can't make this change.", row.status)
  }

  const note = normalizeNote(request.note)
  const noteRequired =
    rule.noteRequired === "always" || (rule.noteRequired === "admin" && actor.role === "ADMIN")
  if (noteRequired && !note) {
    throw new TransitionError("NOTE_REQUIRED", "Add a note explaining this change.", row.status)
  }

  if (to === "APPLIED" && row.expired) {
    throw new TransitionError(
      "COUPON_EXPIRED",
      `Coupon ${row.code} expired on ${formatDateTime(row.expires_at!)}. It can't be applied. The student can get a new one.`,
      row.status,
    )
  }
  if (to === "EXPIRED" && !row.expired) {
    throw new TransitionError(
      "NOT_YET_EXPIRED",
      `Coupon ${row.code} is valid until ${formatDateTime(row.expires_at!)}.`,
      row.status,
    )
  }

  const fee = checkFee(request, row, note)

  let created: { seq: number; createdAt: Date }
  try {
    created = await tx.statusHistory.create({
      data: {
        enrollmentId,
        fromStatus: from,
        toStatus: to,
        actorRole: actor.role,
        actorId: actorId(actor),
        note,
        amountCollectedPaise: fee?.amountCollectedPaise ?? null,
        receiptNumber: fee?.receiptNumber ?? null,
      },
      select: { seq: true, createdAt: true },
    })
  } catch (error) {
    throw fromDatabaseError(error, request)
  }

  const message = studentNotification(row, { to, actor, note, fee })
  if (message) {
    await notify(tx, {
      userId: row.student_user_id,
      type: "COUPON_STATUS_CHANGED",
      ...message,
      href: `/student/coupons/${enrollmentId}`,
      dedupeKey: `coupon:${enrollmentId}:${created.seq}`,
      data: {
        status: to,
        className: row.class_name,
        courseTitle: row.course_title,
        code: row.code ?? "",
        ...(row.final_fee_paise !== null ? { finalFeePaise: row.final_fee_paise } : {}),
        ...(fee
          ? { amountCollectedPaise: fee.amountCollectedPaise, receiptNumber: fee.receiptNumber }
          : {}),
        ...(note ? { note } : {}),
      },
    })
  }

  // Consequences that belong to the same change, in the same transaction.
  if (to === "FEE_PAID") {
    await qualifyReferralOnFeePaid(tx, {
      enrollmentId,
      studentId: row.student_id,
      className: row.class_name,
      at: created.createdAt,
    })
    if (fee && row.final_fee_paise !== null && fee.amountCollectedPaise > row.final_fee_paise) {
      await raiseAutomaticFlags(tx, [
        overchargedFlag({
          id: enrollmentId,
          collected: fee.amountCollectedPaise,
          coupon_fee: row.final_fee_paise,
          class_name: row.class_name,
          student: row.student_name,
          course: row.course_title,
        }),
      ])
    }
  }
  if (from === "FEE_PAID" && to === "CANCELLED" && actor.role === "ADMIN") {
    const referral = await referralQualifiedBy(tx, enrollmentId)
    if (referral && referral.status !== "VOID") {
      await voidReferral(tx, {
        referralId: referral.id,
        adminId: actor.userId,
        reason: `The admission that earned this reward was cancelled: ${note}`.slice(0, 1000),
        enrollmentId,
      })
    }
  }

  return { enrollmentId, from, to, seq: created.seq, at: created.createdAt }
}

/** Applies one status change in its own transaction. Refusals are returned, not thrown. */
export async function transitionEnrollment(request: TransitionRequest): Promise<TransitionResult> {
  try {
    const applied = await db.$transaction((tx) => applyTransition(tx, request))
    return { ok: true, ...applied }
  } catch (error) {
    if (error instanceof TransitionError) {
      return { ok: false, reason: error.reason, message: error.message, current: error.current }
    }
    void reportError(error, {
      source: "coupons",
      action: "status-change",
      enrollmentId: request.enrollmentId,
      from: request.from,
      to: request.to,
    })
    return { ok: false, reason: "FAILED", message: FAILED_MESSAGE }
  }
}

/** What the student is told about a change. Nothing when they made it themselves. */
function studentNotification(
  row: LockedEnrollment,
  change: {
    to: CouponStatus
    actor: Actor
    note: string | null
    fee: { amountCollectedPaise: number; receiptNumber: string } | null
  },
): { title: string; body: string } | null {
  if (change.actor.role === "STUDENT") return null
  const { class_name: className, course_title: course } = row
  const fee = formatINR(row.final_fee_paise ?? 0)
  switch (change.to) {
    case "APPLIED":
      return {
        title: `${className} verified your coupon`,
        body: `Next, ${className} confirms your admission to ${course}. Then you pay ${fee} at the class.`,
      }
    case "ADMITTED":
      return {
        title: `You're admitted to ${course}`,
        body: `Pay ${fee} at ${className} to complete your admission, and ask for a receipt.`,
      }
    case "FEE_PAID":
      return {
        title: `Admission complete at ${className}`,
        body: `${className} recorded your payment of ${formatINR(change.fee?.amountCollectedPaise ?? 0)} (receipt ${change.fee?.receiptNumber}).`,
      }
    case "REJECTED":
      return {
        title: `${className} declined your application`,
        body: change.note ? `Reason given: ${change.note}` : `Contact ${className} for details.`,
      }
    case "EXPIRED":
      return {
        title: `Your coupon for ${className} has expired`,
        body: `${row.code} wasn't used before ${formatDate(row.expires_at!)}. You can get a new coupon for ${course} at any time.`,
      }
    case "CANCELLED":
      return {
        title: `Your coupon for ${className} was cancelled`,
        body: change.note ? `Reason given: ${change.note}` : `${row.code} can no longer be used.`,
      }
    case "COUPON_ISSUED":
      return null
  }
}

// ---------------------------------------------------------------------------
// Issue: none -> COUPON_ISSUED
// ---------------------------------------------------------------------------

export type OpenEnrollmentRequest = {
  actor: StudentActor
  course: { id: string; partnerId: string }
  code: string
  /** The price the student saw. The database refuses the coupon if it no longer matches. */
  shown: { baseFeePaise: number; discountBps: number; finalFeePaise: number }
}

/**
 * Starts a journey inside the caller's transaction: the enrollment, its coupon (the
 * database snapshots the price and sets the expiry) and the first StatusHistory row,
 * plus the student's "coupon ready" notification.
 *
 * Database refusals (duplicate open coupon, code clash, price changed, class not
 * accepting coupons) are thrown as-is: the caller knows whether to retry or explain.
 */
export async function openEnrollment(tx: Tx, request: OpenEnrollmentRequest) {
  const { actor, course } = request
  if (!getTransitionRule(null, "COUPON_ISSUED")?.actors.includes(actor.role)) {
    throw new TransitionError("NOT_ALLOWED", "Only students can get coupons.")
  }

  const enrollment = await tx.enrollment.create({
    data: {
      studentId: actor.studentId,
      courseId: course.id,
      partnerId: course.partnerId,
      coupon: { create: { code: request.code, ...request.shown } },
      history: {
        create: { toStatus: "COUPON_ISSUED", actorRole: actor.role, actorId: actor.userId },
      },
    },
    // Scalars only: the price snapshot and the class's details are read below with one
    // join, because a `select` with several relations loads them at the same time and
    // a transaction has a single connection (see the note at the top of this file).
    select: { id: true },
  })
  const [issued] = await tx.$queryRaw<IssuedCoupon[]>`
    SELECT p.name AS class_name, p.address_line, p.locality, p.phone,
           c.title AS course_title, cp.code,
           cp.expires_at, cp.base_fee_paise, cp.final_fee_paise
    FROM enrollments e
    JOIN class_partners p ON p.id = e.partner_id
    JOIN courses c ON c.id = e.course_id
    JOIN coupons cp ON cp.enrollment_id = e.id
    WHERE e.id = ${enrollment.id}`
  if (!issued) throw new TransitionError("FAILED", "We couldn't create your coupon.")

  await notify(tx, {
    userId: actor.userId,
    type: "COUPON_ISSUED",
    title: `Your coupon for ${issued.class_name} is ready`,
    body: `Show ${issued.code} at the front desk before ${formatDateTime(issued.expires_at)}. You pay ${formatINR(issued.final_fee_paise)} instead of ${formatINR(issued.base_fee_paise)}.`,
    href: `/student/coupons/${enrollment.id}`,
    dedupeKey: `coupon:${enrollment.id}:1`,
    data: {
      className: issued.class_name,
      courseTitle: issued.course_title,
      code: issued.code,
      baseFeePaise: issued.base_fee_paise,
      finalFeePaise: issued.final_fee_paise,
      expiresAt: issued.expires_at.toISOString(),
      classAddress: `${issued.address_line}, ${issued.locality}`,
      classPhone: issued.phone,
    },
  })

  return { enrollmentId: enrollment.id, code: issued.code, expiresAt: issued.expires_at }
}
