"use server"

import type { Route } from "next"
import { refresh } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import { NOTIFICATIONS_PATH } from "@/lib/notifications"
import { requireUser } from "@/server/auth/session"
import { db } from "@/server/db"

/**
 * A same-site path, or null. The column's CHECK already requires a leading "/"; this
 * also parses it, so nothing that resolves to another origin (`//x`, `/\x`, tabs) passes.
 */
function internalPath(href: string | null): string | null {
  if (!href || !href.startsWith("/") || href.startsWith("//") || href.includes("\\")) return null
  try {
    const url = new URL(href, "http://localhost")
    return url.origin === "http://localhost" ? `${url.pathname}${url.search}${url.hash}` : null
  } catch {
    return null
  }
}

/**
 * Opening a notification: marks it read, then goes to what it's about. A form
 * submission rather than a link, so prefetching can never mark anything read.
 */
export async function openNotificationAction(formData: FormData): Promise<void> {
  const { user } = await requireUser()
  const fallback = NOTIFICATIONS_PATH[user.role]
  const id = z.uuid().safeParse(formData.get("id"))
  if (!id.success) redirect(fallback as Route)

  const notification = await db.notification.findFirst({
    where: { id: id.data, userId: user.id },
    select: { href: true, readAt: true },
  })
  if (!notification) redirect(fallback as Route)
  if (!notification.readAt) {
    await db.notification.updateMany({
      where: { id: id.data, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    })
  }
  redirect((internalPath(notification.href) ?? fallback) as Route)
}

/** "Mark all as read" for the signed-in user, then re-renders the page. */
export async function markAllNotificationsReadAction(): Promise<void> {
  const { user } = await requireUser()
  await db.notification.updateMany({
    where: { userId: user.id, readAt: null },
    data: { readAt: new Date() },
  })
  refresh()
}
