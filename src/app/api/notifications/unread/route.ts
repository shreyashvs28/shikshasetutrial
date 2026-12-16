import { connection } from "next/server"

import { NO_STORE, notificationViewer } from "@/server/notifications/viewer"
import { getUnreadNotificationCount } from "@/server/queries/notifications"

/** The bell's unread count, polled every minute while the tab is visible. */
export async function GET() {
  await connection()
  const viewer = await notificationViewer()
  if (!viewer) return Response.json({ error: "Not signed in" }, { status: 401, headers: NO_STORE })
  return Response.json(
    { unread: await getUnreadNotificationCount(viewer.userId) },
    { headers: NO_STORE },
  )
}
