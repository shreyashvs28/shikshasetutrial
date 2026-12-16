import { csvDisposition, csvRupees, toCsv } from "@/lib/csv"
import { formatIstSortable } from "@/lib/format"
import { logActivity } from "@/server/activity"
import { getCommissionStatement, parseStatementPeriod } from "@/server/class/commission"
import { getClassScope } from "@/server/class/scope"
import { db } from "@/server/db"

const NO_STORE = { "Cache-Control": "no-store" }

/** The commission statement for a month (?month=YYYY-MM) or year (?year=YYYY) as CSV. Owners only. */
export async function GET(request: Request) {
  const scope = await getClassScope()
  if (!scope.isOwner) {
    return new Response("Only the class owner can export the commission statement.", {
      status: 403,
      headers: NO_STORE,
    })
  }
  const params = new URL(request.url).searchParams
  const period = parseStatementPeriod(
    { month: params.get("month") ?? undefined, year: params.get("year") ?? undefined },
    new Date(),
  )
  const statement = await getCommissionStatement(scope, period)
  await logActivity(db, {
    action: "DATA_EXPORTED",
    actor: { role: "CLASS", userId: scope.userId },
    partnerId: scope.partnerId,
    details: { export: "Commission statement", period: period.key, rows: statement.lines.length },
  })

  const csv = toCsv(
    [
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
    statement.lines.map((line) => [
      formatIstSortable(line.feePaidAt),
      line.studentName,
      line.courseTitle,
      line.code,
      line.receiptNumber,
      csvRupees(line.collectedPaise),
      csvRupees(line.couponFeePaise),
      (line.commissionBps / 100).toFixed(2),
      csvRupees(line.commissionPaise),
      line.reversed ? `Reversed ${formatIstSortable(line.reversedAt).slice(0, 10)}` : "Counted",
    ]),
  )
  return new Response(csv, {
    headers: {
      ...NO_STORE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": csvDisposition(`${scope.partnerSlug}-commission-${period.key}.csv`),
    },
  })
}
