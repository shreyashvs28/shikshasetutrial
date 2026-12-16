import "server-only"

import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto"

import { clientEnv } from "@/env/client"
import { env } from "@/env/server"
import type { NotificationCategory, NotificationChannel } from "@/generated/prisma/enums"
import { CHANNELS, EMAIL_SETTINGS_PATH, NOTIFICATION_CATEGORIES } from "@/lib/notifications"

/**
 * Unsubscribe links. A token names one person, one channel and one category, signed with
 * a key derived from BETTER_AUTH_SECRET, so the link works without signing in and can't
 * be edited to unsubscribe someone else. Tokens don't expire (old emails keep working)
 * and are the same every time, so a retried email is byte-for-byte the same.
 */

export type UnsubscribeScope = {
  userId: string
  channel: NotificationChannel
  category: NotificationCategory
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

let key: Buffer | null = null
function macKey(): Buffer {
  key ??= Buffer.from(
    hkdfSync("sha256", env.BETTER_AUTH_SECRET, "classrefer", "unsubscribe-v1", 32),
  )
  return key
}

const mac = (payload: string) =>
  createHmac("sha256", macKey()).update(payload).digest("base64url").slice(0, 32)

export function unsubscribeToken(scope: UnsubscribeScope): string {
  const payload = `${scope.userId}.${scope.channel}.${scope.category}`
  return `${payload}.${mac(payload)}`
}

/** The scope a token grants, or null when it's malformed or the signature doesn't match. */
export function readUnsubscribeToken(token: string | null | undefined): UnsubscribeScope | null {
  if (!token || token.length > 200) return null
  const [userId, channel, category, signature, ...rest] = token.split(".")
  if (rest.length > 0 || !userId || !channel || !category || !signature) return null
  if (!UUID.test(userId)) return null
  if (!(CHANNELS as readonly string[]).includes(channel)) return null
  if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(category)) return null
  const expected = Buffer.from(mac(`${userId}.${channel}.${category}`))
  const given = Buffer.from(signature)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  return {
    userId,
    channel: channel as NotificationChannel,
    category: category as NotificationCategory,
  }
}

/** The links an email's footer and headers use. */
export function unsubscribeLinks(scope: UnsubscribeScope) {
  const token = encodeURIComponent(unsubscribeToken(scope))
  const base = clientEnv.NEXT_PUBLIC_APP_URL
  return {
    /** A page with a button (link scanners can't unsubscribe anyone by opening it). */
    page: `${base}/unsubscribe?t=${token}`,
    /** RFC 8058 one-click: mail apps POST here from their own "Unsubscribe" button. */
    oneClick: `${base}/api/unsubscribe?t=${token}`,
    settings: `${base}${EMAIL_SETTINGS_PATH}`,
  }
}
