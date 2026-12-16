"use client"

import { Popover } from "@base-ui/react/popover"
import { BellIcon, CheckCheckIcon, SettingsIcon } from "lucide-react"
import { AnimatePresence, m } from "motion/react"
import type { Route } from "next"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useCallback, useEffect, useRef, useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { markAllNotificationsReadAction } from "@/server/notifications/actions"
import type { NotificationItem } from "@/server/queries/notifications"

import { NotificationList } from "./notification-list"

const POLL_MS = 60_000

type ApiItem = Omit<NotificationItem, "readAt" | "createdAt"> & {
  readAt: string | null
  createdAt: string
}

const toItem = (item: ApiItem): NotificationItem => ({
  ...item,
  readAt: item.readAt ? new Date(item.readAt) : null,
  createdAt: new Date(item.createdAt),
})

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    })
    return response.ok ? ((await response.json()) as T) : null
  } catch {
    return null
  }
}

/**
 * The header bell: the unread count, and a panel with the latest notifications. The
 * count comes with the page, then refreshes on every page change, when the tab comes
 * back into view, and every minute while it's visible. The panel loads when opened.
 */
export function NotificationBell({
  initialUnread,
  allHref,
  settingsHref,
}: {
  initialUnread: number
  allHref: Route
  /** Students: where they choose which emails they get. */
  settingsHref?: Route
}) {
  const [unread, setUnread] = useState(initialUnread)
  const [items, setItems] = useState<NotificationItem[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [marking, startMarking] = useTransition()
  const pathname = usePathname()

  const refreshCount = useCallback(async () => {
    const json = await getJson<{ unread: number }>("/api/notifications/unread")
    if (json) setUnread(json.unread)
  }, [])

  const loadItems = useCallback(async () => {
    const json = await getJson<{ unread: number; items: ApiItem[] }>("/api/notifications")
    if (!json) {
      setFailed(true)
      return
    }
    setFailed(false)
    setUnread(json.unread)
    setItems(json.items.map(toItem))
  }, [])

  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState === "visible") void refreshCount()
    }
    const timer = setInterval(whenVisible, POLL_MS)
    document.addEventListener("visibilitychange", whenVisible)
    window.addEventListener("focus", whenVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", whenVisible)
      window.removeEventListener("focus", whenVisible)
    }
  }, [refreshCount])

  // A page change (opening a notification, or anything else): close the panel and
  // re-count. The first render already has the server's count.
  const firstPath = useRef(pathname)
  useEffect(() => {
    if (pathname === firstPath.current) return
    firstPath.current = pathname
    setOpen(false)
    void refreshCount()
  }, [pathname, refreshCount])

  function markAllRead() {
    startMarking(async () => {
      try {
        await markAllNotificationsReadAction()
        setUnread(0)
        setItems((current) =>
          current
            ? current.map((item) => ({ ...item, readAt: item.readAt ?? new Date() }))
            : current,
        )
      } catch {
        toast.error("Couldn't mark them as read. Check your connection and try again.")
      }
    })
  }

  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications"

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) void loadItems()
      }}
    >
      <Popover.Trigger
        aria-label={label}
        className="relative grid size-9 shrink-0 place-items-center rounded-full border border-border bg-card text-foreground shadow-xs outline-hidden transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-popup-open:bg-accent"
      >
        <BellIcon className="size-4" aria-hidden />
        {/* The count pops in when it changes (not on first paint). */}
        <AnimatePresence initial={false}>
          {unread > 0 ? (
            <m.span
              key={unread}
              aria-hidden
              className="absolute -top-1 -right-1 inline-flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-brand px-1 text-[0.625rem] leading-none font-semibold text-brand-foreground tabular-nums ring-2 ring-background"
              initial={{ scale: 0.3, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.3, opacity: 0, transition: { duration: 0.12 } }}
              transition={{ type: "spring", duration: 0.45, bounce: 0.45 }}
            >
              {unread > 99 ? "99+" : unread}
            </m.span>
          ) : null}
        </AnimatePresence>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} align="end" collisionPadding={12} className="z-50">
          <Popover.Popup className="flex max-h-[min(34rem,75dvh)] w-[min(24rem,calc(100vw-1.5rem))] origin-(--transform-origin) flex-col rounded-xl border border-border bg-popover text-popover-foreground shadow-lg outline-hidden transition-[opacity,scale] duration-150 ease-out-quint data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border px-4 py-3">
              <Popover.Title className="text-sm font-semibold">
                Notifications
                {unread > 0 ? (
                  <span className="ml-1.5 font-normal text-muted-foreground">{unread} unread</span>
                ) : null}
              </Popover.Title>
              {unread > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  loading={marking}
                  onClick={markAllRead}
                  className="-my-1 -mr-2"
                >
                  <CheckCheckIcon aria-hidden />
                  Mark all as read
                </Button>
              ) : null}
            </div>
            <div
              className="min-h-0 flex-1 overflow-y-auto px-2 py-1"
              aria-busy={items === null && !failed}
            >
              {failed && items === null ? (
                <p role="alert" className="px-2 py-6 text-center text-sm text-muted-foreground">
                  Couldn&apos;t load your notifications. Check your connection and try again.
                </p>
              ) : items === null ? (
                <div className="grid gap-4 px-2 py-3">
                  {Array.from({ length: 3 }, (_, index) => (
                    <div key={index} className="flex gap-3">
                      <Skeleton className="size-8 rounded-lg" />
                      <div className="grid flex-1 gap-2">
                        <Skeleton className="h-3.5 w-3/4" />
                        <Skeleton className="h-3 w-full" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : items.length === 0 ? (
                <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                  No notifications yet. Updates about your account show up here.
                </p>
              ) : (
                <div className="px-2">
                  <NotificationList items={items} compact />
                </div>
              )}
            </div>
            <div
              className={cn(
                "flex items-center gap-2 border-t border-border px-4 py-2.5 text-meta",
                settingsHref ? "justify-between" : "justify-end",
              )}
            >
              {settingsHref ? (
                <Link
                  href={settingsHref}
                  onClick={() => setOpen(false)}
                  className="inline-flex items-center gap-1.5 rounded-sm text-muted-foreground outline-hidden hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <SettingsIcon className="size-3.5" aria-hidden />
                  Email settings
                </Link>
              ) : null}
              <Link
                href={allHref}
                onClick={() => setOpen(false)}
                className="rounded-sm font-medium text-brand-ink underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                See all notifications
              </Link>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
