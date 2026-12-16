import "server-only"

import { istMonthRange } from "@/lib/format"
import type { StatementPeriod } from "@/server/class/commission"
import { db } from "@/server/db"

/**
 * Admin reports. Months are IST calendar months.
 *
 * - Commission: what each class owes for its fee-paid admissions in the period, by the
 *   month the fee was paid. Commission % and amount were fixed on each coupon at issue.
 *   An admission an admin cancelled after the fee was paid is counted as reversed and
 *   owes nothing. A statement, not an invoice: payments from classes aren't tracked.
 * - Payouts: rewards credited, payouts requested, paid and rejected by month, and what
 *   ClassRefer owes students right now.
 */

function periodRange(period: StatementPeriod) {
  if (period.kind === "month") return istMonthRange(period.year, period.month)
  return {
    start: istMonthRange(period.year, 1).start,
    end: istMonthRange(period.year + 1, 1).start,
  }
}

type ClassRow = {
  partner_id: string
  name: string
  admissions: number
  reversed: number
  collected: bigint
  coupon_fees: bigint
  commission: bigint
}

export async function commissionByClass(period: StatementPeriod) {
  const { start, end } = periodRange(period)
  const rows = await db.$queryRaw<ClassRow[]>`
    SELECT p.id AS partner_id, p.name,
           count(*) FILTER (WHERE e.status = 'FEE_PAID')::int AS admissions,
           count(*) FILTER (WHERE e.status = 'CANCELLED')::int AS reversed,
           coalesce(sum(e.amount_collected_paise) FILTER (WHERE e.status = 'FEE_PAID'), 0)::bigint AS collected,
           coalesce(sum(c.final_fee_paise) FILTER (WHERE e.status = 'FEE_PAID'), 0)::bigint AS coupon_fees,
           coalesce(sum(c.commission_paise) FILTER (WHERE e.status = 'FEE_PAID'), 0)::bigint AS commission
    FROM enrollments e
    JOIN coupons c ON c.enrollment_id = e.id
    JOIN class_partners p ON p.id = e.partner_id
    WHERE e.fee_paid_at >= ${start} AND e.fee_paid_at < ${end}
      AND e.status IN ('FEE_PAID', 'CANCELLED')
    GROUP BY p.id, p.name
    ORDER BY commission DESC, p.name`
  const classes = rows.map((row) => ({
    partnerId: row.partner_id,
    name: row.name,
    admissions: row.admissions,
    reversed: row.reversed,
    collectedPaise: Number(row.collected),
    couponFeesPaise: Number(row.coupon_fees),
    commissionPaise: Number(row.commission),
  }))
  return {
    period,
    classes,
    totals: {
      admissions: classes.reduce((sum, row) => sum + row.admissions, 0),
      reversed: classes.reduce((sum, row) => sum + row.reversed, 0),
      collectedPaise: classes.reduce((sum, row) => sum + row.collectedPaise, 0),
      commissionPaise: classes.reduce((sum, row) => sum + row.commissionPaise, 0),
    },
  }
}

/** Every fee-paid (or reversed) admission in the period, for the CSV export. */
export async function commissionLines(period: StatementPeriod) {
  const { start, end } = periodRange(period)
  return db.enrollment.findMany({
    where: { feePaidAt: { gte: start, lt: end }, status: { in: ["FEE_PAID", "CANCELLED"] } },
    orderBy: [{ partner: { name: "asc" } }, { feePaidAt: "asc" }, { id: "asc" }],
    select: {
      status: true,
      feePaidAt: true,
      closedAt: true,
      amountCollectedPaise: true,
      feeReceiptNumber: true,
      partner: { select: { name: true } },
      course: { select: { title: true } },
      student: { select: { user: { select: { name: true } } } },
      coupon: {
        select: { code: true, finalFeePaise: true, commissionBps: true, commissionPaise: true },
      },
    },
  })
}

type MonthRow = { month: string; admissions: number; reversed: number; commission: bigint }

/** Commission across all classes for the last 12 IST months, newest first. */
export async function commissionMonths(now: Date) {
  const rows = await db.$queryRaw<MonthRow[]>`
    WITH months AS (
      SELECT generate_series(
        date_trunc('month', ${now}::timestamptz AT TIME ZONE 'Asia/Kolkata') - interval '11 months',
        date_trunc('month', ${now}::timestamptz AT TIME ZONE 'Asia/Kolkata'),
        interval '1 month'
      ) AS m
    ),
    paid AS (
      SELECT date_trunc('month', e.fee_paid_at AT TIME ZONE 'Asia/Kolkata') AS m, e.status,
             c.commission_paise
      FROM enrollments e JOIN coupons c ON c.enrollment_id = e.id
      WHERE e.fee_paid_at IS NOT NULL AND e.status IN ('FEE_PAID', 'CANCELLED')
    )
    SELECT to_char(months.m, 'YYYY-MM') AS month,
           count(paid.m) FILTER (WHERE paid.status = 'FEE_PAID')::int AS admissions,
           count(paid.m) FILTER (WHERE paid.status = 'CANCELLED')::int AS reversed,
           coalesce(sum(paid.commission_paise) FILTER (WHERE paid.status = 'FEE_PAID'), 0)::bigint AS commission
    FROM months LEFT JOIN paid ON paid.m = months.m
    GROUP BY months.m
    ORDER BY months.m DESC`
  return rows.map((row) => ({
    key: row.month,
    admissions: row.admissions,
    reversed: row.reversed,
    commissionPaise: Number(row.commission),
  }))
}

type PayoutMonthRow = {
  month: string
  rewards: bigint
  reward_reversals: bigint
  requested_count: number
  requested: bigint
  paid_count: number
  paid: bigint
  rejected_count: number
  rejected: bigint
}

/** Rewards and payouts for the last 12 IST months, newest first. */
export async function payoutMonths(now: Date) {
  const rows = await db.$queryRaw<PayoutMonthRow[]>`
    WITH months AS (
      SELECT generate_series(
        date_trunc('month', ${now}::timestamptz AT TIME ZONE 'Asia/Kolkata') - interval '11 months',
        date_trunc('month', ${now}::timestamptz AT TIME ZONE 'Asia/Kolkata'),
        interval '1 month'
      ) AS m
    ),
    w AS (
      SELECT type, payout_status, amount_paise,
             date_trunc('month', created_at AT TIME ZONE 'Asia/Kolkata') AS created_m,
             date_trunc('month', processed_at AT TIME ZONE 'Asia/Kolkata') AS processed_m
      FROM wallet_transactions
    )
    SELECT to_char(months.m, 'YYYY-MM') AS month,
      (SELECT coalesce(sum(amount_paise), 0) FROM w WHERE type IN ('REFERRAL_REWARD', 'TIER_BONUS') AND created_m = months.m)::bigint AS rewards,
      (SELECT coalesce(-sum(amount_paise), 0) FROM w WHERE type IN ('REWARD_REVERSAL', 'TIER_BONUS_REVERSAL') AND created_m = months.m)::bigint AS reward_reversals,
      (SELECT count(*) FROM w WHERE type = 'PAYOUT' AND created_m = months.m)::int AS requested_count,
      (SELECT coalesce(-sum(amount_paise), 0) FROM w WHERE type = 'PAYOUT' AND created_m = months.m)::bigint AS requested,
      (SELECT count(*) FROM w WHERE type = 'PAYOUT' AND payout_status = 'PAID' AND processed_m = months.m)::int AS paid_count,
      (SELECT coalesce(-sum(amount_paise), 0) FROM w WHERE type = 'PAYOUT' AND payout_status = 'PAID' AND processed_m = months.m)::bigint AS paid,
      (SELECT count(*) FROM w WHERE type = 'PAYOUT' AND payout_status = 'REJECTED' AND processed_m = months.m)::int AS rejected_count,
      (SELECT coalesce(-sum(amount_paise), 0) FROM w WHERE type = 'PAYOUT' AND payout_status = 'REJECTED' AND processed_m = months.m)::bigint AS rejected
    FROM months
    ORDER BY months.m DESC`
  return rows.map((row) => ({
    key: row.month,
    rewardsPaise: Number(row.rewards),
    rewardReversalsPaise: Number(row.reward_reversals),
    requestedCount: row.requested_count,
    requestedPaise: Number(row.requested),
    paidCount: row.paid_count,
    paidPaise: Number(row.paid),
    rejectedCount: row.rejected_count,
    rejectedPaise: Number(row.rejected),
  }))
}

/**
 * What ClassRefer owes students now: wallet balances (some still on hold) plus payouts
 * requested but not sent yet (already taken out of the wallets).
 */
export async function walletLiability(now: Date) {
  const [row] = await db.$queryRaw<
    { balances: bigint; held: bigint; waiting: bigint; waiting_count: number; students: number }[]
  >`
    SELECT
      (SELECT coalesce(sum(wallet_balance_paise), 0) FROM student_profiles)::bigint AS balances,
      (SELECT count(*) FROM student_profiles WHERE wallet_balance_paise > 0)::int AS students,
      -- On hold or under review, per student never more than their balance.
      (SELECT coalesce(sum(least(wallet_balance_paise, cr_wallet_held_paise(id, ${now}))), 0)
        FROM student_profiles WHERE wallet_balance_paise > 0)::bigint AS held,
      (SELECT coalesce(-sum(amount_paise), 0) FROM wallet_transactions
        WHERE type = 'PAYOUT' AND payout_status = 'REQUESTED')::bigint AS waiting,
      (SELECT count(*) FROM wallet_transactions
        WHERE type = 'PAYOUT' AND payout_status = 'REQUESTED')::int AS waiting_count`
  const balances = Number(row?.balances ?? 0)
  const held = Number(row?.held ?? 0)
  const waiting = Number(row?.waiting ?? 0)
  return {
    totalPaise: balances + waiting,
    availablePaise: balances - held,
    heldPaise: held,
    waitingPaise: waiting,
    waitingCount: row?.waiting_count ?? 0,
    studentsWithBalance: row?.students ?? 0,
  }
}
