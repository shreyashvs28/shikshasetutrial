import "server-only"

import { env } from "@/env/server"
import type { Prisma } from "@/generated/prisma/client"
import { formatINR } from "@/lib/format"
import { PAYOUT_MIN_PAISE, type PayoutTab } from "@/lib/payouts"
import { logActivity } from "@/server/activity"
import { recordAdminAction } from "@/server/admin/audit"
import { db } from "@/server/db"
import { databaseError } from "@/server/db/errors"
import { reportError } from "@/server/monitoring"
import { notify } from "@/server/notifications/notify"

/**
 * UPI payouts. A student asks to withdraw available wallet money to a UPI ID; an admin
 * pays it outside the app and records the bank reference (UTR), or rejects it with a
 * reason, which returns the money to the wallet. The wallet triggers re-check every rule:
 * the balance can't go negative, held rewards can't be withdrawn, only an admin can
 * review, and a review happens once.
 */

type Tx = Prisma.TransactionClient

const PAYOUT_STATUS = { requested: "REQUESTED", paid: "PAID", rejected: "REJECTED" } as const

/**
 * Money the student can withdraw now: the balance minus what's on hold or under fraud
 * review (cr_wallet_held_paise, the same rule the payout trigger applies).
 */
async function availablePaise(tx: Tx, studentId: string, now: Date) {
  const [row] = await tx.$queryRaw<{ balance: number; held: number }[]>`
    SELECT sp.wallet_balance_paise AS balance, cr_wallet_held_paise(sp.id, ${now}) AS held
    FROM student_profiles sp WHERE sp.id = ${studentId} FOR UPDATE OF sp`
  if (!row) return 0
  return Math.max(0, row.balance - row.held)
}

export type PayoutRequestResult =
  | { ok: true; payoutId: string }
  | {
      ok: false
      reason: "ALREADY_OPEN" | "NOT_ENOUGH" | "TOO_SMALL" | "FAILED"
      availablePaise?: number
    }

export async function requestPayout(input: {
  student: { userId: string; studentId: string; name: string }
  amountPaise: number
  upiId: string
}): Promise<PayoutRequestResult> {
  if (input.amountPaise < PAYOUT_MIN_PAISE || input.amountPaise % 100 !== 0) {
    return { ok: false, reason: "TOO_SMALL" }
  }
  try {
    const admins = await db.user.findMany({
      where: { role: "ADMIN", email: { in: env.ADMIN_EMAILS } },
      select: { id: true },
    })
    return await db.$transaction(async (tx) => {
      const open = await tx.walletTransaction.findFirst({
        where: { studentId: input.student.studentId, type: "PAYOUT", payoutStatus: "REQUESTED" },
        select: { id: true },
      })
      if (open) return { ok: false, reason: "ALREADY_OPEN" } as const
      const available = await availablePaise(tx, input.student.studentId, new Date())
      if (input.amountPaise > available) {
        return { ok: false, reason: "NOT_ENOUGH", availablePaise: available } as const
      }
      const payout = await tx.walletTransaction.create({
        data: {
          studentId: input.student.studentId,
          type: "PAYOUT",
          amountPaise: -input.amountPaise,
          payoutStatus: "REQUESTED",
          payoutUpiId: input.upiId,
        },
        select: { id: true },
      })
      await notify(
        tx,
        admins.map((admin) => ({
          userId: admin.id,
          type: "PAYOUT_REQUESTED" as const,
          title: `Payout request from ${input.student.name}`,
          body: `${formatINR(input.amountPaise)} to ${input.upiId} is waiting for review.`,
          href: "/admin/payouts",
          dedupeKey: `payout:${payout.id}:requested`,
        })),
      )
      await logActivity(tx, {
        action: "PAYOUT_REQUESTED",
        actor: { role: "STUDENT", userId: input.student.userId },
        target: { type: "PAYOUT", id: payout.id },
        details: { amountPaise: input.amountPaise, upiId: input.upiId },
      })
      return { ok: true, payoutId: payout.id } as const
    })
  } catch (error) {
    const { code, constraint } = databaseError(error)
    if (code === "23505" && constraint === "wallet_transactions_one_open_payout_per_student") {
      return { ok: false, reason: "ALREADY_OPEN" }
    }
    if (code === "CR013") return { ok: false, reason: "NOT_ENOUGH" }
    void reportError(error, {
      source: "payouts",
      action: "request",
      studentId: input.student.studentId,
      code,
    })
    return { ok: false, reason: "FAILED" }
  }
}

export class PayoutReviewError extends Error {
  override readonly name = "PayoutReviewError"
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message)
  }
}

async function requestedPayout(tx: Tx, payoutId: string) {
  const payout = await tx.walletTransaction.findFirst({
    where: { id: payoutId, type: "PAYOUT" },
    select: {
      id: true,
      amountPaise: true,
      payoutStatus: true,
      payoutUpiId: true,
      studentId: true,
      student: { select: { userId: true } },
    },
  })
  if (!payout) throw new PayoutReviewError("That payout no longer exists.")
  return payout
}

export async function markPayoutPaid(input: {
  adminId: string
  payoutId: string
  reference: string
}) {
  try {
    await db.$transaction(async (tx) => {
      const payout = await requestedPayout(tx, input.payoutId)
      const { count } = await tx.walletTransaction.updateMany({
        where: { id: payout.id, payoutStatus: "REQUESTED" },
        data: {
          payoutStatus: "PAID",
          payoutReference: input.reference,
          processedById: input.adminId,
        },
      })
      if (count === 0)
        throw new PayoutReviewError("Another admin has already reviewed this payout.")
      const amount = -payout.amountPaise
      await notify(tx, {
        userId: payout.student.userId,
        type: "PAYOUT_PAID",
        title: "Payout sent",
        body: `${formatINR(amount)} was sent to ${payout.payoutUpiId}. Bank reference ${input.reference}.`,
        href: "/student/wallet",
        dedupeKey: `payout:${payout.id}:paid`,
        data: {
          amountPaise: amount,
          upiId: payout.payoutUpiId ?? "",
          reference: input.reference,
        },
      })
      await recordAdminAction(tx, input.adminId, {
        action: "PAYOUT_PAID",
        target: { type: "PAYOUT", id: payout.id },
        before: { status: "REQUESTED" },
        after: {
          status: "PAID",
          amountPaise: amount,
          upiId: payout.payoutUpiId,
          reference: input.reference,
        },
      })
    })
  } catch (error) {
    if (error instanceof PayoutReviewError) throw error
    const { code, constraint } = databaseError(error)
    if (code === "23505" && constraint?.includes("payout_reference")) {
      throw new PayoutReviewError(
        "This bank reference is already recorded on another payout. Check the number.",
        "reference",
      )
    }
    if (code === "CR013")
      throw new PayoutReviewError("Another admin has already reviewed this payout.")
    throw error
  }
}

export async function rejectPayout(input: { adminId: string; payoutId: string; note: string }) {
  try {
    await db.$transaction(async (tx) => {
      const payout = await requestedPayout(tx, input.payoutId)
      const { count } = await tx.walletTransaction.updateMany({
        where: { id: payout.id, payoutStatus: "REQUESTED" },
        data: { payoutStatus: "REJECTED", note: input.note, processedById: input.adminId },
      })
      if (count === 0)
        throw new PayoutReviewError("Another admin has already reviewed this payout.")
      const amount = -payout.amountPaise
      await tx.walletTransaction.create({
        data: {
          studentId: payout.studentId,
          type: "PAYOUT_REVERSAL",
          amountPaise: amount,
          reversesId: payout.id,
          note: "Rejected payout returned to wallet",
        },
        select: { id: true },
      })
      await notify(tx, {
        userId: payout.student.userId,
        type: "PAYOUT_REJECTED",
        title: "Payout not sent",
        body: `${input.note} The ${formatINR(amount)} is back in your wallet.`,
        href: "/student/wallet",
        dedupeKey: `payout:${payout.id}:rejected`,
        data: { amountPaise: amount, upiId: payout.payoutUpiId ?? "", note: input.note },
      })
      await recordAdminAction(tx, input.adminId, {
        action: "PAYOUT_REJECTED",
        target: { type: "PAYOUT", id: payout.id },
        reason: input.note,
        before: { status: "REQUESTED" },
        after: { status: "REJECTED", amountPaise: amount, upiId: payout.payoutUpiId },
      })
    })
  } catch (error) {
    if (error instanceof PayoutReviewError) throw error
    if (databaseError(error).code === "CR013") {
      throw new PayoutReviewError("Another admin has already reviewed this payout.")
    }
    throw error
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export const PAYOUTS_PAGE_SIZE = 25

export async function listPayouts(tab: PayoutTab, page: number) {
  const where = { type: "PAYOUT" as const, payoutStatus: PAYOUT_STATUS[tab] }
  const [items, total, counts] = await Promise.all([
    db.walletTransaction.findMany({
      where,
      // The queue is worked oldest first; history is newest first.
      orderBy: tab === "requested" ? { createdAt: "asc" } : { processedAt: "desc" },
      skip: (page - 1) * PAYOUTS_PAGE_SIZE,
      take: PAYOUTS_PAGE_SIZE,
      select: {
        id: true,
        amountPaise: true,
        payoutUpiId: true,
        payoutStatus: true,
        payoutReference: true,
        note: true,
        createdAt: true,
        processedAt: true,
        processedBy: { select: { name: true } },
        student: {
          select: {
            id: true,
            phone: true,
            walletBalancePaise: true,
            user: { select: { name: true, email: true, emailVerified: true } },
            _count: {
              select: { referralsMade: { where: { status: "QUALIFIED" } } },
            },
          },
        },
        fraudFlags: {
          where: { status: "OPEN" },
          select: { id: true, signal: true, summary: true },
        },
      },
    }),
    db.walletTransaction.count({ where }),
    db.walletTransaction.groupBy({
      by: ["payoutStatus"],
      where: { type: "PAYOUT" },
      _count: { _all: true },
      _sum: { amountPaise: true },
    }),
  ])
  // Other open flags about the same student (shared UPI IDs point at the latest payout).
  const studentIds = [...new Set(items.map((item) => item.student.id))]
  const studentFlags = studentIds.length
    ? await db.fraudFlag.findMany({
        where: { status: "OPEN", studentId: { in: studentIds } },
        select: { id: true, signal: true, summary: true, studentId: true },
      })
    : []
  const byStatus = Object.fromEntries(
    counts.map((row) => [
      row.payoutStatus ?? "",
      { count: row._count._all, paise: Math.abs(row._sum.amountPaise ?? 0) },
    ]),
  )
  return {
    items: items.map((item) => {
      const flags = new Map(item.fraudFlags.map((flag) => [flag.id, flag]))
      for (const flag of studentFlags) {
        if (flag.studentId === item.student.id) flags.set(flag.id, flag)
      }
      return { ...item, amountPaise: -item.amountPaise, flags: [...flags.values()] }
    }),
    total,
    pages: Math.max(1, Math.ceil(total / PAYOUTS_PAGE_SIZE)),
    counts: {
      requested: byStatus.REQUESTED ?? { count: 0, paise: 0 },
      paid: byStatus.PAID ?? { count: 0, paise: 0 },
      rejected: byStatus.REJECTED ?? { count: 0, paise: 0 },
    } satisfies Record<PayoutTab, { count: number; paise: number }>,
  }
}

export type PayoutRow = Awaited<ReturnType<typeof listPayouts>>["items"][number]

/** The student's recent payouts, for the wallet panel. */
export async function recentPayouts(studentId: string) {
  return db.walletTransaction.findMany({
    where: { studentId, type: "PAYOUT" },
    orderBy: { createdAt: "desc" },
    take: 3,
    select: {
      id: true,
      amountPaise: true,
      payoutStatus: true,
      payoutUpiId: true,
      payoutReference: true,
      note: true,
      createdAt: true,
      processedAt: true,
    },
  })
}
