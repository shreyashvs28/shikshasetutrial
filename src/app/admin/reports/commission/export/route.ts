import { csvDisposition, csvRupees, toCsv } from "@/lib/csv"
import { formatIstSortable } from "@/lib/format"
import { logActivity } from "@/server/activity"
import { commissionLines } from "@/server/admin/reports"
import { requireAdmin } from "@/server/auth/session"
import { parseStatementPeriod } from "@/server/class/commission"
import { db } from "@/server/db"

/** Every class's fee-paid admissions for a month (?month=YYYY-MM) or year (?year=YYYY). */
export async function GET(request: Request) {
  const { user } = await requireAdmin()
  const params = new URL(request.url).searchParams
  const period = parseStatementPeriod(
    { month: params.get("month"), year: params.get("year") },
    new Date(),
  )
  const lines = await commissionLines(period)
  await logActivity(db, {
    action: "DATA_EXPORTED",
    actor: { role: "ADMIN", userId: user.id },
    details: { export: "Commission by class", period: period.key, rows: lines.length },
  })

  const csv = toCsv(
    [
      "Class",
      "Fee paid (IST)",
      "Student",
      "Course",
      "Coupon code",
      "Receipt number",
      "Fee collected (INR)",
      "Coupon fee (INR)",
      "Commission %",
      "Commission (INR)",
      "Status",
    ],
    lines.map((line) => {
      const reversed = line.status === "CANCELLED"
      return [
        line.partner.name,
        formatIstSortable(line.feePaidAt),
        line.student.user.name,
        line.course.title,
        line.coupon?.code ?? "",
        line.feeReceiptNumber ?? "",
        csvRupees(line.amountCollectedPaise),
        csvRupees(line.coupon?.finalFeePaise),
        line.coupon ? (line.coupon.commissionBps / 100).toFixed(2) : "",
        reversed ? "0.00" : csvRupees(line.coupon?.commissionPaise),
        reversed ? `Reversed ${formatIstSortable(line.closedAt).slice(0, 10)}` : "Counted",
      ]
    }),
  )
  return new Response(csv, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": csvDisposition(`classrefer-commission-${period.key}.csv`),
    },
  })
}
