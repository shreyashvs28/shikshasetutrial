/**
 * HTTP checks for the security work, against a running server (dev or `next start`) on
 * freshly seeded data. Sets the admin's password and turns 2FA on itself.
 */
import { hashPassword } from "better-auth/crypto"

import { BASE, check, clearIpLimits, db, finish, PASSWORD, sleep, totp } from "../support.mts"

const { unsubscribeToken } = await import("../../src/server/notifications/unsubscribe.ts")

let ipCounter = 10
class Client {
  jar = new Map<string, string>()
  constructor(public ip = `198.51.100.${ipCounter++}`) {}
  async req(
    path: string,
    init: {
      method?: string
      body?: unknown
      headers?: Record<string, string>
      origin?: string | null
    } = {},
  ) {
    const headers = new Headers(init.headers)
    headers.set("x-forwarded-for", this.ip)
    const method = init.method ?? (init.body === undefined ? "GET" : "POST")
    if (method !== "GET" && init.origin !== null) headers.set("origin", init.origin ?? BASE)
    if (this.jar.size) headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "))
    if (init.body !== undefined && !headers.has("content-type"))
      headers.set("content-type", "application/json")
    const response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body:
        init.body === undefined
          ? undefined
          : typeof init.body === "string"
            ? init.body
            : JSON.stringify(init.body),
      redirect: "manual",
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";")
      const index = pair!.indexOf("=")
      const name = pair!.slice(0, index).trim()
      const value = pair!.slice(index + 1)
      if (!value || /max-age=0/i.test(cookie)) this.jar.delete(name)
      else this.jar.set(name, value)
    }
    return response
  }
  async json(path: string, init: Parameters<Client["req"]>[1] = {}) {
    const response = await this.req(path, init)
    const text = await response.text()
    let body: Record<string, unknown> = {}
    try {
      body = JSON.parse(text)
    } catch {
      body = { text }
    }
    return { status: response.status, body, headers: response.headers }
  }
  async signIn(email: string) {
    await clearIpLimits()
    return this.json("/api/auth/sign-in/email", { body: { email, password: PASSWORD } })
  }
}

await clearIpLimits()
await db.$executeRaw`DELETE FROM rate_limits WHERE key LIKE 'email:%'`

// --- Security headers --------------------------------------------------------
const home = await fetch(`${BASE}/`)
const csp = home.headers.get("content-security-policy") ?? ""
check(
  "CSP: no framing, no plugins, base and forms locked to this site",
  [
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "default-src 'self'",
  ].every((part) => csp.includes(part)),
  csp,
)
check(
  "CSP: scripts and connections only from this site",
  /script-src 'self'/.test(csp) && /connect-src 'self'/.test(csp),
  csp,
)
check("X-Frame-Options DENY", home.headers.get("x-frame-options") === "DENY")
check("X-Content-Type-Options nosniff", home.headers.get("x-content-type-options") === "nosniff")
check(
  "Referrer-Policy strict-origin-when-cross-origin",
  home.headers.get("referrer-policy") === "strict-origin-when-cross-origin",
)
check(
  "Permissions-Policy turns off camera, mic, location",
  /camera=\(\)/.test(home.headers.get("permissions-policy") ?? "") &&
    /geolocation=\(\)/.test(home.headers.get("permissions-policy") ?? ""),
)
check(
  "Cross-Origin-Opener-Policy same-origin",
  home.headers.get("cross-origin-opener-policy") === "same-origin",
)
check("no HSTS over plain http", home.headers.get("strict-transport-security") === null)
for (const path of ["/reset-password", "/unsubscribe?t=x", "/api/auth/ok"]) {
  const response = await fetch(`${BASE}${path}`, { redirect: "manual" })
  check(
    `${path}: no referrer sent on (the URL can carry a token)`,
    response.headers.get("referrer-policy") === "no-referrer",
    response.headers.get("referrer-policy"),
  )
}
const healthHeaders = await fetch(`${BASE}/api/health`)
check(
  "API responses get the headers too",
  healthHeaders.headers.get("x-content-type-options") === "nosniff" &&
    healthHeaders.headers.get("x-frame-options") === "DENY",
)

// --- Session cookie flags and CSRF / origin checks on auth ------------------
const aarav = await db.user.findUniqueOrThrow({ where: { email: "aarav.kulkarni@example.com" } })
await clearIpLimits()
const rawSignIn = await fetch(`${BASE}/api/auth/sign-in/email`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    origin: BASE,
    "x-forwarded-for": "198.51.100.200",
  },
  body: JSON.stringify({ email: aarav.email, password: PASSWORD }),
})
const sessionCookie =
  rawSignIn.headers.getSetCookie().find((cookie) => /session_token=/.test(cookie)) ?? ""
check(
  "session cookie: HttpOnly, SameSite=Lax, Path=/",
  /HttpOnly/i.test(sessionCookie) &&
    /SameSite=Lax/i.test(sessionCookie) &&
    /Path=\//i.test(sessionCookie),
  sessionCookie.replace(/=[^;]+;/, "=…;"),
)
await clearIpLimits()
const evil = await new Client().json("/api/auth/sign-in/email", {
  body: { email: aarav.email, password: PASSWORD },
  origin: "https://evil.example",
})
check("sign-in from another site's page is refused (403)", evil.status === 403, evil)
const crossNav = await new Client().json("/api/auth/sign-in/email", {
  body: { email: aarav.email, password: PASSWORD },
  origin: null,
  headers: {
    "sec-fetch-site": "cross-site",
    "sec-fetch-mode": "navigate",
    "sec-fetch-dest": "document",
  },
})
check("cross-site form login is refused (403)", crossNav.status === 403, crossNav)
const student = new Client()
check("student signs in", (await student.signIn(aarav.email)).status === 200)
const noOrigin = await student.json("/api/auth/sign-out", { body: {}, origin: null })
check("a cookie-carrying POST without Origin is refused (403)", noOrigin.status === 403, noOrigin)
const wrongOrigin = await student.json("/api/auth/sign-out", {
  body: {},
  origin: "https://evil.example",
})
check(
  "a cookie-carrying POST from another origin is refused (403)",
  wrongOrigin.status === 403,
  wrongOrigin,
)
check(
  "the session survived both",
  (await student.json("/api/auth/get-session")).body.user !== undefined,
)

// --- Disabled Better Auth endpoints -----------------------------------------
const rename = await student.json("/api/auth/update-user", {
  body: { name: "Hacked Name", image: "https://evil.example/x.png" },
})
check("update-user is gone (404)", rename.status === 404, rename)
const renameSlash = await student.req("/api/auth/update-user/", { body: { name: "Hacked Name" } })
const slashTarget = renameSlash.headers.get("location") ?? ""
const followed = await student.json(new URL(slashTarget, BASE).pathname, {
  body: { name: "Hacked Name" },
})
check(
  "update-user/ with a trailing slash redirects (308) to the same 404",
  renameSlash.status === 308 &&
    slashTarget.endsWith("/api/auth/update-user") &&
    followed.status === 404,
  { status: renameSlash.status, slashTarget, followed: followed.status },
)
check(
  "the name didn't change",
  (await db.user.findUniqueOrThrow({ where: { id: aarav.id } })).name === aarav.name,
)
for (const [path, method] of [
  ["/api/auth/change-password", "POST"],
  ["/api/auth/change-email", "POST"],
  ["/api/auth/list-sessions", "GET"],
  ["/api/auth/revoke-other-sessions", "POST"],
  ["/api/auth/list-accounts", "GET"],
  ["/api/auth/link-social", "POST"],
  ["/api/auth/delete-user", "POST"],
  ["/api/auth/update-session", "POST"],
] as const) {
  const response = await student.json(path, method === "POST" ? { body: {} } : {})
  check(`${path} is gone (404)`, response.status === 404, response.status)
}
check("get-session still works", (await student.json("/api/auth/get-session")).status === 200)

// --- Sign-up input ---------------------------------------------------------
const stamp = Date.now()
await clearIpLimits()
const withImage = await new Client().json("/api/auth/sign-up/email", {
  body: {
    name: "Image Test",
    email: `sec-image-${stamp}@example.com`,
    password: PASSWORD,
    image: "https://evil.example/x.png",
  },
})
check(
  "sign-up with a profile picture is refused",
  withImage.status === 400 && withImage.body.code === "IMAGE_NOT_ALLOWED",
  withImage,
)
check(
  "…and no account was made",
  (await db.user.count({ where: { email: `sec-image-${stamp}@example.com` } })) === 0,
)
await clearIpLimits()
const bidi = await new Client().json("/api/auth/sign-up/email", {
  body: { name: "Admin\u202eTeam", email: `sec-bidi-${stamp}@example.com`, password: PASSWORD },
})
check(
  "sign-up with a text-direction override in the name is refused",
  bidi.status === 400 && bidi.body.code === "INVALID_NAME",
  bidi,
)
await clearIpLimits()
const roleTry = await new Client().json("/api/auth/sign-up/email", {
  body: {
    name: "Role Test",
    email: `sec-role-${stamp}@example.com`,
    password: PASSWORD,
    role: "ADMIN",
    partnerId: "x",
    partnerRole: "OWNER",
  },
})
const roleUser = await db.user.findUnique({ where: { email: `sec-role-${stamp}@example.com` } })
check(
  "sign-up can't choose a role or class",
  roleTry.status >= 400
    ? roleUser === null
    : roleUser?.role === "STUDENT" && roleUser.partnerId === null,
  { status: roleTry.status, role: roleUser?.role },
)

// --- Admin without 2FA: no JSON data, no 2FA switch-off ----------------------
const admin = await db.user.findFirstOrThrow({ where: { role: "ADMIN" } })
await db.account.deleteMany({ where: { userId: admin.id, providerId: "credential" } })
await db.account.create({
  data: {
    userId: admin.id,
    providerId: "credential",
    accountId: admin.id,
    password: await hashPassword(PASSWORD),
  },
})
await db.twoFactor.deleteMany({ where: { userId: admin.id } })
await db.user.update({ where: { id: admin.id }, data: { twoFactorEnabled: false } })
const adminClient = new Client()
check(
  "admin signs in with a password (no 2FA yet)",
  (await adminClient.signIn(admin.email)).status === 200,
)
const unreadNo2fa = await adminClient.json("/api/notifications/unread")
const panelNo2fa = await adminClient.json("/api/notifications")
check("admin without 2FA: unread count refused (401)", unreadNo2fa.status === 401, unreadNo2fa)
check("admin without 2FA: notification panel refused (401)", panelNo2fa.status === 401, panelNo2fa)
const adminPage = await adminClient.req("/admin/emails")
check(
  "admin without 2FA: admin pages go to the 2FA setup",
  adminPage.status === 307 && (adminPage.headers.get("location") ?? "").includes("/admin/security"),
  adminPage.headers.get("location"),
)
await clearIpLimits()
const enabled = await adminClient.json("/api/auth/two-factor/enable", {
  body: { password: PASSWORD },
})
const secret = new URL(String(enabled.body.totpURI)).searchParams.get("secret")!
await clearIpLimits()
const verified = await adminClient.json("/api/auth/two-factor/verify-totp", {
  body: { code: totp(secret) },
})
check(
  "admin turns on 2FA",
  verified.status === 200 &&
    (await db.user.findUniqueOrThrow({ where: { id: admin.id } })).twoFactorEnabled,
  verified,
)
const unread2fa = await adminClient.json("/api/notifications/unread")
check(
  "admin with 2FA: unread count works",
  unread2fa.status === 200 && typeof unread2fa.body.unread === "number",
  unread2fa,
)
await clearIpLimits()
check(
  "two-factor/disable is gone (404)",
  (await adminClient.json("/api/auth/two-factor/disable", { body: { password: PASSWORD } }))
    .status === 404,
)
check(
  "2FA still on",
  (await db.user.findUniqueOrThrow({ where: { id: admin.id } })).twoFactorEnabled,
)
check(
  "two-factor/get-totp-uri is gone (the secret can't be read back)",
  (await adminClient.json("/api/auth/two-factor/get-totp-uri", { body: { password: PASSWORD } }))
    .status === 404,
)

// --- Isolation ---------------------------------------------------------------
const shikharOwner = await db.user.findFirstOrThrow({
  where: { partner: { slug: "shikhar-foundation-classes" }, partnerRole: "OWNER" },
})
const otherLead = await db.enrollment.findFirstOrThrow({
  where: { partner: { slug: { not: "shikhar-foundation-classes" } } },
  select: {
    id: true,
    student: { select: { user: { select: { name: true } } } },
    coupon: { select: { code: true } },
  },
})
const classClient = new Client()
await classClient.signIn(shikharOwner.email)
const otherLeadPage = await (await classClient.req(`/class/admissions/${otherLead.id}`)).text()
check(
  "class: another class's admission shows nothing of it",
  !otherLeadPage.includes(otherLead.student.user.name) &&
    !otherLeadPage.includes(otherLead.coupon!.code),
)
const otherReceipt = await classClient.req(
  `/class/admissions/${otherLead.id}/receipts/00000000-0000-7000-8000-000000000000`,
)
check(
  "class: another class's receipt link is not found",
  otherReceipt.status === 404 || otherReceipt.status === 503,
  otherReceipt.status,
)
const staff = await db.user.findFirst({ where: { role: "CLASS", partnerRole: "STAFF" } })
if (staff) {
  const staffClient = new Client()
  await staffClient.signIn(staff.email)
  check(
    "class staff can't export leads (403)",
    (await staffClient.req("/class/leads/export")).status === 403,
  )
  check(
    "class staff can't export commission (403)",
    (await staffClient.req("/class/commission/export")).status === 403,
  )
}
const otherStudentEnrollment = await db.enrollment.findFirstOrThrow({
  where: { student: { userId: { not: aarav.id } } },
  select: { id: true, coupon: { select: { code: true } } },
})
const foreignCoupon = await (
  await student.req(`/student/coupons/${otherStudentEnrollment.id}`)
).text()
check(
  "student: another student's coupon shows nothing of it",
  !foreignCoupon.includes(otherStudentEnrollment.coupon!.code),
)
const panel = await student.json("/api/notifications")
const panelItems = (panel.body.items as Record<string, unknown>[]) ?? []
const owned = await db.notification.count({
  where: { id: { in: panelItems.map((item) => String(item.id)) }, userId: aarav.id },
})
check(
  "student: the bell lists only their own notifications",
  panelItems.length > 0 && owned === panelItems.length,
  { panel: panelItems.length, owned },
)
check(
  "notification JSON carries no hidden data",
  panelItems.every((item) => !("data" in item) && !("userId" in item)),
  Object.keys(panelItems[0] ?? {}),
)
check("a student can't open admin pages", (await student.req("/admin/emails")).status === 307)

// --- Share links -------------------------------------------------------------
const pctLink = await fetch(`${BASE}/r/AARAV%25`, { redirect: "manual" })
check(
  "share link whose code still holds a % after decoding: sign-up, not a server error",
  pctLink.status === 307 && (pctLink.headers.get("location") ?? "").endsWith("/signup"),
  pctLink.status,
)
for (const path of ["/r/%E0%A4%A", "/classes/%E0%A4%A", "/student/coupons/%E0%A4%A"]) {
  const broken = await fetch(`${BASE}${path}`, { redirect: "manual" })
  check(
    `broken percent-encoding ${path}: 400, not a server error`,
    broken.status === 400,
    broken.status,
  )
}
check(
  "the catalog still opens (proxy matcher)",
  (await fetch(`${BASE}/classes`, { redirect: "manual" })).status === 200,
)
const referralCode = (await db.studentProfile.findUniqueOrThrow({ where: { userId: aarav.id } }))
  .referralCode
await db.$executeRaw`DELETE FROM rate_limits WHERE key LIKE 'ip:referral-link:%'`
const linkIp = "198.51.100.250"
const first = await fetch(`${BASE}/r/${referralCode}`, {
  redirect: "manual",
  headers: { "x-forwarded-for": linkIp },
})
check(
  "share link: known code opens sign-up with it and sets the cookie",
  (first.headers.get("location") ?? "").includes(`ref=${referralCode}`) &&
    first.headers.getSetCookie().some((cookie) => cookie.startsWith("cr_ref=")),
  first.headers.get("location"),
)
for (let i = 0; i < 20; i++)
  await fetch(`${BASE}/r/${referralCode}`, {
    redirect: "manual",
    headers: { "x-forwarded-for": linkIp },
  })
const limited = await fetch(`${BASE}/r/${referralCode}`, {
  redirect: "manual",
  headers: { "x-forwarded-for": linkIp },
})
check(
  "share link: after 20 lookups a minute, codes aren't checked (plain sign-up, no cookie)",
  (limited.headers.get("location") ?? "").endsWith("/signup") &&
    !limited.headers.getSetCookie().some((cookie) => cookie.startsWith("cr_ref=")),
  limited.headers.get("location"),
)
await db.$executeRaw`DELETE FROM rate_limits WHERE key LIKE 'ip:referral-link:%'`

// --- Per-email limit on verification emails ----------------------------------
const nobody = `sec-verify-${stamp}@example.com`
const verifyStatuses: [number, unknown][] = []
for (let i = 0; i < 4; i++) {
  await clearIpLimits()
  const response = await new Client().json("/api/auth/send-verification-email", {
    body: { email: nobody, callbackURL: "/auth/continue" },
  })
  verifyStatuses.push([response.status, response.body.code])
}
check(
  "verification emails: 3 per address per hour, then refused",
  verifyStatuses.slice(0, 3).every(([status]) => status === 200) &&
    verifyStatuses[3]![0] === 429 &&
    verifyStatuses[3]![1] === "EMAIL_RATE_LIMITED",
  verifyStatuses,
)

// --- One-click unsubscribe: logged once, not on every press -------------------
const ishaan = await db.user.findUniqueOrThrow({ where: { email: "ishaan.joshi@example.com" } })
const token = unsubscribeToken({ userId: ishaan.id, channel: "EMAIL", category: "REWARDS" })
await db.notificationPreference.deleteMany({ where: { userId: ishaan.id } })
const before = await db.activityEvent.count({
  where: { action: "UNSUBSCRIBED", actorId: ishaan.id },
})
const statuses = []
for (let i = 0; i < 3; i++) {
  statuses.push(
    (
      await fetch(`${BASE}/api/unsubscribe?t=${encodeURIComponent(token)}`, {
        method: "POST",
        body: "List-Unsubscribe=One-Click",
        headers: { "content-type": "application/x-www-form-urlencoded" },
      })
    ).status,
  )
}
const after = await db.activityEvent.count({
  where: { action: "UNSUBSCRIBED", actorId: ishaan.id },
})
check(
  "one-click unsubscribe works and is logged once for three presses",
  JSON.stringify(statuses) === "[200,200,200]" && after - before === 1,
  { statuses, logged: after - before },
)
const forged = await fetch(
  `${BASE}/api/unsubscribe?t=${encodeURIComponent(token.slice(0, -2) + "AA")}`,
  { method: "POST" },
)
check("a changed token is refused (400)", forged.status === 400, forged.status)

// --- Health check --------------------------------------------------------------
type Health = { status: string; database: { latencyMs: number } }
const h1 = (await (await fetch(`${BASE}/api/health`)).json()) as Health
const h2 = (await (await fetch(`${BASE}/api/health`)).json()) as Health
check(
  "health: ok, and pings the database once for back-to-back checks",
  h1.status === "ok" && h2.database.latencyMs === h1.database.latencyMs,
  [h1, h2],
)
await sleep(5_200)
check(
  "health: checks again after 5 seconds",
  ((await (await fetch(`${BASE}/api/health`)).json()) as Health).status === "ok",
)
check(
  "health: no connection details",
  !JSON.stringify(h1).includes("supabase") && !JSON.stringify(h1).includes("postgres"),
)

await clearIpLimits()
finish()
