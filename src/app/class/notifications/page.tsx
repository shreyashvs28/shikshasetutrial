import type { Metadata } from "next"
import { Suspense } from "react"

import {
  NotificationsView,
  NotificationsViewSkeleton,
} from "@/components/notifications/notifications-view"
import { parsePage } from "@/components/ui/pager"
import { firstParam } from "@/lib/search-params"
import { getClassScope } from "@/server/class/scope"

export const metadata: Metadata = { title: "Notifications" }

export default function ClassNotificationsPage(props: PageProps<"/class/notifications">) {
  return (
    <div className="page-narrow stack-6">
      <Suspense fallback={<NotificationsViewSkeleton />}>
        <ClassNotifications {...props} />
      </Suspense>
    </div>
  )
}

async function ClassNotifications({ searchParams }: PageProps<"/class/notifications">) {
  const scope = await getClassScope()
  return (
    <NotificationsView
      userId={scope.userId}
      page={parsePage(firstParam((await searchParams).page))}
      basePath="/class/notifications"
      homeHref="/class"
      emptyDescription="We’ll let you know here when an admission is waiting for you."
    />
  )
}
