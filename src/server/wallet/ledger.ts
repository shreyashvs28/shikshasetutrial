import "server-only"

import type { WalletTransactionType } from "@/generated/prisma/enums"
import { isReferralTier, REFERRAL_TIER_BADGE, shortName } from "@/lib/referrals"
import { db } from "@/server/db"

/** The student's wallet ledger, newest first: every credit and debit with the running balance. */

export const LEDGER_PAGE_SIZE = 25

export type LedgerEntry = {
  id: string
  type: WalletTransactionType
  createdAt: Date
  amountPaise: number
  balanceAfterPaise: number
  title: string
  detail: string | null
  /** A credit later taken back, or a withdrawal returned. */
  undone: boolean
}

export async function listLedger(studentId: string, page: number) {
  const [rows, total] = await Promise.all([
    db.walletTransaction.findMany({
      where: { studentId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * LEDGER_PAGE_SIZE,
      take: LEDGER_PAGE_SIZE,
      select: {
        id: true,
        type: true,
        createdAt: true,
        amountPaise: true,
        balanceAfterPaise: true,
        availableAt: true,
        bonusTier: true,
        note: true,
        payoutStatus: true,
        payoutUpiId: true,
        payoutReference: true,
        referral: { select: { referee: { select: { user: { select: { name: true } } } } } },
        reverses: { select: { bonusTier: true, payoutUpiId: true } },
        reversedBy: { select: { id: true } },
      },
    }),
    db.walletTransaction.count({ where: { studentId } }),
  ])

  const entries: LedgerEntry[] = rows.map((row) => {
    const friend = row.referral ? shortName(row.referral.referee.user.name) : "a friend"
    const badgeOf = (tier: number | null | undefined) =>
      tier && isReferralTier(tier) ? REFERRAL_TIER_BADGE[tier] : "Tier"
    const base = {
      id: row.id,
      type: row.type,
      createdAt: row.createdAt,
      amountPaise: row.amountPaise,
      balanceAfterPaise: row.balanceAfterPaise,
      undone: row.reversedBy !== null,
    }
    switch (row.type) {
      case "REFERRAL_REWARD":
        return { ...base, title: `Reward: ${friend} paid their fee`, detail: null }
      case "REWARD_REVERSAL":
        return {
          ...base,
          title: `Reward taken back: ${friend}'s admission no longer counts`,
          detail: null,
        }
      case "TIER_BONUS":
        return {
          ...base,
          title: `${badgeOf(row.bonusTier)} bonus: ${row.bonusTier} friends paid`,
          detail: null,
        }
      case "TIER_BONUS_REVERSAL":
        return {
          ...base,
          title: `${badgeOf(row.reverses?.bonusTier)} bonus taken back`,
          detail: "Fewer friends count after a referral was voided.",
        }
      case "PAYOUT":
        return {
          ...base,
          title: `Withdrawal to ${row.payoutUpiId}`,
          detail:
            row.payoutStatus === "PAID"
              ? `Sent · bank reference ${row.payoutReference}`
              : row.payoutStatus === "REJECTED"
                ? `Not sent: ${row.note ?? "see the returned entry"}`
                : "Waiting for the ClassRefer team to send it",
        }
      case "PAYOUT_REVERSAL":
        return {
          ...base,
          title: "Returned to your wallet",
          detail: `The withdrawal to ${row.reverses?.payoutUpiId ?? "UPI"} wasn't sent.`,
        }
      case "ADJUSTMENT":
        return { ...base, title: "Adjustment by ClassRefer", detail: row.note }
    }
  })
  return { entries, total, pages: Math.max(1, Math.ceil(total / LEDGER_PAGE_SIZE)) }
}
