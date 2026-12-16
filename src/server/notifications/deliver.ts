import "server-only"

import { after } from "next/server"

import type { NotificationChannel } from "@/generated/prisma/enums"
import { NOTIFICATION_CATEGORY } from "@/lib/notifications"
import { db } from "@/server/db"
import { reportError } from "@/server/monitoring"

import { SENDERS } from "./channels"
import type { NotificationSender } from "./channels/types"
import { isCategoryOn } from "./preferences"

/**
 * The outbox sender. notify() writes one notification_deliveries row per channel in the
 * same transaction as the change, so a change that rolls back never sends anything, and
 * one that commits always has its message queued. This file sends them:
 *
 * - right after the response that queued them (scheduleDeliveries), with two quick
 *   retries a few seconds apart if the provider fails;
 * - on later runs, with backoff (5 minutes, 1 hour, 6 hours, then daily), from the next
 *   response that queues anything or the daily job (runDueDeliveries);
 * - once more when an admin presses Retry on a failed one.
 *
 * Each run claims rows with a 2-minute lease (FOR UPDATE SKIP LOCKED), so overlapping
 * runs never pick the same row, and a run that dies mid-send leaves its rows to the next.
 * Preferences and the confirmed address are checked when sending, not when queueing, so
 * turning a category off also stops messages already waiting.
 */

/** Give up after this many attempts. */
export const MAX_DELIVERY_ATTEMPTS = 8
/** Wait after the nth failed attempt (index n - 1); the last entry repeats. */
const RETRY_DELAYS_MS = [2_000, 8_000, 5 * 60_000, 60 * 60_000, 6 * 60 * 60_000, 24 * 60 * 60_000]
/** A quick run waits for a retry that's due within this long, then stops. */
const QUICK_RETRY_WINDOW_MS = 10_000
const BATCH = 25
const CONCURRENCY = 4
/**
 * At most one send starts this often in a run (about 5 a second), below Resend's limit
 * of 10 requests a second shared by everything using the API key. A burst that still
 * hits it is retried 2 seconds later.
 */
const SEND_INTERVAL_MS = 200

/**
 * "Due at once", whatever the clocks say. Backoff times are set by the database clock
 * (the one the claim compares with); a time from this server's clock could be seconds
 * ahead of it and make a new message wait.
 */
export const DUE_NOW = new Date(0)

const retryDelay = (attempts: number) =>
  RETRY_DELAYS_MS[Math.min(attempts, RETRY_DELAYS_MS.length) - 1] ?? RETRY_DELAYS_MS.at(-1)!

type Claimed = {
  id: string
  notification_id: string
  channel: NotificationChannel
  attempts: number
}

/** Takes up to `limit` due deliveries for this run and counts the attempt. */
async function claim(limit: number): Promise<Claimed[]> {
  return db.$queryRaw<Claimed[]>`
    UPDATE notification_deliveries d
    SET locked_until = now() + interval '2 minutes', attempts = d.attempts + 1, updated_at = now()
    WHERE d.id IN (
      SELECT id FROM notification_deliveries
      WHERE status = 'PENDING' AND next_attempt_at <= now()
        AND (locked_until IS NULL OR locked_until < now())
      ORDER BY next_attempt_at, id
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED)
    RETURNING d.id, d.notification_id, d.channel::text AS channel, d.attempts`
}

export type DeliveryOutcome = "SENT" | "SKIPPED" | "RETRYING" | "FAILED"

/** Records the result, unless another run has already finished this delivery. */
async function finish(
  id: string,
  data: Parameters<typeof db.notificationDelivery.updateMany>[0]["data"],
) {
  await db.notificationDelivery.updateMany({
    where: { id, status: "PENDING" },
    data: { ...data, lockedUntil: null },
  })
}

async function deliverOne(
  claimed: Claimed,
  senders: Record<NotificationChannel, NotificationSender>,
  pace: () => Promise<void>,
): Promise<DeliveryOutcome> {
  const notification = await db.notification.findUnique({
    where: { id: claimed.notification_id },
    select: {
      id: true,
      type: true,
      title: true,
      body: true,
      href: true,
      data: true,
      createdAt: true,
      user: { select: { id: true, name: true, email: true, emailVerified: true, role: true } },
    },
  })
  // Deleted with its user (the delivery row went with it).
  if (!notification) return "SKIPPED"

  const category = NOTIFICATION_CATEGORY[notification.type]
  const sender = senders[claimed.channel]
  if (!category || !sender) {
    await finish(claimed.id, {
      status: "FAILED",
      lastError: `Nothing sends ${notification.type} notifications by ${claimed.channel}.`,
    })
    return "FAILED"
  }

  if (!(await isCategoryOn(notification.user.id, claimed.channel, category))) {
    await finish(claimed.id, { status: "SKIPPED", skipReason: "OPTED_OUT" })
    return "SKIPPED"
  }
  const recipient = {
    userId: notification.user.id,
    name: notification.user.name,
    email: notification.user.email,
    emailVerified: notification.user.emailVerified,
    role: notification.user.role,
  }
  const address = sender.address(recipient)
  if (!address.ok) {
    await finish(claimed.id, {
      status: "SKIPPED",
      skipReason: address.reason,
      recipient: address.address ?? null,
    })
    return "SKIPPED"
  }

  await pace()
  const result = await sender.send({
    deliveryId: claimed.id,
    notification,
    recipient,
    address: address.address,
    category,
  })
  if (result.ok) {
    await finish(claimed.id, {
      status: "SENT",
      sentAt: new Date(),
      recipient: address.address,
      providerMessageId: result.providerMessageId,
      lastError: null,
    })
    return "SENT"
  }
  if (!result.retryable || claimed.attempts >= MAX_DELIVERY_ATTEMPTS) {
    await finish(claimed.id, {
      status: "FAILED",
      recipient: address.address,
      lastError: result.error,
    })
    return "FAILED"
  }
  // By the database clock, like the claim, so a skewed app clock can't delay or rush it.
  await db.$executeRaw`
    UPDATE notification_deliveries
    SET recipient = ${address.address}, last_error = ${result.error}, locked_until = NULL,
        next_attempt_at = now() + ${retryDelay(claimed.attempts)}::int * interval '1 millisecond',
        updated_at = now()
    WHERE id = ${claimed.id} AND status = 'PENDING'`
  return "RETRYING"
}

/** Milliseconds until the next retry that's due within `windowMs`, or null. */
async function nextRetryWithin(windowMs: number): Promise<number | null> {
  const [row] = await db.$queryRaw<{ wait_ms: number | null }[]>`
    SELECT greatest(0, extract(epoch FROM min(next_attempt_at) - now()) * 1000)::int AS wait_ms
    FROM notification_deliveries
    WHERE status = 'PENDING' AND (locked_until IS NULL OR locked_until < now())
      AND next_attempt_at <= now() + ${windowMs}::int * interval '1 millisecond'`
  return row?.wait_ms ?? null
}

export type DeliveryReport = { sent: number; skipped: number; retrying: number; failed: number }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Sends every due delivery, a batch at a time, until none are due or the time budget
 * runs out. With `quickRetries`, it then waits for retries due within a few seconds and
 * runs again (twice at most), so a brief provider hiccup doesn't delay a message.
 */
export async function runDueDeliveries(
  options: {
    timeBudgetMs?: number
    quickRetries?: boolean
    /** Tests replace the channels. */
    senders?: Record<NotificationChannel, NotificationSender>
  } = {},
): Promise<DeliveryReport> {
  const senders = options.senders ?? SENDERS
  const deadline = Date.now() + (options.timeBudgetMs ?? 25_000)
  // Spaces out send starts across the workers of this run.
  let nextSendAt = 0
  const pace = async () => {
    const at = Math.max(Date.now(), nextSendAt)
    nextSendAt = at + SEND_INTERVAL_MS
    if (at > Date.now()) await sleep(at - Date.now())
  }
  const report: DeliveryReport = { sent: 0, skipped: 0, retrying: 0, failed: 0 }
  const count = (outcome: DeliveryOutcome) => {
    if (outcome === "SENT") report.sent++
    else if (outcome === "SKIPPED") report.skipped++
    else if (outcome === "FAILED") report.failed++
    else report.retrying++
  }

  for (let round = 0; ; round++) {
    while (Date.now() < deadline) {
      const batch = await claim(BATCH)
      if (batch.length === 0) break
      let next = 0
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, batch.length) }, async () => {
          while (next < batch.length) {
            const item = batch[next++]!
            try {
              count(await deliverOne(item, senders, pace))
            } catch (error) {
              // Left PENDING with its lease: the next run after 2 minutes tries again.
              void reportError(error, { source: "notifications", action: "deliver", id: item.id })
              report.retrying++
            }
          }
        }),
      )
      if (batch.length < BATCH) break
    }
    if (!options.quickRetries || round >= 2) break
    const wait = await nextRetryWithin(QUICK_RETRY_WINDOW_MS)
    if (wait === null || Date.now() + wait >= deadline) break
    await sleep(wait + 100)
  }
  return report
}

/**
 * Sends what this request queued once the response has gone out. Outside a request
 * (scripts, tests) it does nothing: the caller or the daily job runs the outbox. Never
 * runs before the queuing transaction commits, because it runs after the response.
 */
export function scheduleDeliveries() {
  try {
    after(async () => {
      try {
        await runDueDeliveries({ quickRetries: true, timeBudgetMs: 25_000 })
      } catch (error) {
        await reportError(error, { source: "notifications", action: "delivery-run" })
      }
    })
  } catch {
    // Not in a request.
  }
}

/**
 * Admin "Retry" on a failed delivery: a fresh set of attempts, starting now. False when
 * it isn't failed any more. The caller schedules the send once its transaction commits.
 */
export async function retryDelivery(
  client: Pick<typeof db, "notificationDelivery">,
  id: string,
): Promise<boolean> {
  const { count } = await client.notificationDelivery.updateMany({
    where: { id, status: "FAILED" },
    data: { status: "PENDING", attempts: 0, nextAttemptAt: DUE_NOW, lockedUntil: null },
  })
  return count > 0
}
