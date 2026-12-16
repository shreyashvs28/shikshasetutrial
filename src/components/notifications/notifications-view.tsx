import { BellIcon, CheckCheckIcon, SettingsIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Pager } from "@/components/ui/pager"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { markAllNotificationsReadAction } from "@/server/notifications/actions"
import { listNotifications } from "@/server/queries/notifications"

import { NotificationList } from "./notification-list"

/**
 * Every notification for one person, newest first (20 per page), with "Mark all as
 * read". The page around it checks who's signed in; this only lists their own.
 */
export async function NotificationsView({
  userId,
  page,
  basePath,
  homeHref,
  settingsHref,
  emptyDescription,
}: {
  userId: string
  page: number
  basePath: string
  homeHref: Route
  settingsHref?: Route
  emptyDescription: string
}) {
  const { items, total, unread, pages } = await listNotifications(userId, page)
  const pageHref = (target: number) =>
    (target > 1 ? `${basePath}?page=${target}` : basePath) as Route

  return (
    <>
      <PageHeader
        title="Notifications"
        description={
          unread > 0
            ? `${unread} unread. Open one to see what it’s about.`
            : "You’re all caught up."
        }
        actions={
          <>
            {settingsHref ? (
              <Button variant="outline" nativeButton={false} render={<Link href={settingsHref} />}>
                <SettingsIcon aria-hidden />
                Email settings
              </Button>
            ) : null}
            {unread > 0 ? (
              <form action={markAllNotificationsReadAction}>
                <Button type="submit" variant="outline">
                  <CheckCheckIcon aria-hidden />
                  Mark all as read
                </Button>
              </form>
            ) : null}
          </>
        }
      />
      {total === 0 ? (
        <EmptyState
          icon={BellIcon}
          variant="dashed"
          title="No notifications yet"
          description={emptyDescription}
          action={
            <Button variant="outline" nativeButton={false} render={<Link href={homeHref} />}>
              Back to overview
            </Button>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={BellIcon}
          variant="muted"
          size="sm"
          title="No notifications on this page"
          action={
            <Button variant="outline" nativeButton={false} render={<Link href={pageHref(1)} />}>
              Go to the newest
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6">
          <Card>
            <CardContent>
              <NotificationList items={items} />
            </CardContent>
          </Card>
          <Pager page={page} pages={pages} href={pageHref} />
        </div>
      )}
    </>
  )
}

export function NotificationsViewSkeleton() {
  return (
    <LoadingRegion label="Loading notifications" className="grid gap-8">
      <div className="grid gap-3">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <Card>
        <CardContent className="grid gap-5">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="flex gap-3">
              <Skeleton className="size-8 rounded-lg" />
              <div className="grid flex-1 gap-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </LoadingRegion>
  )
}
