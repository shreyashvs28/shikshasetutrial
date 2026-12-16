import "server-only"

import { db } from "@/server/db"

/**
 * What part of a student's wallet can't be withdrawn yet, and why. The rule lives in the
 * database (cr_wallet_credit_holds, used by the payout trigger), so the pages and the
 * trigger always agree:
 * - a reward or tier bonus inside its 15-day hold
 * - a reward whose referral (or the admission that earned it) has an open fraud flag,
 *   and every tier bonus while any of the student's referrals has one
 */

const IST_OFFSET_MS = 330 * 60 * 1000
const istDay = (at: Date) => new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10)

type HoldRow = {
  transaction_id: string
  amount_paise: number
  available_at: Date
  time_held: boolean
  under_review: boolean
}

export type WalletHolds = {
  /** Everything held, for either reason (counted once, never more than the balance). */
  heldPaise: number
  /** Held only by time: frees up on its own. */
  timeHeldPaise: number
  /** Held while an admin reviews a flag (whatever its hold date). */
  reviewPaise: number
  /** The next credit that frees up by time alone. */
  nextRelease: { availableAt: Date; amountPaise: number } | null
  /** Per ledger entry, for the wallet page. */
  byTransaction: Map<string, { timeHeld: boolean; underReview: boolean; availableAt: Date }>
}

/**
 * The amounts are capped at the wallet balance, review first: a credit that went into a
 * withdrawal requested before its flag was raised isn't in the wallet any more, so it
 * isn't shown as held (the admin sees the flag on that payout instead).
 */
export async function walletHolds(studentId: string, now: Date): Promise<WalletHolds> {
  const [rows, profile] = await Promise.all([
    db.$queryRaw<HoldRow[]>`
      SELECT transaction_id, amount_paise, available_at, time_held, under_review
      FROM cr_wallet_credit_holds(${studentId}, ${now})`,
    db.studentProfile.findUnique({
      where: { id: studentId },
      select: { walletBalancePaise: true },
    }),
  ])
  const balance = Math.max(0, profile?.walletBalancePaise ?? 0)
  let timeHeld = 0
  let review = 0
  const byTransaction: WalletHolds["byTransaction"] = new Map()
  const timeHeldRows: HoldRow[] = []
  for (const row of rows) {
    byTransaction.set(row.transaction_id, {
      timeHeld: row.time_held,
      underReview: row.under_review,
      availableAt: row.available_at,
    })
    if (row.under_review) review += row.amount_paise
    else if (row.time_held) {
      timeHeld += row.amount_paise
      timeHeldRows.push(row)
    }
  }
  // Everything that frees up on the earliest release day (a reward and the tier bonus it
  // unlocked share a date), as the pages show dates, not times.
  const first = timeHeldRows.reduce<Date | null>(
    (earliest, row) => (!earliest || row.available_at < earliest ? row.available_at : earliest),
    null,
  )
  const release: WalletHolds["nextRelease"] = first
    ? {
        availableAt: first,
        amountPaise: timeHeldRows
          .filter((row) => istDay(row.available_at) === istDay(first))
          .reduce((sum, row) => sum + row.amount_paise, 0),
      }
    : null
  const reviewPaise = Math.min(review, balance)
  const timeHeldPaise = Math.min(timeHeld, balance - reviewPaise)
  return {
    heldPaise: reviewPaise + timeHeldPaise,
    timeHeldPaise,
    reviewPaise,
    nextRelease:
      release && timeHeldPaise > 0
        ? { ...release, amountPaise: Math.min(release.amountPaise, timeHeldPaise) }
        : null,
    byTransaction,
  }
}

/** Money the student can withdraw now: the balance less what's held (never below zero). */
export function availableFrom(balancePaise: number, holds: Pick<WalletHolds, "heldPaise">) {
  return Math.max(0, balancePaise - holds.heldPaise)
}
