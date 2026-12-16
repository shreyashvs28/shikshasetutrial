import "server-only"

import { clientEnv } from "@/env/client"
import { deliverEmail } from "@/server/email"
import { notificationEmail } from "@/server/email/notification-email"

import { unsubscribeLinks } from "../unsubscribe"
import type { NotificationSender } from "./types"

/**
 * Email through Resend. Only confirmed addresses get notification emails: an address
 * someone mistyped at sign-up would otherwise receive another person's coupon code.
 */
export const emailSender: NotificationSender = {
  channel: "EMAIL",

  address(recipient) {
    if (!recipient.email) return { ok: false, reason: "NO_ADDRESS" }
    if (!recipient.emailVerified) {
      return { ok: false, reason: "UNVERIFIED", address: recipient.email }
    }
    return { ok: true, address: recipient.email }
  },

  async send({ deliveryId, notification, recipient, address, category }) {
    const links = unsubscribeLinks({ userId: recipient.userId, channel: "EMAIL", category })
    const appUrl = clientEnv.NEXT_PUBLIC_APP_URL
    const content = notificationEmail({
      type: notification.type,
      title: notification.title,
      body: notification.body,
      href: notification.href,
      data: notification.data,
      recipientName: recipient.name,
      category,
      appUrl,
      links: { settings: links.settings, unsubscribe: links.page },
    })
    const result = await deliverEmail(address, content, {
      // Same key for every attempt at this delivery: Resend sends it once.
      idempotencyKey: `notification-delivery/${deliveryId}`,
      headers: {
        "List-Unsubscribe": `<${links.oneClick}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      tags: [{ name: "notification_type", value: notification.type }],
      devLink: `${appUrl}${notification.href ?? "/"}`,
    })
    return result.ok
      ? { ok: true, providerMessageId: result.id }
      : { ok: false, retryable: result.retryable, error: result.error }
  },
}
