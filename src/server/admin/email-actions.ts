"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import type { FormState } from "@/lib/form-state"
import { logActivity } from "@/server/activity"
import { requireAdmin } from "@/server/auth/session"
import { db } from "@/server/db"
import { retryDelivery, scheduleDeliveries } from "@/server/notifications/deliver"

/** "Retry" on a failed email: queues it again with a fresh set of attempts. */
export async function retryEmailAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requireAdmin()
  const values = { deliveryId: String(formData.get("deliveryId") ?? "") }
  const failed = (message: string): FormState => ({
    status: "error",
    message,
    values,
    submittedAt: Date.now(),
  })
  const id = z.uuid().safeParse(values.deliveryId)
  if (!id.success) return failed("That email no longer exists. Reload the page.")

  const delivery = await db.notificationDelivery.findUnique({
    where: { id: id.data },
    select: {
      channel: true,
      notificationId: true,
      lastError: true,
      notification: { select: { userId: true, type: true } },
    },
  })
  if (!delivery) return failed("That email no longer exists. Reload the page.")

  const queued = await db.$transaction(async (tx) => {
    if (!(await retryDelivery(tx, id.data))) return false
    await logActivity(tx, {
      action: "EMAIL_RETRIED",
      actor: { role: "ADMIN", userId: user.id },
      userId: delivery.notification.userId,
      target: { type: "NOTIFICATION", id: delivery.notificationId },
      details: {
        deliveryId: id.data,
        channel: delivery.channel,
        type: delivery.notification.type,
        lastError: delivery.lastError,
      },
    })
    return true
  })
  if (!queued) {
    refresh()
    return failed("This email isn't failed any more (another admin may have retried it).")
  }
  scheduleDeliveries()
  refresh()
  return {
    status: "success",
    message: "Queued again. It goes out in a few seconds.",
    submittedAt: Date.now(),
  }
}
