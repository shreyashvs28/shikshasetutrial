import { logActivity } from "@/server/activity"
import { requireAdmin } from "@/server/auth/session"
import { db } from "@/server/db"
import { reportError } from "@/server/monitoring"
import { isReceiptStorageConfigured, signedReceiptUrl } from "@/server/storage/receipts"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NO_STORE = { "Cache-Control": "no-store" }

/** Opens any class's receipt file for an admin, through a one-minute signed link. */
export async function GET(
  _request: Request,
  context: RouteContext<"/admin/enrollments/[id]/receipts/[receiptId]">,
) {
  const { user } = await requireAdmin()
  const { id, receiptId } = await context.params
  if (!UUID.test(id) || !UUID.test(receiptId)) {
    return new Response("Not found", { status: 404, headers: NO_STORE })
  }
  const receipt = await db.receiptFile.findFirst({
    where: { id: receiptId, enrollmentId: id },
    select: { storagePath: true, fileName: true, partnerId: true },
  })
  if (!receipt) return new Response("Not found", { status: 404, headers: NO_STORE })
  if (!isReceiptStorageConfigured()) {
    return new Response("Receipt storage isn't configured", { status: 503, headers: NO_STORE })
  }
  await logActivity(db, {
    action: "RECEIPT_OPENED",
    actor: { role: "ADMIN", userId: user.id },
    target: { type: "RECEIPT", id: receiptId },
    partnerId: receipt.partnerId,
    details: { enrollmentId: id, fileName: receipt.fileName },
  })
  try {
    const url = await signedReceiptUrl(receipt.storagePath, receipt.fileName)
    return new Response(null, {
      status: 302,
      headers: { ...NO_STORE, Location: url, "Referrer-Policy": "no-referrer" },
    })
  } catch (error) {
    void reportError(error, { source: "receipts", action: "admin-sign" })
    return new Response("The receipt can't be opened right now. Try again.", {
      status: 502,
      headers: NO_STORE,
    })
  }
}
