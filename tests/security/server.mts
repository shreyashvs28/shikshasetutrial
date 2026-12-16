/**
 * Server-side checks for the security fixes: input helpers, email links, the public
 * coupon status lookup, the per-client rate limiter and the disabled auth endpoints.
 * Needs the database only (no server). Run on freshly seeded data.
 */
import { readFileSync } from "node:fs"

import { check, db, finish } from "../support.mts"

const { toCsv } = await import("../../src/lib/csv.ts")
const { nameField, signUpSchema } = await import("../../src/lib/validation/auth.ts")
const { sanitizeNextPath } = await import("../../src/lib/auth-routes.ts")
const { cleanFileName } = await import("../../src/server/storage/receipts.ts")
const { composedEmail } = await import("../../src/server/email/templates.ts")
const { publicCouponStatus } = await import("../../src/server/coupons/public-status.ts")
const { consumeClientLimit } = await import("../../src/server/client-limit.ts")
const { DISABLED_AUTH_PATHS, auth } = await import("../../src/server/auth/index.ts")

// --- CSV -------------------------------------------------------------------
const csv = toCsv(
  ["a", "b", "c", "d", "e"],
  [["-12.50", '=HYPERLINK("x")', "-1+1", "@SUM(1)", "+91 98220"]],
)
const line = csv.split("\r\n")[1]!
check("csv: a negative amount stays a number", line.startsWith('"-12.50"'), line)
check(
  "csv: formulas still get an apostrophe",
  line.includes(`"'=HYPERLINK(""x"")"`) &&
    line.includes(`"'-1+1"`) &&
    line.includes(`"'@SUM(1)"`) &&
    line.includes(`"'+91 98220"`),
  line,
)

// --- Names -----------------------------------------------------------------
const nameOk = (value: string) => nameField.safeParse(value).success
check(
  "name: ordinary names pass",
  nameOk("Aarav Kulkarni") && nameOk("Dr. Meera D'Souza") && nameOk("Ishaan-Raj O'Neil"),
)
check(
  "name: Devanagari with ZWJ/ZWNJ passes",
  nameOk("अर्जुन कुळकर्णी") && nameOk("क्\u200dष") && nameOk("र\u200cय"),
)
check("name: right-to-left override rejected", !nameOk("Aarav\u202eKulkarni"))
check("name: zero-width space rejected", !nameOk("Aa\u200brav"))
check("name: control character rejected", !nameOk("Aarav\u0007"))
check("name: too long rejected", !nameOk("x".repeat(121)))
check(
  "name: non-string rejected",
  !nameField.safeParse(42).success && !nameField.safeParse(undefined).success,
)
check(
  "sign-up schema uses the same rule",
  !signUpSchema.safeParse({ name: "A\u202eB", email: "a@example.com", password: "x".repeat(12) })
    .success,
)

// --- Redirect targets ------------------------------------------------------
const nextCases: [string, string | null][] = [
  ["/student/coupons", "/student/coupons"],
  ["//evil.example", null],
  ["/\\evil.example", null],
  ["/\t/evil.example", null],
  ["https://evil.example/student", null],
  ["/student/../..//evil.example", null],
  ["/%2F%2Fevil.example", null],
  ["/classes/vidya-academy?course=x", "/classes/vidya-academy?course=x"],
]
check(
  "sign-in return path: only same-site role areas and the catalog",
  nextCases.every(([input, expected]) => sanitizeNextPath(input) === expected),
  nextCases.map(([input]) => [input, sanitizeNextPath(input)]),
)

// --- Receipt file names ----------------------------------------------------
const spoofed = cleanFileName("receipt\u202egpj.exe", "image/jpeg")
check(
  "file name: direction override stripped, real extension forced",
  spoofed === "receiptgpj.jpg",
  spoofed,
)
const pathy = cleanFileName("../..\\a<b>\u0000.pdf", "application/pdf")
check("file name: path and control characters removed", pathy === ".._.._ab.pdf", pathy)

// --- Email links -----------------------------------------------------------
const mail = composedEmail({
  subject: "s",
  preheader: "p",
  heading: "h",
  paragraphs: ["<b>bold</b>"],
  action: { label: "Open", url: "javascript:alert(1)" },
  footnote: "f",
  footerLinks: [
    { label: "Data", url: "data:text/html,<script>alert(1)</script>" },
    { label: "Settings", url: "http://localhost:3000/student/notifications/settings" },
  ],
})
check(
  "email: javascript: and data: links become #",
  !mail.html.includes("javascript:") &&
    !mail.html.includes("data:text") &&
    mail.html.includes('href="#"'),
)
check(
  "email: http(s) links kept",
  mail.html.includes('href="http://localhost:3000/student/notifications/settings"'),
)
check("email: text still escaped", mail.html.includes("&lt;b&gt;bold&lt;/b&gt;"))

// --- Public coupon status --------------------------------------------------
const coupons = await db.coupon.findMany({
  select: { code: true, expiresAt: true, enrollment: { select: { status: true } } },
})
const now = new Date()
const byStatus = new Map<string, { code: string; expiresAt: Date }>()
for (const coupon of coupons) {
  const lapsed = coupon.enrollment.status === "COUPON_ISSUED" && coupon.expiresAt <= now
  if (!lapsed && !byStatus.has(coupon.enrollment.status))
    byStatus.set(coupon.enrollment.status, coupon)
}
const statusResults = await Promise.all(
  [...byStatus].map(
    async ([status, coupon]) => [status, await publicCouponStatus(coupon.code, now)] as const,
  ),
)
check(
  "public status: every status reported as stored",
  statusResults.length >= 6 && statusResults.every(([status, shown]) => status === shown),
  statusResults,
)
const issued = byStatus.get("COUPON_ISSUED")!
check(
  "public status: an unused coupon past its expiry shows as expired",
  (await publicCouponStatus(issued.code, new Date(issued.expiresAt.getTime() + 1000))) ===
    "EXPIRED",
)
check(
  "public status: unknown code is null",
  (await publicCouponStatus("CR-00000-00000", now)) === null,
)
check(
  "public status: the query selects only the status and expiry",
  /select: \{ expiresAt: true, enrollment: \{ select: \{ status: true \} \} \}/.test(
    readFileSync("src/server/coupons/public-status.ts", "utf8"),
  ),
)

// --- Per-client limiter ----------------------------------------------------
await db.$executeRaw`DELETE FROM rate_limits WHERE key LIKE 'ip:test-%'`
const outcomes = []
for (let i = 0; i < 5; i++)
  outcomes.push((await consumeClientLimit("test-limit", [{ windowSeconds: 60, max: 3 }])).allowed)
check(
  "client limit: allows the max, then refuses",
  JSON.stringify(outcomes) === "[true,true,true,false,false]",
  outcomes,
)
const keys = await db.$queryRaw<
  { key: string }[]
>`SELECT key FROM rate_limits WHERE key LIKE 'ip:test-limit:%'`
check(
  "client limit: stores a hash, not the address",
  keys.length === 1 && /^ip:test-limit:0:[0-9a-f]{64}$/.test(keys[0]!.key),
  keys,
)
const two = []
for (let i = 0; i < 3; i++) {
  two.push(
    (
      await consumeClientLimit("test-two", [
        { windowSeconds: 60, max: 100 },
        { windowSeconds: 3600, max: 2 },
      ])
    ).allowed,
  )
}
check("client limit: every window must have room", JSON.stringify(two) === "[true,true,false]", two)
await db.$executeRaw`DELETE FROM rate_limits WHERE key LIKE 'ip:test-%'`

// --- Disabled auth endpoints (through the handler, no server needed) -------
const handlerResults = await Promise.all(
  [
    "/update-user",
    "/change-password",
    "/two-factor/disable",
    "/list-sessions",
    "/revoke-other-sessions",
    "/delete-user",
  ].map(async (path) => {
    const response = await auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: path === "/list-sessions" ? "GET" : "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: path === "/list-sessions" ? undefined : "{}",
      }),
    )
    return [path, response.status] as const
  }),
)
check(
  "auth: unused endpoints answer 404",
  handlerResults.every(([, status]) => status === 404),
  handlerResults,
)
check(
  "auth: the disabled list includes the risky ones",
  ["/update-user", "/two-factor/disable", "/change-email", "/link-social"].every((path) =>
    DISABLED_AUTH_PATHS.includes(path),
  ),
)
const okResponse = await auth.handler(new Request("http://localhost:3000/api/auth/ok"))
check("auth: other endpoints still answer", okResponse.status === 200, okResponse.status)

finish()
