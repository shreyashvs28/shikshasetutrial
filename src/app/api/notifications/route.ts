import { connection } from "next/server"

import { NO_STORE, notificationViewer } from "@/server/notifications/viewer"
import { getLatestNotifications } from "@/server/queries/notifications"

/** The bell's panel: the latest 8 notifications and the unread count. */
export async function GET() {
  await connection()
  const viewer = await notificationViewer()
  if (!viewer) return Response.json({ error: "Not signed in" }, { status: 401, headers: NO_STORE })
  const { items, unread } = await getLatestNotifications(viewer.userId, 8)
  return Response.json({ items, unread }, { headers: NO_STORE })
}
