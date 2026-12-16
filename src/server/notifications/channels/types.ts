import type {
  DeliverySkipReason,
  NotificationCategory,
  NotificationChannel,
  NotificationType,
  Role,
} from "@/generated/prisma/enums"

/**
 * A way to reach people beyond the in-app list. The outbox (../deliver.ts) handles
 * queueing, preferences, retries and bookkeeping; a channel only knows its address and
 * how to send one message. Adding WhatsApp or SMS:
 *
 * 1. add the value to the NotificationChannel enum (a migration) and to CHANNELS and
 *    CHANNEL_LABEL in src/lib/notifications.ts;
 * 2. write a NotificationSender for it here (address: the student's confirmed phone;
 *    send: the provider's API, idempotent per delivery id);
 * 3. register it in ./index.ts.
 *
 * Every notification that is sent beyond the app then gets a delivery row for it, and
 * the email settings page shows a column for it.
 */

export type DeliveryRecipient = {
  userId: string
  name: string
  email: string
  emailVerified: boolean
  role: Role
}

export type OutgoingNotification = {
  id: string
  type: NotificationType
  title: string
  body: string
  href: string | null
  data: unknown
  createdAt: Date
}

export type OutgoingMessage = {
  /** Stable per delivery: use it as the provider's idempotency key. */
  deliveryId: string
  notification: OutgoingNotification
  recipient: DeliveryRecipient
  address: string
  category: NotificationCategory
}

export type SendResult =
  { ok: true; providerMessageId: string | null } | { ok: false; retryable: boolean; error: string }

export type AddressResult =
  { ok: true; address: string } | { ok: false; reason: DeliverySkipReason; address?: string }

export interface NotificationSender {
  readonly channel: NotificationChannel
  /** Where this person gets messages on this channel, or why there's nowhere. */
  address(recipient: DeliveryRecipient): AddressResult
  send(message: OutgoingMessage): Promise<SendResult>
}
