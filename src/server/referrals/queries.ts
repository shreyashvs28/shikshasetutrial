import "server-only"

import { istMonthOf, istMonthRange } from "@/lib/format"
import {
  isReferralTier,
  REFERRAL_REWARD_LIMIT,
  type ReferralTier,
  shortName,
} from "@/lib/referrals"
import { db } from "@/server/db"

/** Read models for the student referral page. Every function takes the student's own id. */

export async function getReferralOverview(studentId: string) {
  const [byStatus, money, bonuses] = await Promise.all([
    db.referral.groupBy({
      by: ["status"],
      where: { referrerId: studentId },
      _count: { _all: true },
    }),
    db.walletTransaction.groupBy({
      by: ["type"],
      where: {
        studentId,
        type: { in: ["REFERRAL_REWARD", "REWARD_REVERSAL", "TIER_BONUS", "TIER_BONUS_REVERSAL"] },
      },
      _sum: { amountPaise: true },
    }),
    db.walletTransaction.findMany({
      where: { studentId, type: "TIER_BONUS", reversedBy: { is: null } },
      select: { bonusTier: true, createdAt: true },
    }),
  ])
  const counts = Object.fromEntries(byStatus.map((row) => [row.status, row._count._all]))
  const sums = Object.fromEntries(money.map((row) => [row.type, row._sum.amountPaise ?? 0]))
  const rewarded = Math.min(counts.QUALIFIED ?? 0, REFERRAL_REWARD_LIMIT)
  return {
    rewarded,
    /** Friends who paid, including any over the reward limit. */
    paid: (counts.QUALIFIED ?? 0) + (counts.CAP_REACHED ?? 0),
    pending: counts.PENDING ?? 0,
    joined: byStatus.reduce((sum, row) => sum + row._count._all, 0),
    rewardsPaise: (sums.REFERRAL_REWARD ?? 0) + (sums.REWARD_REVERSAL ?? 0),
    bonusesPaise: (sums.TIER_BONUS ?? 0) + (sums.TIER_BONUS_REVERSAL ?? 0),
    /** Tiers whose bonus the student holds now (a badge each). */
    badges: bonuses
      .map((bonus) => ({ tier: bonus.bonusTier, at: bonus.createdAt }))
      .filter(
        (badge): badge is { tier: ReferralTier; at: Date } =>
          badge.tier !== null && isReferralTier(badge.tier),
      )
      .sort((a, b) => a.tier - b.tier),
  }
}

export const FRIENDS_PAGE_SIZE = 20

export type FriendStage = "JOINED" | "COUPON" | "PAID" | "NOT_COUNTED"

/** Everyone who joined with the student's code, newest first, with how far they got. */
export async function listReferredFriends(studentId: string, page: number) {
  const [rows, total] = await Promise.all([
    db.referral.findMany({
      where: { referrerId: studentId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * FRIENDS_PAGE_SIZE,
      take: FRIENDS_PAGE_SIZE,
      select: {
        id: true,
        status: true,
        createdAt: true,
        qualifiedAt: true,
        referee: {
          select: {
            user: { select: { name: true } },
            _count: { select: { enrollments: true } },
          },
        },
        walletTransactions: {
          where: { type: "REFERRAL_REWARD" },
          select: { amountPaise: true, availableAt: true, reversedBy: { select: { id: true } } },
        },
        fraudFlags: { where: { status: "OPEN" }, select: { id: true } },
        qualifyingEnrollment: {
          select: { fraudFlags: { where: { status: "OPEN" }, select: { id: true } } },
        },
      },
    }),
    db.referral.count({ where: { referrerId: studentId } }),
  ])
  return {
    total,
    pages: Math.max(1, Math.ceil(total / FRIENDS_PAGE_SIZE)),
    friends: rows.map((row) => {
      const reward = row.walletTransactions[0]
      const stage: FriendStage =
        row.status === "VOID"
          ? "NOT_COUNTED"
          : row.status === "QUALIFIED" || row.status === "CAP_REACHED"
            ? "PAID"
            : row.referee._count.enrollments > 0
              ? "COUPON"
              : "JOINED"
      return {
        id: row.id,
        name: shortName(row.referee.user.name),
        status: row.status,
        stage,
        joinedAt: row.createdAt,
        paidAt: row.qualifiedAt,
        rewardPaise: reward && !reward.reversedBy ? reward.amountPaise : 0,
        rewardAvailableAt: reward && !reward.reversedBy ? reward.availableAt : null,
        underReview:
          row.status !== "VOID" &&
          (row.fraudFlags.length > 0 || (row.qualifyingEnrollment?.fraudFlags.length ?? 0) > 0),
      }
    }),
  }
}

export type ReferredFriend = Awaited<ReturnType<typeof listReferredFriends>>["friends"][number]

export const LEADERBOARD_SIZE = 10
export type LeaderboardScope = "month" | "all"

type BoardRow = {
  referrer_id: string
  paid: number
  reached_at: Date
  name: string
  locality: string | null
}

/**
 * The opt-in leaderboard: students who turned it on, by friends who paid (in this IST
 * month, or ever). Ties go to whoever got there first. Only a short name and the area
 * are shown. The viewer always sees where they stand, on the board or not.
 */
export async function getLeaderboard(viewerId: string, scope: LeaderboardScope, now: Date) {
  const month = istMonthOf(now)
  const since = scope === "month" ? istMonthRange(month.year, month.month).start : new Date(0)
  const [rows, viewer, ranked] = await Promise.all([
    db.$queryRaw<BoardRow[]>`
      WITH counts AS (
        SELECT r.referrer_id, count(*)::int AS paid, max(r.qualified_at) AS reached_at
        FROM referrals r
        WHERE r.status IN ('QUALIFIED', 'CAP_REACHED') AND r.qualified_at >= ${since}
        GROUP BY r.referrer_id
      )
      SELECT c.referrer_id, c.paid, c.reached_at, u.name, sp.locality
      FROM counts c
      JOIN student_profiles sp ON sp.id = c.referrer_id
      JOIN users u ON u.id = sp.user_id
      WHERE sp.leaderboard_opt_in
      ORDER BY c.paid DESC, c.reached_at ASC, c.referrer_id
      LIMIT ${LEADERBOARD_SIZE}`,
    db.$queryRaw<{ paid: number; reached_at: Date | null; opt_in: boolean }[]>`
      SELECT (SELECT count(*) FROM referrals r
               WHERE r.referrer_id = sp.id AND r.status IN ('QUALIFIED', 'CAP_REACHED')
                 AND r.qualified_at >= ${since})::int AS paid,
             (SELECT max(r.qualified_at) FROM referrals r
               WHERE r.referrer_id = sp.id AND r.status IN ('QUALIFIED', 'CAP_REACHED')
                 AND r.qualified_at >= ${since}) AS reached_at,
             sp.leaderboard_opt_in AS opt_in
      FROM student_profiles sp WHERE sp.id = ${viewerId}`,
    db.$queryRaw<{ students: number }[]>`
      SELECT count(DISTINCT r.referrer_id)::int AS students
      FROM referrals r JOIN student_profiles sp ON sp.id = r.referrer_id
      WHERE sp.leaderboard_opt_in AND r.status IN ('QUALIFIED', 'CAP_REACHED')
        AND r.qualified_at >= ${since}`,
  ])
  const me = viewer[0]
  let rank: number | null = null
  if (me && me.paid > 0 && me.reached_at) {
    const [ahead] = await db.$queryRaw<{ ahead: number }[]>`
      WITH counts AS (
        SELECT r.referrer_id, count(*)::int AS paid, max(r.qualified_at) AS reached_at
        FROM referrals r
        WHERE r.status IN ('QUALIFIED', 'CAP_REACHED') AND r.qualified_at >= ${since}
        GROUP BY r.referrer_id
      )
      SELECT count(*)::int AS ahead
      FROM counts c JOIN student_profiles sp ON sp.id = c.referrer_id
      WHERE sp.leaderboard_opt_in AND sp.id <> ${viewerId}
        AND (c.paid > ${me.paid} OR (c.paid = ${me.paid} AND c.reached_at < ${me.reached_at}))`
    rank = (ahead?.ahead ?? 0) + 1
  }
  return {
    scope,
    entries: rows.map((row, index) => ({
      rank: index + 1,
      isViewer: row.referrer_id === viewerId,
      name: shortName(row.name),
      area: row.locality,
      paid: row.paid,
    })),
    onBoard: ranked[0]?.students ?? 0,
    viewer: { optIn: me?.opt_in ?? false, paid: me?.paid ?? 0, rank },
  }
}

export type Leaderboard = Awaited<ReturnType<typeof getLeaderboard>>
