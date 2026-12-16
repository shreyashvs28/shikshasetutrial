import "server-only"

import { formatDateTime, formatINR } from "@/lib/format"
import {
  SYSTEM_ACTOR,
  type TransitionResult,
  transitionEnrollment,
} from "@/server/coupons/state-machine"
import { db } from "@/server/db"
import { notify } from "@/server/notifications/notify"

/**
 * Daily coupon maintenance (GET /api/jobs/expire-coupons, or npm run jobs:expire-coupons):
 *
 * 1. Every unused coupon past its expiry moves COUPON_ISSUED -> EXPIRED through the
 *    state machine, as SYSTEM. That writes the StatusHistory row and tells the student.
 * 2. Students whose unused coupon expires within EXPIRY_REMINDER_HOURS get one in-app
 *    reminder.
 *
 * Safe to run twice, or twice at once: a coupon another run already expired comes back
 * as STALE and is skipped, and reminders are deduplicated by the notification's
 * dedupe key. A missed run is caught up by the next one.
 *
 * Expiry itself doesn't wait for this job. The database refuses to apply an expired
 * coupon, and pages show it as expired from the exact moment it lapses.
 */

/** Remind students this long before an unused coupon expires... */
export const EXPIRY_REMINDER_HOURS = 48
/** ...unless they got it less than this long ago. */
const REMINDER_MIN_AGE_HOURS = 24

const HOUR_MS = 60 * 60 * 1000
const EXPIRE_BATCH = 100
const REMINDER_BATCH = 500
/** Parallel status changes. Each holds a connection; the pool has 5 by default. */
const CONCURRENCY = 4

export type CouponExpiryReport = {
  expired: number
  /** Already changed by the time we got to it (another run, or the student's new coupon). */
  skipped: number
  failed: number
  reminded: number
  /** False when the time budget ran out first. The next run continues where this stopped. */
  complete: boolean
  durationMs: number
}

/** Runs `task` over `items`, at most `limit` at a time, keeping the input order. */
async function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const index = next++
      results[index] = await task(items[index]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

async function expireLapsedCoupons(deadline: number) {
  const counts = { expired: 0, skipped: 0, failed: 0, complete: true }
  // Walk the queue by id so rows that keep failing can't stall the loop.
  let after: string | undefined
  for (;;) {
    if (Date.now() >= deadline) {
      counts.complete = false
      break
    }
    const due = await db.enrollment.findMany({
      where: {
        status: "COUPON_ISSUED",
        coupon: { expiresAt: { lte: new Date() } },
        ...(after ? { id: { gt: after } } : {}),
      },
      orderBy: { id: "asc" },
      take: EXPIRE_BATCH,
      select: { id: true },
    })
    if (due.length === 0) break
    after = due.at(-1)!.id

    const results: TransitionResult[] = await mapConcurrent(due, CONCURRENCY, ({ id }) =>
      transitionEnrollment({
        enrollmentId: id,
        from: "COUPON_ISSUED",
        to: "EXPIRED",
        actor: SYSTEM_ACTOR,
      }),
    )
    for (const result of results) {
      if (result.ok) counts.expired++
      else if (result.reason === "STALE" || result.reason === "NOT_YET_EXPIRED") counts.skipped++
      else counts.failed++
    }
    if (due.length < EXPIRE_BATCH) break
  }
  return counts
}

async function remindExpiringSoon(deadline: number) {
  const now = new Date()
  const until = new Date(now.getTime() + EXPIRY_REMINDER_HOURS * HOUR_MS)
  const issuedBefore = new Date(now.getTime() - REMINDER_MIN_AGE_HOURS * HOUR_MS)
  let reminded = 0
  let complete = true
  let after: string | undefined
  for (;;) {
    if (Date.now() >= deadline) {
      complete = false
      break
    }
    const expiring = await db.enrollment.findMany({
      where: {
        status: "COUPON_ISSUED",
        coupon: { expiresAt: { gt: now, lte: until }, issuedAt: { lte: issuedBefore } },
        ...(after ? { id: { gt: after } } : {}),
      },
      orderBy: { id: "asc" },
      take: REMINDER_BATCH,
      select: {
        id: true,
        student: { select: { userId: true } },
        partner: { select: { name: true, addressLine: true, locality: true, phone: true } },
        course: { select: { title: true } },
        coupon: {
          select: { code: true, expiresAt: true, baseFeePaise: true, finalFeePaise: true },
        },
      },
    })
    if (expiring.length === 0) break
    after = expiring.at(-1)!.id

    // One reminder per coupon, however many runs see it (the dedupe key).
    reminded += await notify(
      db,
      expiring.flatMap(({ id, student, partner, course, coupon }) =>
        coupon
          ? [
              {
                userId: student.userId,
                type: "COUPON_EXPIRING" as const,
                title: `Your coupon for ${partner.name} expires soon`,
                body: `Use ${coupon.code} at the front desk before ${formatDateTime(coupon.expiresAt)} to pay ${formatINR(coupon.finalFeePaise)} instead of ${formatINR(coupon.baseFeePaise)} for ${course.title}.`,
                href: `/student/coupons/${id}`,
                // Same key the seed uses for its sample reminders.
                dedupeKey: `expiring:${id}`,
                data: {
                  className: partner.name,
                  courseTitle: course.title,
                  code: coupon.code,
                  baseFeePaise: coupon.baseFeePaise,
                  finalFeePaise: coupon.finalFeePaise,
                  expiresAt: coupon.expiresAt.toISOString(),
                  classAddress: `${partner.addressLine}, ${partner.locality}`,
                  classPhone: partner.phone,
                },
              },
            ]
          : [],
      ),
    )
    if (expiring.length < REMINDER_BATCH) break
  }
  return { reminded, complete }
}

/**
 * Runs both steps. Stops starting new work after `timeBudgetMs` so a serverless
 * invocation can return its report before the platform's time limit.
 */
export async function runCouponExpiryJob(
  options: { timeBudgetMs?: number } = {},
): Promise<CouponExpiryReport> {
  const started = Date.now()
  const deadline = started + (options.timeBudgetMs ?? 45_000)
  const expiry = await expireLapsedCoupons(deadline)
  const reminders = await remindExpiringSoon(deadline)
  return {
    expired: expiry.expired,
    skipped: expiry.skipped,
    failed: expiry.failed,
    reminded: reminders.reminded,
    complete: expiry.complete && reminders.complete,
    durationMs: Date.now() - started,
  }
}
