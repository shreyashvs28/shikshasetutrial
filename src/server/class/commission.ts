import "server-only"

import { istMonthOf, istMonthRange } from "@/lib/format"
import { db } from "@/server/db"

import type { ClassScope } from "./scope"

/**
 * The commission statement: ClassRefer's commission on each fee-paid admission, by the
 * IST month the fee was paid. The commission % and amount were fixed on the coupon at
 * issue (a share of the coupon's final fee). An admission an admin later cancelled
 * (refund or fraud) is listed as reversed and owes nothing.
 */

export type StatementPeriod =
  | { kind: "month"; year: number; month: number; key: string }
  | { kind: "year"; year: number; key: string }

/** `?month=YYYY-MM` or `?year=YYYY`; defaults to the current IST month. */
export function parseStatementPeriod(
  params: { month?: string | null; year?: string | null },
  now: Date,
): StatementPeriod {
  const current = istMonthOf(now)
  const year = Number(params.year)
  if (params.year && /^\d{4}$/.test(params.year) && year >= 2020 && year <= current.year) {
    return { kind: "year", year, key: params.year }
  }
  const match = /^(\d{4})-(\d{2})$/.exec(params.month ?? "")
  if (match) {
    const y = Number(match[1])
    const m = Number(match[2])
    const notFuture = y < current.year || (y === current.year && m <= current.month)
    if (m >= 1 && m <= 12 && y >= 2020 && notFuture) {
      return { kind: "month", year: y, month: m, key: `${match[1]}-${match[2]}` }
    }
  }
  const key = `${current.year}-${String(current.month).padStart(2, "0")}`
  return { kind: "month", year: current.year, month: current.month, key }
}

function periodRange(period: StatementPeriod) {
  if (period.kind === "month") return istMonthRange(period.year, period.month)
  return {
    start: istMonthRange(period.year, 1).start,
    end: istMonthRange(period.year + 1, 1).start,
  }
}

/** Every fee-paid admission in the period, oldest first. */
export async function getCommissionStatement(scope: ClassScope, period: StatementPeriod) {
  const { start, end } = periodRange(period)
  const rows = await db.enrollment.findMany({
    where: {
      partnerId: scope.partnerId,
      feePaidAt: { gte: start, lt: end },
      // FEE_PAID -> CANCELLED (admin) is the only way a paid admission ends up cancelled.
      status: { in: ["FEE_PAID", "CANCELLED"] },
    },
    orderBy: [{ feePaidAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      status: true,
      feePaidAt: true,
      closedAt: true,
      amountCollectedPaise: true,
      feeReceiptNumber: true,
      student: { select: { user: { select: { name: true } } } },
      course: { select: { title: true } },
      coupon: {
        select: { code: true, finalFeePaise: true, commissionBps: true, commissionPaise: true },
      },
    },
  })
  const lines = rows.map((row) => {
    const reversed = row.status === "CANCELLED"
    return {
      enrollmentId: row.id,
      feePaidAt: row.feePaidAt!,
      reversedAt: reversed ? row.closedAt : null,
      studentName: row.student.user.name,
      courseTitle: row.course.title,
      code: row.coupon?.code ?? "",
      receiptNumber: row.feeReceiptNumber ?? "",
      collectedPaise: row.amountCollectedPaise ?? 0,
      couponFeePaise: row.coupon?.finalFeePaise ?? 0,
      commissionBps: row.coupon?.commissionBps ?? 0,
      /** What the class owes for this admission (zero once reversed). */
      commissionPaise: reversed ? 0 : (row.coupon?.commissionPaise ?? 0),
      reversed,
    }
  })
  const counted = lines.filter((line) => !line.reversed)
  return {
    period,
    lines,
    totals: {
      admissions: counted.length,
      reversed: lines.length - counted.length,
      collectedPaise: counted.reduce((sum, line) => sum + line.collectedPaise, 0),
      commissionPaise: counted.reduce((sum, line) => sum + line.commissionPaise, 0),
    },
  }
}

export type CommissionStatement = Awaited<ReturnType<typeof getCommissionStatement>>

type MonthRow = {
  month: string
  admissions: number
  reversed: number
  collected: bigint
  commission: bigint
}

/** The last 12 IST months, newest first, with each month's totals (zeros included). */
export async function getCommissionMonths(scope: ClassScope, now: Date) {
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
             e.amount_collected_paise, c.commission_paise
      FROM enrollments e JOIN coupons c ON c.enrollment_id = e.id
      WHERE e.partner_id = ${scope.partnerId} AND e.fee_paid_at IS NOT NULL
        AND e.status IN ('FEE_PAID', 'CANCELLED')
    )
    SELECT
      to_char(months.m, 'YYYY-MM') AS month,
      count(paid.m) FILTER (WHERE paid.status = 'FEE_PAID')::int AS admissions,
      count(paid.m) FILTER (WHERE paid.status = 'CANCELLED')::int AS reversed,
      coalesce(sum(paid.amount_collected_paise) FILTER (WHERE paid.status = 'FEE_PAID'), 0)::bigint AS collected,
      coalesce(sum(paid.commission_paise) FILTER (WHERE paid.status = 'FEE_PAID'), 0)::bigint AS commission
    FROM months LEFT JOIN paid ON paid.m = months.m
    GROUP BY months.m
    ORDER BY months.m DESC`
  return rows.map((row) => ({
    key: row.month,
    admissions: row.admissions,
    reversed: row.reversed,
    collectedPaise: Number(row.collected),
    commissionPaise: Number(row.commission),
  }))
}
