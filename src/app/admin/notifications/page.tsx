import type { Metadata } from "next"
import { Suspense } from "react"

import {
  NotificationsView,
  NotificationsViewSkeleton,
} from "@/components/notifications/notifications-view"
import { parsePage } from "@/components/ui/pager"
import { firstParam } from "@/lib/search-params"
import { requireAdmin } from "@/server/auth/session"

export const metadata: Metadata = { title: "Notifications" }

export default function AdminNotificationsPage(props: PageProps<"/admin/notifications">) {
  return (
    <div className="page-narrow stack-6">
      <Suspense fallback={<NotificationsViewSkeleton />}>
        <AdminNotifications {...props} />
      </Suspense>
    </div>
  )
}

async function AdminNotifications({ searchParams }: PageProps<"/admin/notifications">) {
  const { user } = await requireAdmin()
  return (
    <NotificationsView
      userId={user.id}
      page={parsePage(firstParam((await searchParams).page))}
      basePath="/admin/notifications"
      homeHref="/admin"
      emptyDescription="We’ll let you know here when a student asks for a payout or reports a problem."
    />
  )
}
