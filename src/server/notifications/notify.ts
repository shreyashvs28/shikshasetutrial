import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import type { NotificationType } from "@/generated/prisma/enums"
import { CHANNELS, NOTIFICATION_CATEGORY } from "@/lib/notifications"

import type { NotificationDataFor } from "./data"
import { DUE_NOW, scheduleDeliveries } from "./deliver"

/**
 * The one way to tell someone something. Writes the in-app notification and, for kinds
 * that are sent beyond the app (NOTIFICATION_CATEGORY), one delivery per channel, using
 * the caller's transaction, so the message commits or rolls back with the change. The
 * deliveries are sent after the response (see ./deliver.ts).
 *
 * A repeated event (same user and dedupe key) is skipped, deliveries included.
 */

type NotifyClient = Pick<Prisma.TransactionClient, "notification" | "notificationDelivery">

type NotifyBase = {
  userId: string
  title: string
  body: string
  href?: string | null
  dedupeKey?: string | null
  /** false: in the app only, even for a kind that's emailed. */
  send?: boolean
}

export type NotifyInput = {
  [T in NotificationType]: NotifyBase & { type: T; data?: NotificationDataFor<T> }
}[NotificationType]

const isSent = (input: NotifyInput) =>
  input.send !== false && NOTIFICATION_CATEGORY[input.type] !== null

function toRow(input: NotifyInput): Prisma.NotificationCreateManyInput {
  return {
    userId: input.userId,
    type: input.type,
    title: input.title,
    body: input.body,
    href: input.href ?? null,
    dedupeKey: input.dedupeKey ?? null,
    data: input.data ? (input.data as Prisma.InputJsonObject) : undefined,
  }
}

/** Returns how many notifications were new. */
export async function notify(
  client: NotifyClient,
  input: NotifyInput | readonly NotifyInput[],
): Promise<number> {
  const all = (Array.isArray(input) ? input : [input]) as NotifyInput[]
  const inApp = all.filter((item) => !isSent(item))
  const outbound = all.filter(isSent)
  let created = 0

  if (inApp.length > 0) {
    const { count } = await client.notification.createMany({
      data: inApp.map(toRow),
      skipDuplicates: true,
    })
    created += count
  }
  if (outbound.length > 0) {
    const inserted = await client.notification.createManyAndReturn({
      data: outbound.map(toRow),
      skipDuplicates: true,
      select: { id: true },
    })
    created += inserted.length
    if (inserted.length > 0) {
      await client.notificationDelivery.createMany({
        data: inserted.flatMap((row) =>
          CHANNELS.map((channel) => ({ notificationId: row.id, channel, nextAttemptAt: DUE_NOW })),
        ),
      })
      scheduleDeliveries()
    }
  }
  return created
}
