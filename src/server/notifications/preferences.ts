import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import type { NotificationCategory, NotificationChannel } from "@/generated/prisma/enums"
import { NOTIFICATION_CATEGORIES } from "@/lib/notifications"
import { db } from "@/server/db"

/**
 * What each person wants on each channel, by category. No row means on: these are
 * messages about things the person did or is waiting for. In-app notifications can't be
 * turned off.
 */

export type ChannelPreferences = Record<NotificationCategory, boolean>

type Client = Pick<Prisma.TransactionClient, "notificationPreference">

export async function channelPreferences(
  userId: string,
  channel: NotificationChannel,
  client: Client = db,
): Promise<ChannelPreferences> {
  const rows = await client.notificationPreference.findMany({
    where: { userId, channel },
    select: { category: true, enabled: true },
  })
  const off = new Set(rows.filter((row) => !row.enabled).map((row) => row.category))
  return Object.fromEntries(
    NOTIFICATION_CATEGORIES.map((category) => [category, !off.has(category)]),
  ) as ChannelPreferences
}

export async function isCategoryOn(
  userId: string,
  channel: NotificationChannel,
  category: NotificationCategory,
): Promise<boolean> {
  const row = await db.notificationPreference.findUnique({
    where: { userId_channel_category: { userId, channel, category } },
    select: { enabled: true },
  })
  return row?.enabled ?? true
}

/**
 * Saves the given categories. Returns what actually changed, as before/after maps (empty
 * when nothing did), for the activity log.
 */
export async function savePreferences(
  client: Client,
  userId: string,
  channel: NotificationChannel,
  values: Partial<ChannelPreferences>,
) {
  const current = await channelPreferences(userId, channel, client)
  const changed = NOTIFICATION_CATEGORIES.filter(
    (category) => values[category] !== undefined && values[category] !== current[category],
  )
  for (const category of changed) {
    const enabled = values[category]!
    await client.notificationPreference.upsert({
      where: { userId_channel_category: { userId, channel, category } },
      create: { userId, channel, category, enabled },
      update: { enabled },
    })
  }
  return {
    before: Object.fromEntries(changed.map((category) => [category, current[category]])),
    after: Object.fromEntries(changed.map((category) => [category, values[category]!])),
    changed,
  }
}
