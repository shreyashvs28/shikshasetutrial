import { connection } from "next/server"

import { csvDisposition, csvRupees, toCsv } from "@/lib/csv"
import { formatIstSortable } from "@/lib/format"
import { logActivity } from "@/server/activity"
import { requireAdmin } from "@/server/auth/session"
import { db } from "@/server/db"

const STATUS = { REQUESTED: "Waiting", PAID: "Paid", REJECTED: "Rejected" } as const

/** Every UPI payout request, newest first, as CSV. */
export async function GET() {
  // Never prerendered: it depends on who is asking and on live data.
  await connection()
  const { user } = await requireAdmin()
  const payouts = await db.walletTransaction.findMany({
    where: { type: "PAYOUT" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50_000,
    select: {
      amountPaise: true,
      payoutStatus: true,
      payoutUpiId: true,
      payoutReference: true,
      note: true,
      createdAt: true,
      processedAt: true,
      processedBy: { select: { name: true } },
      student: { select: { user: { select: { name: true, email: true } } } },
    },
  })
  await logActivity(db, {
    action: "DATA_EXPORTED",
    actor: { role: "ADMIN", userId: user.id },
    details: { export: "Payouts", rows: payouts.length },
  })

  const csv = toCsv(
    [
      "Requested (IST)",
      "Student",
      "Email",
      "Amount (INR)",
      "UPI ID",
      "Status",
      "Reviewed (IST)",
      "Reviewed by",
      "Bank reference",
      "Rejection reason",
    ],
    payouts.map((payout) => [
      formatIstSortable(payout.createdAt),
      payout.student.user.name,
      payout.student.user.email,
      csvRupees(-payout.amountPaise),
      payout.payoutUpiId ?? "",
      payout.payoutStatus ? STATUS[payout.payoutStatus] : "",
      formatIstSortable(payout.processedAt),
      payout.processedBy?.name ?? "",
      payout.payoutReference ?? "",
      payout.payoutStatus === "REJECTED" ? (payout.note ?? "") : "",
    ]),
  )
  return new Response(csv, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": csvDisposition(
        `classrefer-payouts-${formatIstSortable(new Date()).slice(0, 10)}.csv`,
      ),
    },
  })
}
