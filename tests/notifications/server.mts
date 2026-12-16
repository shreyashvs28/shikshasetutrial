/**
 * The notification layer without a server: notify() and its outbox rows, the sender
 * (sent, retried with backoff, failed, skipped for settings or an unconfirmed address,
 * admin Retry), preferences, unsubscribe tokens, every email template, and the activity
 * log's hash chain. Uses a fake channel, so no real email is sent. Freshly seeded data.
 */
import type {
  NotificationSender as Sender,
  SendResult,
} from "../../src/server/notifications/channels/types.ts"
import { check, db, finish } from "../support.mts"

const { notify } = await import("../../src/server/notifications/notify.ts")
const { runDueDeliveries, retryDelivery, MAX_DELIVERY_ATTEMPTS, DUE_NOW } =
  await import("../../src/server/notifications/deliver.ts")
const { savePreferences, isCategoryOn } =
  await import("../../src/server/notifications/preferences.ts")
const { unsubscribeToken, readUnsubscribeToken, unsubscribeLinks } =
  await import("../../src/server/notifications/unsubscribe.ts")
const { EMAIL_SAMPLES, renderSample } = await import("../../src/server/email/samples.ts")
const { NOTIFICATION_CATEGORY } = await import("../../src/lib/notifications.ts")
const { recordActivity, SYSTEM_ACTIVITY_ACTOR } = await import("../../src/server/activity/log.ts")

const stamp = Date.now()
const student = await db.user.findUniqueOrThrow({ where: { email: "aarav.kulkarni@example.com" } })
await db.notificationPreference.deleteMany({ where: { userId: student.id } })

/** A fake email channel: answers come from `plan`, one per send, and every send is kept. */
function fakeSender(plan: SendResult[]) {
  const sent: string[] = []
  const sender: Sender = {
    channel: "EMAIL",
    address: (recipient) =>
      recipient.emailVerified
        ? { ok: true, address: recipient.email }
        : { ok: false, reason: "UNVERIFIED", address: recipient.email },
    send: async (message) => {
      sent.push(message.deliveryId)
      return plan.shift() ?? { ok: true, providerMessageId: `fake-${message.deliveryId}` }
    },
  }
  return { sent, senders: { EMAIL: sender } }
}
const notifyOne = (
  key: string,
  type: "COUPON_STATUS_CHANGED" | "REFERRAL_JOINED" = "COUPON_STATUS_CHANGED",
  send?: boolean,
) =>
  notify(db, {
    userId: student.id,
    type,
    title: `Test ${key}`,
    body: "Notification layer test.",
    href: "/student/coupons",
    dedupeKey: `notify-test:${stamp}:${key}`,
    send,
  })
const deliveryFor = (key: string) =>
  db.notificationDelivery.findFirst({
    where: { notification: { dedupeKey: `notify-test:${stamp}:${key}` } },
    select: {
      id: true,
      status: true,
      attempts: true,
      skipReason: true,
      lastError: true,
      sentAt: true,
      nextAttemptAt: true,
      providerMessageId: true,
    },
  })

// --- notify() ------------------------------------------------------------------
check("notify: an emailed kind is created", (await notifyOne("a")) === 1)
const queued = await deliveryFor("a")
check(
  "…with one PENDING email delivery, due now",
  queued?.status === "PENDING" &&
    queued.attempts === 0 &&
    queued.nextAttemptAt.getTime() === DUE_NOW.getTime(),
  queued,
)
check("notify: the same dedupe key is skipped", (await notifyOne("a")) === 0)
check(
  "…and gets no second delivery",
  (await db.notificationDelivery.count({
    where: { notification: { dedupeKey: `notify-test:${stamp}:a` } },
  })) === 1,
)
await notifyOne("in-app", "REFERRAL_JOINED")
check("an in-app-only kind gets no delivery", (await deliveryFor("in-app")) === null)
await notifyOne("send-false", "COUPON_STATUS_CHANGED", false)
check("send: false gets no delivery", (await deliveryFor("send-false")) === null)
check(
  "every kind has a category or is in-app only",
  Object.entries(NOTIFICATION_CATEGORY).every(
    ([, category]) =>
      category === null || ["COUPON_UPDATES", "REWARDS", "REMINDERS"].includes(category),
  ),
)

// --- The sender ----------------------------------------------------------------------
const ok = fakeSender([])
const report = await runDueDeliveries({ senders: ok.senders, timeBudgetMs: 10_000 })
const sent = await deliveryFor("a")
check(
  "sender: a due delivery is sent",
  sent?.status === "SENT" && sent.sentAt !== null && sent.providerMessageId === `fake-${sent.id}`,
  { sent, report },
)
check("…with its delivery id (the idempotency key)", ok.sent.includes(sent!.id))
check("…and counted once", report.sent >= 1 && sent?.attempts === 1, report)

await notifyOne("retry")
const retrying = fakeSender([
  { ok: false, retryable: true, error: "rate_limit_exceeded: slow down" },
])
await runDueDeliveries({ senders: retrying.senders, timeBudgetMs: 10_000 })
const backedOff = await deliveryFor("retry")
check(
  "sender: a retryable error leaves it PENDING with backoff",
  backedOff?.status === "PENDING" &&
    backedOff.attempts === 1 &&
    backedOff.lastError?.includes("rate_limit") === true &&
    backedOff.nextAttemptAt.getTime() > Date.now() - 5_000,
  backedOff,
)
const notYet = fakeSender([])
await runDueDeliveries({ senders: notYet.senders, timeBudgetMs: 5_000 })
check("…and isn't tried again before its time", !notYet.sent.includes(backedOff!.id))

await notifyOne("permanent")
await runDueDeliveries({
  senders: fakeSender([{ ok: false, retryable: false, error: "validation_error: bad address" }])
    .senders,
  timeBudgetMs: 10_000,
})
const failed = await deliveryFor("permanent")
check(
  "sender: a permanent error fails at once",
  failed?.status === "FAILED" &&
    failed.attempts === 1 &&
    failed.lastError?.includes("validation_error") === true,
  failed,
)

await notifyOne("max")
const max = await deliveryFor("max")
await db.notificationDelivery.update({
  where: { id: max!.id },
  data: { attempts: MAX_DELIVERY_ATTEMPTS - 1 },
})
await runDueDeliveries({
  senders: fakeSender([{ ok: false, retryable: true, error: "timeout" }]).senders,
  timeBudgetMs: 10_000,
})
const exhausted = await deliveryFor("max")
check(
  `sender: after ${MAX_DELIVERY_ATTEMPTS} attempts it gives up`,
  exhausted?.status === "FAILED" && exhausted.attempts === MAX_DELIVERY_ATTEMPTS,
  exhausted,
)

check("Retry: a failed delivery is queued again", (await retryDelivery(db, failed!.id)) === true)
const requeued = await deliveryFor("permanent")
check(
  "…as PENDING with a fresh set of attempts, due now",
  requeued?.status === "PENDING" && requeued.attempts === 0,
  requeued,
)
check(
  "Retry: a delivery that isn't failed is left alone",
  (await retryDelivery(db, sent!.id)) === false,
)
await runDueDeliveries({ senders: fakeSender([]).senders, timeBudgetMs: 10_000 })
check("…and the retried one is sent", (await deliveryFor("permanent"))?.status === "SENT")

// Settings are read when sending, not when queueing.
await notifyOne("opted-out")
await db.$transaction((tx) => savePreferences(tx, student.id, "EMAIL", { COUPON_UPDATES: false }))
check(
  "preferences: coupon updates are off",
  (await isCategoryOn(student.id, "EMAIL", "COUPON_UPDATES")) === false,
)
const optedOut = fakeSender([])
await runDueDeliveries({ senders: optedOut.senders, timeBudgetMs: 10_000 })
const skipped = await deliveryFor("opted-out")
check(
  "sender: turned off after queueing → SKIPPED (OPTED_OUT), nothing sent",
  skipped?.status === "SKIPPED" &&
    skipped.skipReason === "OPTED_OUT" &&
    !optedOut.sent.includes(skipped.id),
  skipped,
)
const unchanged = await db.$transaction((tx) =>
  savePreferences(tx, student.id, "EMAIL", { COUPON_UPDATES: false }),
)
check("preferences: saving the same value changes nothing", unchanged.changed.length === 0)
await db.$transaction((tx) => savePreferences(tx, student.id, "EMAIL", { COUPON_UPDATES: true }))

await db.user.update({ where: { id: student.id }, data: { emailVerified: false } })
await notifyOne("unverified")
await runDueDeliveries({ senders: fakeSender([]).senders, timeBudgetMs: 10_000 })
const unverified = await deliveryFor("unverified")
check(
  "sender: an unconfirmed address → SKIPPED (UNVERIFIED)",
  unverified?.status === "SKIPPED" && unverified.skipReason === "UNVERIFIED",
  unverified,
)
await db.user.update({ where: { id: student.id }, data: { emailVerified: true } })
await db.notificationDelivery.updateMany({
  where: {
    notification: { dedupeKey: { startsWith: `notify-test:${stamp}:` } },
    status: "PENDING",
  },
  data: { status: "SKIPPED", skipReason: "OPTED_OUT" },
})

// --- Unsubscribe tokens ------------------------------------------------------------
const scope = { userId: student.id, channel: "EMAIL" as const, category: "REWARDS" as const }
const token = unsubscribeToken(scope)
check(
  "token: reads back to the same scope",
  JSON.stringify(readUnsubscribeToken(token)) === JSON.stringify(scope),
)
check(
  "token: the same every time (a retried email is identical)",
  unsubscribeToken(scope) === token,
)
check(
  "token: a changed signature is refused",
  readUnsubscribeToken(token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA")) === null,
)
check(
  "token: another account's id with this signature is refused",
  readUnsubscribeToken(token.replace(student.id, "00000000-0000-7000-8000-000000000000")) === null,
)
check(
  "token: another category with this signature is refused",
  readUnsubscribeToken(token.replace(".REWARDS.", ".REMINDERS.")) === null,
)
check(
  "token: junk is refused",
  [null, "", "a.b.c", "x".repeat(500)].every((value) => readUnsubscribeToken(value) === null),
)
const links = unsubscribeLinks(scope)
check(
  "links: page, one-click and settings",
  links.page.includes("/unsubscribe?t=") &&
    links.oneClick.includes("/api/unsubscribe?t=") &&
    links.settings.endsWith("/student/notifications/settings"),
  links,
)

// --- Templates -------------------------------------------------------------------------
const emailed = Object.entries(NOTIFICATION_CATEGORY)
  .filter(([, category]) => category !== null)
  .map(([type]) => type)
const sampled = new Set(EMAIL_SAMPLES.map((sample) => sample.type))
check(
  "templates: every emailed kind has a preview",
  emailed.every((type) => sampled.has(type as never)),
  emailed.filter((type) => !sampled.has(type as never)),
)
const rendered = EMAIL_SAMPLES.map((sample) => ({ id: sample.id, ...renderSample(sample) }))
check(
  "templates: every one renders a subject, HTML and text",
  rendered.every(
    (email) => email.subject && email.html.startsWith("<!doctype html>") && email.text.length > 40,
  ),
)
check(
  "templates: every one has the settings and unsubscribe links",
  rendered.every(
    (email) =>
      email.html.includes("/student/notifications/settings") && email.html.includes("/unsubscribe"),
  ),
)
check(
  "templates: no unescaped markup from the data",
  rendered.every((email) => !/<script|javascript:/i.test(email.html)),
)

// --- Activity log ---------------------------------------------------------------------
await recordActivity(db, {
  action: "DAILY_JOB_RAN",
  actor: SYSTEM_ACTIVITY_ACTOR,
  details: { test: `notify-${stamp}` },
})
const [chain] = await db.$queryRaw<{ bad: number | null }[]>`SELECT cr_verify_activity_log() AS bad`
check("activity log: the hash chain verifies", chain?.bad === null, chain)
let refused = false
try {
  await db.$executeRaw`UPDATE activity_log SET details = '{}'::jsonb WHERE seq = (SELECT max(seq) FROM activity_log)`
} catch {
  refused = true
}
check("activity log: rows can't be changed", refused)
let wrongRole = false
try {
  await recordActivity(db, { action: "SIGNED_IN", actor: { role: "ADMIN", userId: student.id } })
} catch {
  wrongRole = true
}
check("activity log: an actor must have the role it claims", wrongRole)

finish()
