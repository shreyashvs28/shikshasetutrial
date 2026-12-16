import "server-only"

import type { AnalyticsPeriod } from "@/server/class/analytics"
import { db } from "@/server/db"

/**
 * Platform analytics for admins. Months are IST calendar months.
 *
 * - Gross commission: commission on admissions whose fee was paid in the period.
 * - Reversals: commission on fee-paid admissions an admin cancelled in the period.
 * - Revenue: gross commission minus reversals.
 * - Reward cost: referral rewards and tier bonuses credited in the period, minus those\n *   taken back.
 * - Net: revenue minus reward cost.
 * - Referral conversion: of the students who joined with a referral code in the period,
 *   the share whose first admission has reached fee paid so far (void referrals don't count).
 * - Funnel: what happened to the coupons issued in the period.
 */

const DAY_MS = 24 * 60 * 60 * 1000
const IST = "Asia/Kolkata"

function periodStart(period: AnalyticsPeriod, now: Date): Date {
  if (period === "30d") return new Date(now.getTime() - 30 * DAY_MS)
  if (period === "90d") return new Date(now.getTime() - 90 * DAY_MS)
  const ist = new Date(now.getTime() + 330 * 60 * 1000)
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 11, 1) - 330 * 60 * 1000)
}

type SummaryRow = {
  gross: bigint
  reversals: bigint
  rewards: bigint
  reward_reversals: bigint
  fee_paid: number
  coupons: number
  referred: number
  referred_converted: number
  signups: number
  signups_converted: number
}

type MonthRow = {
  month: string
  gross: bigint
  reversals: bigint
  rewards: bigint
  reward_reversals: bigint
  referred: number
  referred_converted: number
}

type ClassRow = {
  partner_id: string
  name: string
  coupons: number
  fee_paid: number
  revenue: bigint
}

type FunnelRow = {
  issued: number
  applied: number
  admitted: number
  paid: number
  expired: number
  rejected: number
  cancelled: number
  open: number
}

export async function getPlatformAnalytics(period: AnalyticsPeriod, now: Date) {
  const start = periodStart(period, now)
  const [summaryRows, monthRows, classRows, funnelRows] = await Promise.all([
    db.$queryRaw<SummaryRow[]>`
      SELECT
        (SELECT coalesce(sum(c.commission_paise), 0) FROM enrollments e JOIN coupons c ON c.enrollment_id = e.id
          WHERE e.fee_paid_at >= ${start})::bigint AS gross,
        (SELECT coalesce(sum(c.commission_paise), 0) FROM enrollments e JOIN coupons c ON c.enrollment_id = e.id
          WHERE e.status = 'CANCELLED' AND e.fee_paid_at IS NOT NULL AND e.closed_at >= ${start})::bigint AS reversals,
        (SELECT coalesce(sum(amount_paise), 0) FROM wallet_transactions
          WHERE type IN ('REFERRAL_REWARD', 'TIER_BONUS') AND created_at >= ${start})::bigint AS rewards,
        (SELECT coalesce(-sum(amount_paise), 0) FROM wallet_transactions
          WHERE type IN ('REWARD_REVERSAL', 'TIER_BONUS_REVERSAL') AND created_at >= ${start})::bigint AS reward_reversals,
        (SELECT count(*) FROM enrollments WHERE fee_paid_at >= ${start} AND status = 'FEE_PAID')::int AS fee_paid,
        (SELECT count(*) FROM enrollments WHERE created_at >= ${start})::int AS coupons,
        (SELECT count(*) FROM referrals WHERE created_at >= ${start})::int AS referred,
        (SELECT count(*) FROM referrals WHERE created_at >= ${start}
          AND status IN ('QUALIFIED', 'CAP_REACHED'))::int AS referred_converted,
        (SELECT count(*) FROM student_profiles WHERE created_at >= ${start})::int AS signups,
        (SELECT count(*) FROM student_profiles sp WHERE sp.created_at >= ${start}
          AND EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = sp.id AND e.status = 'FEE_PAID'))::int AS signups_converted`,
    db.$queryRaw<MonthRow[]>`
      WITH months AS (
        SELECT generate_series(
          date_trunc('month', ${now}::timestamptz AT TIME ZONE ${IST}) - interval '11 months',
          date_trunc('month', ${now}::timestamptz AT TIME ZONE ${IST}),
          interval '1 month'
        ) AS m
      ),
      paid AS (
        SELECT date_trunc('month', e.fee_paid_at AT TIME ZONE ${IST}) AS paid_m,
               CASE WHEN e.status = 'CANCELLED' THEN date_trunc('month', e.closed_at AT TIME ZONE ${IST}) END AS reversed_m,
               c.commission_paise
        FROM enrollments e JOIN coupons c ON c.enrollment_id = e.id
        WHERE e.fee_paid_at IS NOT NULL
      ),
      w AS (
        SELECT type, amount_paise, date_trunc('month', created_at AT TIME ZONE ${IST}) AS m
        FROM wallet_transactions WHERE type IN ('REFERRAL_REWARD', 'REWARD_REVERSAL', 'TIER_BONUS', 'TIER_BONUS_REVERSAL')
      ),
      r AS (
        SELECT date_trunc('month', created_at AT TIME ZONE ${IST}) AS m,
               status IN ('QUALIFIED', 'CAP_REACHED') AS converted
        FROM referrals
      )
      SELECT to_char(months.m, 'YYYY-MM') AS month,
        (SELECT coalesce(sum(commission_paise), 0) FROM paid WHERE paid_m = months.m)::bigint AS gross,
        (SELECT coalesce(sum(commission_paise), 0) FROM paid WHERE reversed_m = months.m)::bigint AS reversals,
        (SELECT coalesce(sum(amount_paise), 0) FROM w WHERE type IN ('REFERRAL_REWARD', 'TIER_BONUS') AND w.m = months.m)::bigint AS rewards,
        (SELECT coalesce(-sum(amount_paise), 0) FROM w WHERE type IN ('REWARD_REVERSAL', 'TIER_BONUS_REVERSAL') AND w.m = months.m)::bigint AS reward_reversals,
        (SELECT count(*) FROM r WHERE r.m = months.m)::int AS referred,
        (SELECT count(*) FROM r WHERE r.m = months.m AND r.converted)::int AS referred_converted
      FROM months
      ORDER BY months.m`,
    db.$queryRaw<ClassRow[]>`
      SELECT p.id AS partner_id, p.name,
             count(e.id) FILTER (WHERE e.created_at >= ${start})::int AS coupons,
             count(e.id) FILTER (WHERE e.fee_paid_at >= ${start} AND e.status = 'FEE_PAID')::int AS fee_paid,
             coalesce(sum(c.commission_paise) FILTER (WHERE e.fee_paid_at >= ${start} AND e.status = 'FEE_PAID'), 0)::bigint AS revenue
      FROM class_partners p
      LEFT JOIN enrollments e ON e.partner_id = p.id
      LEFT JOIN coupons c ON c.enrollment_id = e.id
      GROUP BY p.id, p.name
      HAVING count(e.id) FILTER (WHERE e.created_at >= ${start}) > 0
          OR count(e.id) FILTER (WHERE e.fee_paid_at >= ${start} AND e.status = 'FEE_PAID') > 0
      ORDER BY revenue DESC, fee_paid DESC, p.name
      LIMIT 10`,
    db.$queryRaw<FunnelRow[]>`
      SELECT
        count(*)::int AS issued,
        count(*) FILTER (WHERE e.applied_at IS NOT NULL)::int AS applied,
        count(*) FILTER (WHERE e.admitted_at IS NOT NULL)::int AS admitted,
        count(*) FILTER (WHERE e.fee_paid_at IS NOT NULL)::int AS paid,
        count(*) FILTER (WHERE e.status = 'EXPIRED'
          OR (e.status = 'COUPON_ISSUED' AND c.expires_at <= ${now}))::int AS expired,
        count(*) FILTER (WHERE e.status = 'REJECTED')::int AS rejected,
        count(*) FILTER (WHERE e.status = 'CANCELLED')::int AS cancelled,
        count(*) FILTER (WHERE e.status IN ('APPLIED', 'ADMITTED')
          OR (e.status = 'COUPON_ISSUED' AND c.expires_at > ${now}))::int AS open
      FROM enrollments e JOIN coupons c ON c.enrollment_id = e.id
      WHERE e.created_at >= ${start}`,
  ])

  const s = summaryRows[0]!
  const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null)
  const gross = Number(s.gross)
  const reversals = Number(s.reversals)
  const rewardCost = Number(s.rewards) - Number(s.reward_reversals)
  return {
    period,
    start,
    summary: {
      grossPaise: gross,
      reversalsPaise: reversals,
      revenuePaise: gross - reversals,
      rewardCostPaise: rewardCost,
      netPaise: gross - reversals - rewardCost,
      feePaid: s.fee_paid,
      coupons: s.coupons,
      referred: s.referred,
      referredConverted: s.referred_converted,
      referralConversion: rate(s.referred_converted, s.referred),
      signups: s.signups,
      signupsConverted: s.signups_converted,
      signupConversion: rate(s.signups_converted, s.signups),
    },
    months: monthRows.map((row) => {
      const revenue = Number(row.gross) - Number(row.reversals)
      const rewardCostMonth = Number(row.rewards) - Number(row.reward_reversals)
      return {
        month: row.month,
        revenuePaise: revenue,
        reversalsPaise: Number(row.reversals),
        rewardCostPaise: rewardCostMonth,
        netPaise: revenue - rewardCostMonth,
        referred: row.referred,
        referredConverted: row.referred_converted,
        referralConversion: rate(row.referred_converted, row.referred),
      }
    }),
    topClasses: classRows.map((row) => ({
      partnerId: row.partner_id,
      name: row.name,
      coupons: row.coupons,
      feePaid: row.fee_paid,
      revenuePaise: Number(row.revenue),
    })),
    funnel: funnelRows[0]!,
  }
}

export type PlatformAnalytics = Awaited<ReturnType<typeof getPlatformAnalytics>>
