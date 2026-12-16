import { logActivity } from "@/server/activity"
import { findClassReceipt } from "@/server/class/receipts"
import { getClassScope } from "@/server/class/scope"
import { db } from "@/server/db"
import { reportError } from "@/server/monitoring"
import { isReceiptStorageConfigured, signedReceiptUrl } from "@/server/storage/receipts"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NO_STORE = { "Cache-Control": "no-store" }

/**
 * Opens a receipt file: checks that it belongs to the signed-in member's class, then
 * sends the browser to a one-minute signed Storage link. The link itself is never
 * shown on a page.
 */
export async function GET(
  _request: Request,
  context: RouteContext<"/class/admissions/[id]/receipts/[receiptId]">,
) {
  const scope = await getClassScope()
  const { id, receiptId } = await context.params
  if (!UUID.test(id) || !UUID.test(receiptId)) {
    return new Response("Not found", { status: 404, headers: NO_STORE })
  }
  const receipt = await findClassReceipt(scope, id, receiptId)
  if (!receipt) return new Response("Not found", { status: 404, headers: NO_STORE })
  if (!isReceiptStorageConfigured()) {
    return new Response("Receipt storage isn't configured", { status: 503, headers: NO_STORE })
  }
  await logActivity(db, {
    action: "RECEIPT_OPENED",
    actor: { role: "CLASS", userId: scope.userId },
    target: { type: "RECEIPT", id: receiptId },
    partnerId: scope.partnerId,
    details: { enrollmentId: id, fileName: receipt.fileName },
  })
  try {
    const url = await signedReceiptUrl(receipt.storagePath, receipt.fileName)
    return new Response(null, {
      status: 302,
      headers: { ...NO_STORE, Location: url, "Referrer-Policy": "no-referrer" },
    })
  } catch (error) {
    void reportError(error, { source: "receipts", action: "sign" })
    return new Response("The receipt can't be opened right now. Try again.", {
      status: 502,
      headers: NO_STORE,
    })
  }
}
