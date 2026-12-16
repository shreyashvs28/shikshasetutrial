import "server-only"

import { db } from "@/server/db"

import type { ClassScope } from "./scope"

/**
 * Owner analytics for one class. Months are IST calendar months.
 *
 * - Leads: coupons issued.
 * - Admissions: coupons that reached Admitted (fee paid ones included), counted in the
 *   month they were admitted.
 * - Conversion: of the coupons issued in a period, the share that has reached Admitted
 *   so far (a cohort rate, so recent coupons can still convert).
 * - Fee collected and commission count fee-paid admissions that weren't later reversed.
 */

export const ANALYTICS_PERIODS = [
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "12m", label: "Last 12 months" },
] as const

export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number]["id"]

export function parsePeriod(value: string | null | undefined): AnalyticsPeriod {
  return ANALYTICS_PERIODS.some((p) => p.id === value) ? (value as AnalyticsPeriod) : "90d"
}

const DAY_MS = 24 * 60 * 60 * 1000
const IST = "Asia/Kolkata"

/** Start of the period: N days back, or the first of the IST month 11 months back. */
function periodStart(period: AnalyticsPeriod, now: Date): Date {
  if (period === "30d") return new Date(now.getTime() - 30 * DAY_MS)
  if (period === "90d") return new Date(now.getTime() - 90 * DAY_MS)
  const ist = new Date(now.getTime() + 330 * 60 * 1000)
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 11, 1) - 330 * 60 * 1000)
}

type SummaryRow = {
  leads: number
  applied: number
  admitted: number
  paid: number
  rejected: number
  expired: number
  cancelled: number
  open: number
  admissions: number
  fee_paid: number
  /** Money sums come back as bigint (they can pass the 32-bit range). */
  collected: bigint
  commission: bigint
}

type TrendRow = {
  month: string
  leads: number
  admissions: number
  fee_paid: number
  cohort_admitted: number
}

type CourseRow = {
  course_id: string
  title: string
  leads: number
  admitted: number
  collected: bigint
}

export async function getClassAnalytics(scope: ClassScope, period: AnalyticsPeriod, now: Date) {
  const start = periodStart(period, now)
  const partnerId = scope.partnerId

  const [summaryRows, trend, courses] = await Promise.all([
    db.$queryRaw<SummaryRow[]>`
      SELECT
        count(*) FILTER (WHERE e.created_at >= ${start})::int AS leads,
        count(*) FILTER (WHERE e.created_at >= ${start} AND e.applied_at IS NOT NULL)::int AS applied,
        count(*) FILTER (WHERE e.created_at >= ${start} AND e.admitted_at IS NOT NULL)::int AS admitted,
        count(*) FILTER (WHERE e.created_at >= ${start} AND e.fee_paid_at IS NOT NULL)::int AS paid,
        count(*) FILTER (WHERE e.created_at >= ${start} AND e.status = 'REJECTED')::int AS rejected,
        count(*) FILTER (WHERE e.created_at >= ${start} AND (e.status = 'EXPIRED'
          OR (e.status = 'COUPON_ISSUED' AND c.expires_at <= ${now})))::int AS expired,
        count(*) FILTER (WHERE e.created_at >= ${start} AND e.status = 'CANCELLED')::int AS cancelled,
        count(*) FILTER (WHERE e.created_at >= ${start} AND (e.status IN ('APPLIED', 'ADMITTED')
          OR (e.status = 'COUPON_ISSUED' AND c.expires_at > ${now})))::int AS open,
        count(*) FILTER (WHERE e.admitted_at >= ${start})::int AS admissions,
        count(*) FILTER (WHERE e.fee_paid_at >= ${start} AND e.status = 'FEE_PAID')::int AS fee_paid,
        coalesce(sum(e.amount_collected_paise)
          FILTER (WHERE e.fee_paid_at >= ${start} AND e.status = 'FEE_PAID'), 0)::bigint AS collected,
        coalesce(sum(c.commission_paise)
          FILTER (WHERE e.fee_paid_at >= ${start} AND e.status = 'FEE_PAID'), 0)::bigint AS commission
      FROM enrollments e
      JOIN coupons c ON c.enrollment_id = e.id
      WHERE e.partner_id = ${partnerId}`,
    db.$queryRaw<TrendRow[]>`
      WITH months AS (
        SELECT generate_series(
          date_trunc('month', ${now}::timestamptz AT TIME ZONE ${IST}) - interval '11 months',
          date_trunc('month', ${now}::timestamptz AT TIME ZONE ${IST}),
          interval '1 month'
        ) AS m
      ),
      e AS (
        SELECT
          date_trunc('month', created_at AT TIME ZONE ${IST}) AS created_m,
          date_trunc('month', admitted_at AT TIME ZONE ${IST}) AS admitted_m,
          CASE WHEN status = 'FEE_PAID' THEN date_trunc('month', fee_paid_at AT TIME ZONE ${IST}) END AS paid_m,
          admitted_at IS NOT NULL AS was_admitted
        FROM enrollments
        WHERE partner_id = ${partnerId}
      )
      SELECT
        to_char(months.m, 'YYYY-MM') AS month,
        (SELECT count(*) FROM e WHERE e.created_m = months.m)::int AS leads,
        (SELECT count(*) FROM e WHERE e.admitted_m = months.m)::int AS admissions,
        (SELECT count(*) FROM e WHERE e.paid_m = months.m)::int AS fee_paid,
        (SELECT count(*) FROM e WHERE e.created_m = months.m AND e.was_admitted)::int AS cohort_admitted
      FROM months
      ORDER BY months.m`,
    db.$queryRaw<CourseRow[]>`
      SELECT
        co.id AS course_id,
        co.title,
        count(e.id) FILTER (WHERE e.created_at >= ${start})::int AS leads,
        count(e.id) FILTER (WHERE e.created_at >= ${start} AND e.admitted_at IS NOT NULL)::int AS admitted,
        coalesce(sum(e.amount_collected_paise)
          FILTER (WHERE e.fee_paid_at >= ${start} AND e.status = 'FEE_PAID'), 0)::bigint AS collected
      FROM courses co
      LEFT JOIN enrollments e ON e.course_id = co.id AND e.partner_id = co.partner_id
      WHERE co.partner_id = ${partnerId}
      GROUP BY co.id, co.title
      ORDER BY leads DESC, co.title`,
  ])

  const row = summaryRows[0]!
  const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null)
  const summary = {
    ...row,
    collected: Number(row.collected),
    commission: Number(row.commission),
    conversion: rate(row.admitted, row.leads),
  }
  return {
    period,
    start,
    summary,
    trend: trend.map((row) => ({
      month: row.month,
      leads: row.leads,
      admissions: row.admissions,
      feePaid: row.fee_paid,
      conversion: rate(row.cohort_admitted, row.leads),
    })),
    courses: courses.map((row) => ({
      courseId: row.course_id,
      title: row.title,
      leads: row.leads,
      admitted: row.admitted,
      conversion: rate(row.admitted, row.leads),
      collectedPaise: Number(row.collected),
    })),
  }
}

export type ClassAnalytics = Awaited<ReturnType<typeof getClassAnalytics>>
