import { parseLeadFilters } from "@/lib/class-leads"
import { COUPON_STATUS_META } from "@/lib/coupon-status"
import { csvDisposition, csvRupees, toCsv } from "@/lib/csv"
import { formatIstSortable } from "@/lib/format"
import { formatIndianMobile } from "@/lib/phone"
import { logActivity } from "@/server/activity"
import { exportLeads, shownStatus } from "@/server/class/leads"
import { getClassScope } from "@/server/class/scope"
import { db } from "@/server/db"

const NO_STORE = { "Cache-Control": "no-store" }

/**
 * The lead inbox as CSV, with the same tab, course and search filters as the page.
 * Owners only. Rows come from the signed-in member's own class.
 */
export async function GET(request: Request) {
  const scope = await getClassScope()
  if (!scope.isOwner) {
    return new Response("Only the class owner can export leads.", {
      status: 403,
      headers: NO_STORE,
    })
  }
  const filters = parseLeadFilters(new URL(request.url).searchParams)
  const now = new Date()
  const leads = await exportLeads(scope, filters, now)
  // Students' names and phone numbers leave the app: recorded before the file is sent.
  await logActivity(db, {
    action: "DATA_EXPORTED",
    actor: { role: "CLASS", userId: scope.userId },
    partnerId: scope.partnerId,
    details: { export: "Leads", filters: { ...filters }, rows: leads.length },
  })

  const csv = toCsv(
    [
      "Coupon code",
      "Student",
      "Phone",
      "Course",
      "Status",
      "Issued (IST)",
      "Valid until (IST)",
      "Applied (IST)",
      "Admitted (IST)",
      "Fee paid (IST)",
      "Course fee (INR)",
      "Discount %",
      "Discount (INR)",
      "Final fee (INR)",
      "Amount collected (INR)",
      "Receipt number",
    ],
    leads.map((lead) => [
      lead.coupon?.code ?? "",
      lead.student.user.name,
      lead.student.phone ? formatIndianMobile(lead.student.phone) : "",
      lead.course.title,
      COUPON_STATUS_META[shownStatus(lead, now.getTime())].label,
      formatIstSortable(lead.coupon?.issuedAt ?? lead.createdAt),
      formatIstSortable(lead.coupon?.expiresAt),
      formatIstSortable(lead.appliedAt),
      formatIstSortable(lead.admittedAt),
      formatIstSortable(lead.feePaidAt),
      csvRupees(lead.coupon?.baseFeePaise),
      lead.coupon ? (lead.coupon.discountBps / 100).toFixed(2) : "",
      csvRupees(lead.coupon?.discountPaise),
      csvRupees(lead.coupon?.finalFeePaise),
      csvRupees(lead.amountCollectedPaise),
      lead.feeReceiptNumber ?? "",
    ]),
  )
  const date = formatIstSortable(now).slice(0, 10)
  return new Response(csv, {
    headers: {
      ...NO_STORE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": csvDisposition(
        `${scope.partnerSlug}-leads-${filters.tab}-${date}.csv`,
      ),
    },
  })
}
