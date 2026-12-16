import "server-only"

import type { NotificationCategory } from "@/generated/prisma/enums"
import { NOTIFICATION_CATEGORIES } from "@/lib/notifications"
import { logActivity } from "@/server/activity"
import { db } from "@/server/db"

import { savePreferences } from "./preferences"
import type { UnsubscribeScope } from "./unsubscribe"

/**
 * Turns emails off from an unsubscribe link (the page's button, or a mail app's one-click
 * unsubscribe): the link's category, or every category with `all`. Recorded in the
 * activity log as the account's owner, since only they have the link. False when the
 * account no longer exists.
 */
export async function applyUnsubscribe(
  scope: UnsubscribeScope,
  options: { all: boolean; via: "page" | "one-click" },
): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { id: scope.userId },
    select: { id: true, role: true },
  })
  if (!user) return false
  const categories: readonly NotificationCategory[] = options.all
    ? NOTIFICATION_CATEGORIES
    : [scope.category]
  await db.$transaction(async (tx) => {
    const result = await savePreferences(
      tx,
      user.id,
      scope.channel,
      Object.fromEntries(categories.map((category) => [category, false])),
    )
    // Only real changes are recorded, so pressing the link again can't fill the log.
    if (result.changed.length > 0) {
      await logActivity(tx, {
        action: "UNSUBSCRIBED",
        actor: { role: user.role, userId: user.id },
        details: {
          channel: scope.channel,
          categories: [...categories],
          changed: result.changed,
          via: options.via,
        },
      })
    }
  })
  return true
}
