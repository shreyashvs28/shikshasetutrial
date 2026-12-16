import type { Metadata } from "next"
import { Suspense } from "react"

import {
  NotificationsView,
  NotificationsViewSkeleton,
} from "@/components/notifications/notifications-view"
import { parsePage } from "@/components/ui/pager"
import { EMAIL_SETTINGS_PATH } from "@/lib/notifications"
import { firstParam } from "@/lib/search-params"
import { requireStudent } from "@/server/auth/session"

export const metadata: Metadata = { title: "Notifications" }

export default function NotificationsPage(props: PageProps<"/student/notifications">) {
  return (
    <div className="page-narrow stack-6">
      <Suspense fallback={<NotificationsViewSkeleton />}>
        <StudentNotifications {...props} />
      </Suspense>
    </div>
  )
}

async function StudentNotifications({ searchParams }: PageProps<"/student/notifications">) {
  const { user } = await requireStudent()
  return (
    <NotificationsView
      userId={user.id}
      page={parsePage(firstParam((await searchParams).page))}
      basePath="/student/notifications"
      homeHref="/student"
      settingsHref={EMAIL_SETTINGS_PATH}
      emptyDescription="We’ll let you know here when a class updates your coupon, a friend joins with your code, or we reply to a report."
    />
  )
}
