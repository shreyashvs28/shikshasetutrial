import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import { formatDate, formatINR } from "@/lib/format"
import {
  isReferralTier,
  nextReferralTier,
  REFERRAL_REWARD_LIMIT,
  REFERRAL_REWARD_PAISE,
  REFERRAL_TIER_BADGE,
  REFERRAL_TIER_BONUS_PAISE,
  type ReferralTier,
  REWARD_HOLD_DAYS,
} from "@/lib/referrals"
import { type ActivityEntry, recordActivity, SYSTEM_ACTIVITY_ACTOR } from "@/server/activity/log"
import { recordAdminAction } from "@/server/admin/audit"
import { checkReferralSignals, raiseAutomaticFlags } from "@/server/fraud/signals"
import { notify, type NotifyInput } from "@/server/notifications/notify"

/**
 * The referral rule engine, run inside the transaction that changes the admission:
 *
 * - When a referred student's fee is recorded (their first fee-paid admission), the
 *   referral qualifies: the referrer gets REFERRAL_REWARD_PAISE, held for
 *   REWARD_HOLD_DAYS, or the referral is marked CAP_REACHED after
 *   REFERRAL_REWARD_LIMIT rewards. Reaching 3, 5 or 10 rewarded friends adds that tier's
 *   bonus, held the same way. Both students are told. The referral fraud checks run in
 *   the same transaction, so a flagged reward is held from the moment it's credited.
 * - When an admin voids a referral (the admission was cancelled, or fraud), its reward
 *   is reversed, and so is any tier bonus the referrer no longer reaches. Money already
 *   withdrawn can't be taken back (the wallet can't go negative): what's missing goes to
 *   the fraud queue.
 *
 * Nothing is paid for a sign-up, a coupon, an application or an admission: only for a
 * fee the class has recorded. The database checks every step again
 * (cr_referrals_guard, cr_wallet_transactions_insert).
 *
 * One rule for the queries here: **no nested `select` with sibling relations**. Prisma
 * loads the relations of one `select` at the same time, and inside a transaction every
 * query shares a single connection, so node-postgres has to queue them. It warns that
 * this is going away in pg 9 ("Calling client.query() when the client is already
 * executing a query is deprecated"). Read related rows with a join in `$queryRaw`, a
 * relation filter, or one query after another.
 */

type Tx = Prisma.TransactionClient

/** The row `qualifyReferralOnFeePaid` works from (snake_case: straight from SQL). */
type QualifiableReferral = {
  id: string
  status: string
  referrer_id: string
  referrer_user_id: string
  referrer_name: string
  referee_user_id: string
  referee_name: string
}

/** The row `voidReferral` works from (snake_case: it comes straight from SQL). */
type VoidableReferral = {
  id: string
  status: string
  referrer_id: string
  qualifying_enrollment_id: string | null
  referrer_user_id: string
  referrer_name: string
  referee_name: string
}

const DAY_MS = 24 * 60 * 60 * 1000
const firstName = (name: string) => name.replace(/^Dr\.\s+/, "").split(" ")[0] ?? name

/** Waits for other changes to this student's wallet and referral slots to finish. */
async function lockStudent(tx: Tx, studentId: string) {
  const rows = await tx.$queryRaw<{ wallet_balance_paise: number }[]>`
    SELECT wallet_balance_paise FROM student_profiles WHERE id = ${studentId} FOR UPDATE`
  return rows[0]?.wallet_balance_paise ?? 0
}

/** Tier bonuses the student holds now (credited and not taken back), by tier. */
async function heldBonuses(tx: Tx, studentId: string) {
  const bonuses = await tx.walletTransaction.findMany({
    where: { studentId, type: "TIER_BONUS", reversedBy: { is: null } },
    select: { id: true, bonusTier: true, amountPaise: true, referralId: true },
  })
  return bonuses.filter(
    (bonus): bonus is typeof bonus & { bonusTier: ReferralTier; referralId: string } =>
      bonus.bonusTier !== null && isReferralTier(bonus.bonusTier) && bonus.referralId !== null,
  )
}

export type QualifyResult = {
  outcome: "NONE" | "QUALIFIED" | "CAP_REACHED"
  tierReached?: ReferralTier
}

export async function qualifyReferralOnFeePaid(
  tx: Tx,
  input: { enrollmentId: string; studentId: string; className: string; at: Date },
): Promise<QualifyResult> {
  // One join, not a nested select: see the note at the top of this file.
  const [referral] = await tx.$queryRaw<QualifiableReferral[]>`
    SELECT r.id, r.status::text AS status, r.referrer_id,
           rp.user_id AS referrer_user_id, ru.name AS referrer_name,
           ep.user_id AS referee_user_id, eu.name AS referee_name
    FROM referrals r
    JOIN student_profiles rp ON rp.id = r.referrer_id
    JOIN users ru ON ru.id = rp.user_id
    JOIN student_profiles ep ON ep.id = r.referee_id
    JOIN users eu ON eu.id = ep.user_id
    WHERE r.referee_id = ${input.studentId}`
  if (!referral || referral.status !== "PENDING") return { outcome: "NONE" }

  await lockStudent(tx, referral.referrer_id)
  const rewarded = await tx.referral.count({
    where: { referrerId: referral.referrer_id, status: "QUALIFIED" },
  })
  const capped = rewarded >= REFERRAL_REWARD_LIMIT
  // A second fee-paid admission for the same student at the same moment finds it no
  // longer pending and does nothing.
  const { count } = await tx.referral.updateMany({
    where: { id: referral.id, status: "PENDING" },
    data: {
      status: capped ? "CAP_REACHED" : "QUALIFIED",
      qualifyingEnrollmentId: input.enrollmentId,
      qualifiedAt: input.at,
    },
  })
  if (count === 0) return { outcome: "NONE" }

  const friend = firstName(referral.referee_name)
  const referrer = firstName(referral.referrer_name)
  const notifications: NotifyInput[] = []
  const activity: ActivityEntry[] = []
  let tierReached: ReferralTier | undefined

  if (capped) {
    notifications.push({
      userId: referral.referrer_user_id,
      type: "REFERRAL_QUALIFIED",
      title: `${friend} paid their fee`,
      body: `You've already earned the most rewards the programme gives (${REFERRAL_REWARD_LIMIT}), so this referral doesn't add to your wallet. Thank you for spreading the word.`,
      href: "/student/referrals",
      dedupeKey: `referral-qualified:${referral.id}`,
      // Nothing was earned, so no email.
      send: false,
    })
  } else {
    const availableAt = new Date(input.at.getTime() + REWARD_HOLD_DAYS * DAY_MS)
    await tx.walletTransaction.create({
      data: {
        studentId: referral.referrer_id,
        type: "REFERRAL_REWARD",
        amountPaise: REFERRAL_REWARD_PAISE,
        referralId: referral.id,
        availableAt,
      },
      select: { id: true },
    })
    notifications.push(
      {
        userId: referral.referrer_user_id,
        type: "REFERRAL_QUALIFIED",
        title: `You earned ${formatINR(REFERRAL_REWARD_PAISE)}`,
        body: `${friend} paid their fee at ${input.className}. You can withdraw the reward from ${formatDate(availableAt)}.`,
        href: "/student/wallet",
        dedupeKey: `referral-qualified:${referral.id}`,
        data: {
          friendName: referral.referee_name,
          className: input.className,
          amountPaise: REFERRAL_REWARD_PAISE,
          availableAt: availableAt.toISOString(),
        },
      },
      {
        userId: referral.referee_user_id,
        type: "REFERRAL_QUALIFIED",
        title: `Thanks for joining with ${referrer}'s code`,
        body: `${referrer} earned ${formatINR(REFERRAL_REWARD_PAISE)} because you completed your admission. Share your own code to earn rewards too.`,
        href: "/student/referrals",
        dedupeKey: `referral-qualified:${referral.id}:referee`,
        // A thank-you, not a reward: in the app only.
        send: false,
      },
    )
    activity.push({
      action: "REWARD_CREDITED",
      actor: SYSTEM_ACTIVITY_ACTOR,
      userId: referral.referrer_user_id,
      target: { type: "REFERRAL", id: referral.id },
      details: {
        amountPaise: REFERRAL_REWARD_PAISE,
        friend: referral.referee_name,
        enrollmentId: input.enrollmentId,
        availableAt,
      },
    })

    // A tier reached for the first time, or reached again after its bonus was taken
    // back (one bonus per tier at a time; the database checks both).
    const total = rewarded + 1
    if (isReferralTier(total)) {
      const tier = total
      const already = (await heldBonuses(tx, referral.referrer_id)).some(
        (bonus) => bonus.bonusTier === tier,
      )
      if (!already) {
        const bonus = REFERRAL_TIER_BONUS_PAISE[tier]
        await tx.walletTransaction.create({
          data: {
            studentId: referral.referrer_id,
            type: "TIER_BONUS",
            amountPaise: bonus,
            bonusTier: tier,
            referralId: referral.id,
            availableAt,
          },
          select: { id: true },
        })
        tierReached = tier
        const next = nextReferralTier(tier)
        notifications.push({
          userId: referral.referrer_user_id,
          type: "REFERRAL_TIER_UNLOCKED",
          title: `${REFERRAL_TIER_BADGE[tier]} badge: ${formatINR(bonus)} bonus`,
          body: `${tier} friends have joined and paid, so you earned a ${formatINR(bonus)} bonus on top of your rewards. You can withdraw it from ${formatDate(availableAt)}.${next ? ` ${REFERRAL_TIER_BADGE[next]} unlocks at ${next} friends.` : ""}`,
          href: "/student/referrals",
          dedupeKey: `tier:${referral.referrer_id}:${tier}:${referral.id}`,
          data: {
            tier,
            badge: REFERRAL_TIER_BADGE[tier],
            bonusPaise: bonus,
            availableAt: availableAt.toISOString(),
            ...(next ? { nextTier: next, nextBadge: REFERRAL_TIER_BADGE[next] } : {}),
          },
        })
        activity.push({
          action: "TIER_BONUS_CREDITED",
          actor: SYSTEM_ACTIVITY_ACTOR,
          userId: referral.referrer_user_id,
          target: { type: "REFERRAL", id: referral.id },
          details: { tier, badge: REFERRAL_TIER_BADGE[tier], amountPaise: bonus, availableAt },
        })
      }
    }
  }
  await notify(tx, notifications)
  await recordActivity(tx, activity)
  await checkReferralSignals(tx, [referral.id])
  return { outcome: capped ? "CAP_REACHED" : "QUALIFIED", tierReached }
}

export type VoidResult =
  | { outcome: "NONE" }
  | {
      outcome: "VOIDED"
      reversedPaise: number
      notRecoveredPaise: number
      bonusesReversed: ReferralTier[]
    }

/**
 * Voids a referral as an admin and reverses its reward, and any tier bonus the referrer
 * no longer reaches, where the wallet allows it. Records the admin action. Does nothing
 * for a referral that is already void.
 */
export async function voidReferral(
  tx: Tx,
  input: { referralId: string; adminId: string; reason: string; enrollmentId?: string | null },
): Promise<VoidResult> {
  // One join, not a nested select: see the note on sibling relations at the top.
  const [referral] = await tx.$queryRaw<VoidableReferral[]>`
    SELECT r.id, r.status::text AS status, r.referrer_id, r.qualifying_enrollment_id,
           rp.user_id AS referrer_user_id, ru.name AS referrer_name, eu.name AS referee_name
    FROM referrals r
    JOIN student_profiles rp ON rp.id = r.referrer_id
    JOIN users ru ON ru.id = rp.user_id
    JOIN student_profiles ep ON ep.id = r.referee_id
    JOIN users eu ON eu.id = ep.user_id
    WHERE r.id = ${input.referralId}`
  if (!referral || referral.status === "VOID") return { outcome: "NONE" }

  let balance = await lockStudent(tx, referral.referrer_id)
  const { count } = await tx.referral.updateMany({
    where: { id: referral.id, status: { not: "VOID" } },
    data: { status: "VOID", voidReason: input.reason, voidedAt: new Date() },
  })
  if (count === 0) return { outcome: "NONE" }

  const friend = referral.referee_name
  const notifications: NotifyInput[] = []
  let reversedPaise = 0
  let notRecoveredPaise = 0

  // A relation filter, not a nested select, so this stays one query.
  const reward = await tx.walletTransaction.findFirst({
    where: { referralId: referral.id, type: "REFERRAL_REWARD", reversedBy: { is: null } },
    select: { id: true, amountPaise: true },
  })
  if (reward) {
    if (balance >= reward.amountPaise) {
      await tx.walletTransaction.create({
        data: {
          studentId: referral.referrer_id,
          type: "REWARD_REVERSAL",
          amountPaise: -reward.amountPaise,
          referralId: referral.id,
          reversesId: reward.id,
          note: input.reason,
        },
        select: { id: true },
      })
      balance -= reward.amountPaise
      reversedPaise += reward.amountPaise
      notifications.push({
        userId: referral.referrer_user_id,
        type: "REFERRAL_REVERSED",
        title: `Your ${formatINR(reward.amountPaise)} referral reward was reversed`,
        body: `${firstName(friend)}'s admission no longer counts, so the reward has been taken back from your wallet. Contact the ClassRefer team if you think this is a mistake.`,
        href: "/student/wallet",
        dedupeKey: `referral-reversed:${referral.id}`,
        data: { kind: "reward", amountPaise: reward.amountPaise, friendName: friend },
      })
    } else {
      notRecoveredPaise += reward.amountPaise
    }
  }

  // Tier bonuses above the referrer's new rewarded count, highest first.
  const remaining = await tx.referral.count({
    where: { referrerId: referral.referrer_id, status: "QUALIFIED" },
  })
  const bonusesReversed: ReferralTier[] = []
  const lost = (await heldBonuses(tx, referral.referrer_id))
    .filter((bonus) => bonus.bonusTier > remaining)
    .sort((a, b) => b.bonusTier - a.bonusTier)
  for (const bonus of lost) {
    if (balance >= bonus.amountPaise) {
      await tx.walletTransaction.create({
        data: {
          studentId: referral.referrer_id,
          type: "TIER_BONUS_REVERSAL",
          amountPaise: -bonus.amountPaise,
          referralId: bonus.referralId,
          reversesId: bonus.id,
          note: `Below ${bonus.bonusTier} rewarded friends after a voided referral: ${input.reason}`.slice(
            0,
            1000,
          ),
        },
        select: { id: true },
      })
      balance -= bonus.amountPaise
      reversedPaise += bonus.amountPaise
      bonusesReversed.push(bonus.bonusTier)
      notifications.push({
        userId: referral.referrer_user_id,
        type: "REFERRAL_REVERSED",
        title: `Your ${REFERRAL_TIER_BADGE[bonus.bonusTier]} bonus was taken back`,
        body: `One of your referrals no longer counts, so you have ${remaining} rewarded friend${remaining === 1 ? "" : "s"}, below the ${bonus.bonusTier} needed for the ${formatINR(bonus.amountPaise)} bonus. You'll earn it again when another friend pays.`,
        href: "/student/wallet",
        dedupeKey: `tier-reversed:${bonus.id}`,
        data: {
          kind: "bonus",
          amountPaise: bonus.amountPaise,
          badge: REFERRAL_TIER_BADGE[bonus.bonusTier],
        },
      })
    } else {
      notRecoveredPaise += bonus.amountPaise
    }
  }

  if (notRecoveredPaise > 0) {
    await raiseAutomaticFlags(tx, [
      {
        signal: "REWARD_NOT_RECOVERED",
        dedupeKey: `reward-not-recovered:${referral.id}`,
        summary: `${referral.referrer_name}'s referral of ${friend} was voided, but ${formatINR(notRecoveredPaise)} of rewards and bonuses had already been withdrawn. Only ${formatINR(balance)} is left in the wallet, so that part wasn't taken back.`,
        evidence: { notRecoveredPaise, walletBalancePaise: balance, reversedPaise },
        referralId: referral.id,
        studentId: referral.referrer_id,
        enrollmentId: input.enrollmentId ?? referral.qualifying_enrollment_id ?? null,
      },
    ])
  }
  await notify(tx, notifications)

  await recordAdminAction(tx, input.adminId, {
    action: "REFERRAL_VOIDED",
    target: { type: "REFERRAL", id: referral.id },
    reason: input.reason,
    before: { status: referral.status },
    after: { status: "VOID", reversedPaise, notRecoveredPaise, bonusesReversed },
  })
  return { outcome: "VOIDED", reversedPaise, notRecoveredPaise, bonusesReversed }
}

/** The referral that a fee-paid admission qualified, if any. */
export async function referralQualifiedBy(tx: Tx, enrollmentId: string) {
  return tx.referral.findUnique({
    where: { qualifyingEnrollmentId: enrollmentId },
    select: { id: true, status: true },
  })
}
