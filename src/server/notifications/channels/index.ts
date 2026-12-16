import "server-only"

import type { NotificationChannel } from "@/generated/prisma/enums"

import { emailSender } from "./email"
import type { NotificationSender } from "./types"

/** Every channel the outbox can send on. See ./types.ts for adding one. */
export const SENDERS: Record<NotificationChannel, NotificationSender> = {
  EMAIL: emailSender,
}

export type { NotificationSender } from "./types"
