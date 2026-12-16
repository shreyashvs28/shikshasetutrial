import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import type { FraudFlagStatus } from "@/generated/prisma/enums"
import { recordAdminAction } from "@/server/admin/audit"
import { changeClassStatus } from "@/server/admin/classes"
import { type AdminActor, applyTransition } from "@/server/coupons/state-machine"
import { db } from "@/server/db"
import { databaseError } from "@/server/db/errors"
import { voidReferral } from "@/server/referrals/rewards"

import { detectFraudSignals, type FraudScanReport } from "./signals"

/**
 * The fraud queue's admin side: raising a flag by hand, and closing a flag as dismissed
 * or confirmed. Confirming can apply fixes in the same transaction, using only changes
 * the database already allows: cancel a fee-paid admission (it then owes no commission
 * and its referral reward is reversed), void a referral and reverse its reward, or
 * suspend the class.
 */

type Tx = Prisma.TransactionClient

export class FraudReviewError extends Error {
  override readonly name = "FraudReviewError"
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message)
  }
}

/** Runs every automatic rule now (the daily job does the same). */
export function scanFraudSignals(now = new Date()): Promise<FraudScanReport> {
  return detectFraudSignals(db, now)
}

export type FlagSubject =
  | { type: "ENROLLMENT"; id: string }
  | { type: "CLASS"; id: string }
  | { type: "PAYOUT"; id: string }
  | { type: "REFERRAL"; id: string }

export async function raiseManualFlag(input: {
  adminId: string
  subject: FlagSubject
  summary: string
}): Promise<{ id: string }> {
  return db.$transaction(async (tx) => {
    const subject = await resolveSubject(tx, input.subject)
    const flag = await tx.fraudFlag.create({
      data: { signal: "MANUAL", summary: input.summary, raisedById: input.adminId, ...subject },
      select: { id: true, partnerId: true },
    })
    await recordAdminAction(tx, input.adminId, {
      action: "FRAUD_FLAG_RAISED",
      target: { type: "FRAUD_FLAG", id: flag.id },
      partnerId: flag.partnerId,
      reason: input.summary,
      after: { subject: input.subject.type, subjectId: input.subject.id },
    })
    return { id: flag.id }
  })
}

async function resolveSubject(tx: Tx, subject: FlagSubject) {
  switch (subject.type) {
    case "ENROLLMENT": {
      const found = await tx.enrollment.findUnique({
        where: { id: subject.id },
        select: { id: true },
      })
      if (!found) throw new FraudReviewError("That admission no longer exists.")
      return { enrollmentId: found.id }
    }
    case "CLASS": {
      const found = await tx.classPartner.findUnique({
        where: { id: subject.id },
        select: { id: true },
      })
      if (!found) throw new FraudReviewError("That class no longer exists.")
      return { partnerId: found.id }
    }
    case "PAYOUT": {
      const found = await tx.walletTransaction.findFirst({
        where: { id: subject.id, type: "PAYOUT" },
        select: { id: true, studentId: true },
      })
      if (!found) throw new FraudReviewError("That payout no longer exists.")
      return { payoutId: found.id, studentId: found.studentId }
    }
    case "REFERRAL": {
      const found = await tx.referral.findUnique({
        where: { id: subject.id },
        select: { id: true, referrerId: true },
      })
      if (!found) throw new FraudReviewError("That referral no longer exists.")
      return { referralId: found.id, studentId: found.referrerId }
    }
  }
}

export type FlagFixes = {
  cancelAdmission?: boolean
  voidReferral?: boolean
  suspendClass?: boolean
}

/** Which fixes apply to a flag right now (shown as options when confirming it). */
export async function availableFixes(flag: {
  enrollmentId: string | null
  referralId: string | null
  partnerId: string | null
}) {
  const [enrollment, referral, partner] = await Promise.all([
    flag.enrollmentId
      ? db.enrollment.findUnique({
          where: { id: flag.enrollmentId },
          select: {
            status: true,
            referral: { select: { id: true, status: true } },
            coupon: { select: { commissionPaise: true } },
          },
        })
      : null,
    flag.referralId
      ? db.referral.findUnique({
          where: { id: flag.referralId },
          select: { id: true, status: true },
        })
      : null,
    flag.partnerId
      ? db.classPartner.findUnique({
          where: { id: flag.partnerId },
          select: { name: true, status: true },
        })
      : null,
  ])
  const referralToVoid =
    referral && referral.status !== "VOID"
      ? referral
      : enrollment?.referral && enrollment.referral.status !== "VOID"
        ? enrollment.referral
        : null
  return {
    cancelAdmission:
      enrollment?.status === "FEE_PAID"
        ? { commissionPaise: enrollment.coupon?.commissionPaise ?? 0 }
        : null,
    voidReferral: referralToVoid
      ? { referralId: referralToVoid.id, status: referralToVoid.status }
      : null,
    suspendClass: partner && partner.status !== "SUSPENDED" ? { name: partner.name } : null,
  }
}

export async function reviewFlag(input: {
  admin: AdminActor
  flagId: string
  outcome: Extract<FraudFlagStatus, "DISMISSED" | "CONFIRMED">
  note: string
  fixes: FlagFixes
}): Promise<{ applied: string[]; classSlug: string | null }> {
  const fixes = input.outcome === "CONFIRMED" ? input.fixes : {}
  try {
    return await db.$transaction(async (tx) => {
      const { count } = await tx.fraudFlag.updateMany({
        where: { id: input.flagId, status: "OPEN" },
        data: { status: input.outcome, reviewNote: input.note, reviewedById: input.admin.userId },
      })
      const flag = await tx.fraudFlag.findUnique({
        where: { id: input.flagId },
        select: { id: true, partnerId: true, enrollmentId: true, referralId: true, signal: true },
      })
      if (!flag) throw new FraudReviewError("That flag no longer exists.")
      if (count === 0) throw new FraudReviewError("Another admin has already reviewed this flag.")

      const applied: string[] = []
      let classSlug: string | null = null
      if (fixes.cancelAdmission) {
        if (!flag.enrollmentId) throw new FraudReviewError("This flag isn't about an admission.")
        await applyTransition(tx, {
          enrollmentId: flag.enrollmentId,
          from: "FEE_PAID",
          to: "CANCELLED",
          actor: input.admin,
          note: input.note,
        })
        await recordAdminAction(tx, input.admin.userId, {
          action: "ENROLLMENT_STATUS_CHANGED",
          target: { type: "ENROLLMENT", id: flag.enrollmentId },
          partnerId: flag.partnerId,
          reason: input.note,
          before: { status: "FEE_PAID" },
          after: { status: "CANCELLED", fraudFlagId: flag.id },
        })
        applied.push("cancelAdmission")
      }
      if (fixes.voidReferral) {
        let referralId = flag.referralId
        if (!referralId && flag.enrollmentId) {
          const enrollment = await tx.enrollment.findUnique({
            where: { id: flag.enrollmentId },
            select: { referral: { select: { id: true } } },
          })
          referralId = enrollment?.referral?.id ?? null
        }
        // Cancelling the admission above may already have voided it.
        if (referralId) {
          const result = await voidReferral(tx, {
            referralId,
            adminId: input.admin.userId,
            reason: input.note,
            enrollmentId: flag.enrollmentId,
          })
          if (result.outcome === "VOIDED" || fixes.cancelAdmission) applied.push("voidReferral")
        }
      }
      if (fixes.suspendClass) {
        if (!flag.partnerId) throw new FraudReviewError("This flag isn't about a class.")
        const result = await changeClassStatus(tx, input.admin.userId, {
          partnerId: flag.partnerId,
          change: "SUSPEND",
          reason: input.note,
        })
        classSlug = result.slug
        applied.push("suspendClass")
      }

      await recordAdminAction(tx, input.admin.userId, {
        action: input.outcome === "CONFIRMED" ? "FRAUD_FLAG_CONFIRMED" : "FRAUD_FLAG_DISMISSED",
        target: { type: "FRAUD_FLAG", id: flag.id },
        partnerId: flag.partnerId,
        reason: input.note,
        before: { status: "OPEN" },
        after: { status: input.outcome, signal: flag.signal, fixes: applied },
      })
      return { applied, classSlug }
    })
  } catch (error) {
    if (error instanceof FraudReviewError) throw error
    const { code } = databaseError(error)
    if (code === "CR019")
      throw new FraudReviewError("Another admin has already reviewed this flag.")
    throw error
  }
}
