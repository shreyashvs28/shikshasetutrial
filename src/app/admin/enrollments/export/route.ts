import { parseEnrollmentFilters } from "@/lib/admin-enrollments"
import { COUPON_STATUS_META, isLapsed } from "@/lib/coupon-status"
import { csvDisposition, csvRupees, toCsv } from "@/lib/csv"
import { formatIstSortable } from "@/lib/format"
import { formatIndianMobile } from "@/lib/phone"
import { logActivity } from "@/server/activity"
import { exportEnrollments } from "@/server/admin/enrollments"
import { requireAdmin } from "@/server/auth/session"
import { db } from "@/server/db"

/** The admin enrollments table as CSV, with the same filters as the page. */
export async function GET(request: Request) {
  const { user } = await requireAdmin()
  const filters = parseEnrollmentFilters(new URL(request.url).searchParams)
  const now = new Date()
  const rows = await exportEnrollments(filters, now)
  // Students' emails and phone numbers leave the app: recorded before the file is sent.
  const { page: _page, ...applied } = filters
  await logActivity(db, {
    action: "DATA_EXPORTED",
    actor: { role: "ADMIN", userId: user.id },
    partnerId: filters.partner ?? null,
    details: { export: "Enrollments", filters: { ...applied }, rows: rows.length },
  })

  const csv = toCsv(
    [
      "Coupon code",
      "Student",
      "Email",
      "Phone",
      "Class",
      "Course",
      "Status",
      "Issued (IST)",
      "Valid until (IST)",
      "Applied (IST)",
      "Admitted (IST)",
      "Fee paid (IST)",
      "Closed (IST)",
      "Course fee (INR)",
      "Discount %",
      "Final fee (INR)",
      "Amount collected (INR)",
      "Receipt number",
      "Commission %",
      "Commission (INR)",
    ],
    rows.map((row) => [
      row.coupon?.code ?? "",
      row.student.user.name,
      row.student.user.email,
      row.student.phone ? formatIndianMobile(row.student.phone) : "",
      row.partner.name,
      row.course.title,
      COUPON_STATUS_META[isLapsed(row, now.getTime()) ? "EXPIRED" : row.status].label,
      formatIstSortable(row.coupon?.issuedAt ?? row.createdAt),
      formatIstSortable(row.coupon?.expiresAt),
      formatIstSortable(row.appliedAt),
      formatIstSortable(row.admittedAt),
      formatIstSortable(row.feePaidAt),
      formatIstSortable(row.closedAt),
      csvRupees(row.coupon?.baseFeePaise),
      row.coupon ? (row.coupon.discountBps / 100).toFixed(2) : "",
      csvRupees(row.coupon?.finalFeePaise),
      csvRupees(row.amountCollectedPaise),
      row.feeReceiptNumber ?? "",
      row.coupon ? (row.coupon.commissionBps / 100).toFixed(2) : "",
      // Owed only for admissions that are fee paid now (a cancelled one owes nothing).
      row.status === "FEE_PAID" ? csvRupees(row.coupon?.commissionPaise) : "",
    ]),
  )
  return new Response(csv, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": csvDisposition(
        `classrefer-enrollments-${formatIstSortable(now).slice(0, 10)}.csv`,
      ),
    },
  })
}
