import "server-only"

import { cache } from "react"

import { db } from "@/server/db"

export const NOTIFICATIONS_PAGE_SIZE = 20

/** Unread count for the nav badge. Memoized per request (the nav renders twice). */
export const getUnreadNotificationCount = cache(async (userId: string) =>
  db.notification.count({ where: { userId, readAt: null } }),
)

const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  title: true,
  body: true,
  href: true,
  readAt: true,
  createdAt: true,
} as const

export async function getLatestNotifications(userId: string, take = 5) {
  const [items, unread] = await Promise.all([
    db.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      select: NOTIFICATION_SELECT,
    }),
    getUnreadNotificationCount(userId),
  ])
  return { items, unread }
}

export async function listNotifications(userId: string, page: number) {
  const [items, total, unread] = await Promise.all([
    db.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * NOTIFICATIONS_PAGE_SIZE,
      take: NOTIFICATIONS_PAGE_SIZE,
      select: NOTIFICATION_SELECT,
    }),
    db.notification.count({ where: { userId } }),
    getUnreadNotificationCount(userId),
  ])
  return { items, total, unread, pages: Math.max(1, Math.ceil(total / NOTIFICATIONS_PAGE_SIZE)) }
}

export type NotificationItem = Awaited<ReturnType<typeof listNotifications>>["items"][number]
