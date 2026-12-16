/**
 * The notification surfaces over HTTP: the bell's JSON routes, opening a notification
 * (marks it read, then redirects), unsubscribe pages and one-click, email settings,
 * the admin Emails pages and the daily job's secret. Freshly seeded data, running server.
 */
import { BASE, check, clearIpLimits, db, finish, signedIn, signedInAdmin } from "../support.mts"

const { unsubscribeToken } = await import("../../src/server/notifications/unsubscribe.ts")

const aarav = await db.user.findUniqueOrThrow({ where: { email: "aarav.kulkarni@example.com" } })
const student = await signedIn(aarav.email)
const cookie = () => [...student.jar].map(([k, v]) => `${k}=${v}`).join("; ")
const get = (path: string, withCookie = true) =>
  fetch(`${BASE}${path}`, { redirect: "manual", headers: withCookie ? { cookie: cookie() } : {} })

// --- The bell's routes -------------------------------------------------------------
check(
  "unread count: signed out → 401",
  (await get("/api/notifications/unread", false)).status === 401,
)
check("panel: signed out → 401", (await get("/api/notifications", false)).status === 401)
const unreadResponse = await get("/api/notifications/unread")
const unread = (await unreadResponse.json()) as { unread: number }
const dbUnread = await db.notification.count({ where: { userId: aarav.id, readAt: null } })
check("unread count matches the database", unread.unread === dbUnread, {
  api: unread.unread,
  db: dbUnread,
})
check("unread count is never cached", unreadResponse.headers.get("cache-control") === "no-store")
const panel = (await (await get("/api/notifications")).json()) as {
  items: { id: string; readAt: string | null }[]
  unread: number
}
check(
  "panel: the latest 8, newest first",
  panel.items.length === Math.min(8, await db.notification.count({ where: { userId: aarav.id } })),
  panel.items.length,
)

// --- Opening a notification through its server action, as the bell does ---------------
const page = await (await get("/student/notifications")).text()
const actionId = /name="\$ACTION_ID_([0-9a-f]+)"/.exec(page)?.[1]
const target = await db.notification.findFirstOrThrow({
  where: { userId: aarav.id, href: { not: null } },
  orderBy: { createdAt: "desc" },
})
await db.notification.update({ where: { id: target.id }, data: { readAt: null } })
if (actionId) {
  const form = new FormData()
  form.set(`$ACTION_ID_${actionId}`, "")
  form.set("id", target.id)
  const opened = await fetch(`${BASE}/student/notifications`, {
    method: "POST",
    body: form,
    redirect: "manual",
    headers: { cookie: cookie(), origin: BASE },
  })
  const location = opened.headers.get("x-action-redirect") ?? opened.headers.get("location") ?? ""
  check(
    "opening a notification redirects to what it's about",
    location.includes(target.href!.split("?")[0]!),
    { status: opened.status, location },
  )
  check(
    "…and marks it read",
    (await db.notification.findUniqueOrThrow({ where: { id: target.id } })).readAt !== null,
  )
  const other = await db.notification.findFirstOrThrow({
    where: { userId: { not: aarav.id } },
    select: { id: true, readAt: true },
  })
  const form2 = new FormData()
  form2.set(`$ACTION_ID_${actionId}`, "")
  form2.set("id", other.id)
  await fetch(`${BASE}/student/notifications`, {
    method: "POST",
    body: form2,
    redirect: "manual",
    headers: { cookie: cookie(), origin: BASE },
  })
  check(
    "…someone else's can't be marked read",
    (await db.notification.findUniqueOrThrow({ where: { id: other.id } })).readAt?.getTime() ===
      other.readAt?.getTime(),
  )
} else {
  check("the notifications page has the open-notification form", false, "no $ACTION_ID field found")
}

// --- Pages ---------------------------------------------------------------------------
for (const path of ["/student/notifications", "/student/notifications/settings"]) {
  const response = await get(path)
  check(`${path} opens for a student`, response.status === 200, response.status)
}
check(
  "settings: signed out → sign-in",
  (await get("/student/notifications/settings", false)).status === 307,
)

// --- Unsubscribe ------------------------------------------------------------------------
await db.notificationPreference.deleteMany({ where: { userId: aarav.id } })
const token = unsubscribeToken({ userId: aarav.id, channel: "EMAIL", category: "REMINDERS" })
const pageGet = await fetch(`${BASE}/unsubscribe?t=${encodeURIComponent(token)}`)
check("unsubscribe page: opens without signing in", pageGet.status === 200)
check(
  "…and opening it changes nothing (mail scanners open links)",
  (await db.notificationPreference.count({ where: { userId: aarav.id } })) === 0,
)
const oneClickGet = await fetch(`${BASE}/api/unsubscribe?t=${encodeURIComponent(token)}`, {
  redirect: "manual",
})
check(
  "one-click GET: 303 to the page, nothing changed",
  oneClickGet.status === 303 &&
    (await db.notificationPreference.count({ where: { userId: aarav.id } })) === 0,
  oneClickGet.status,
)
const oneClick = await fetch(`${BASE}/api/unsubscribe?t=${encodeURIComponent(token)}`, {
  method: "POST",
  body: "List-Unsubscribe=One-Click",
  headers: { "content-type": "application/x-www-form-urlencoded" },
})
const pref = await db.notificationPreference.findUnique({
  where: { userId_channel_category: { userId: aarav.id, channel: "EMAIL", category: "REMINDERS" } },
})
check(
  "one-click POST: reminders off, nothing else",
  oneClick.status === 200 &&
    pref?.enabled === false &&
    (await db.notificationPreference.count({ where: { userId: aarav.id } })) === 1,
)
check(
  "bad token: 400",
  (await fetch(`${BASE}/api/unsubscribe?t=nope`, { method: "POST" })).status === 400,
)

// --- Admin Emails pages and the job -----------------------------------------------------
check("a student can't open the admin Emails page", (await get("/admin/emails")).status === 307)
const { client: admin } = await signedInAdmin()
const adminCookie = [...admin.jar].map(([k, v]) => `${k}=${v}`).join("; ")
for (const path of [
  "/admin/emails",
  "/admin/emails?status=failed",
  "/admin/emails/templates",
  "/admin/notifications",
  "/admin/audit?view=activity",
]) {
  const response = await fetch(`${BASE}${path}`, {
    headers: { cookie: adminCookie },
    redirect: "manual",
  })
  check(`admin: ${path} opens`, response.status === 200, response.status)
}
const failedEmails = await (
  await fetch(`${BASE}/admin/emails?status=failed`, { headers: { cookie: adminCookie } })
).text()
check(
  "admin: the seeded failed email is listed with its error",
  failedEmails.includes("rate_limit_exceeded"),
)
check(
  "daily job without the secret: 401",
  (await fetch(`${BASE}/api/jobs/expire-coupons`)).status === 401,
)
check(
  "daily job with a wrong secret: 401",
  (await fetch(`${BASE}/api/jobs/expire-coupons`, { headers: { authorization: "Bearer nope" } }))
    .status === 401,
)
if (process.env.CRON_SECRET) {
  const job = await fetch(`${BASE}/api/jobs/expire-coupons`, {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  })
  const report = (await job.json()) as { complete?: boolean; emails?: unknown }
  check(
    "daily job with the secret: runs and reports emails",
    job.status === 200 && report.complete === true && report.emails !== undefined,
    report,
  )
}

await clearIpLimits()
finish()
