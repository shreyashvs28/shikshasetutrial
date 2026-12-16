/**
 * The HTTP API against a running server (TEST_BASE, default http://localhost:3000) on
 * freshly seeded data: sign-up with a referral code, sign-in, the referral link, the
 * notification API, health and the scheduled-job endpoint.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest"

import { ApiClient, BASE, clearIpLimits, db, PASSWORD } from "../support.mts"

const stamp = Date.now()

beforeAll(async () => {
  const health = await fetch(`${BASE}/api/health`).catch(() => null)
  if (!health)
    throw new Error(`No server at ${BASE}. Start one (npm run start) before these tests.`)
  await clearIpLimits()
})

afterAll(async () => {
  await db.$disconnect()
})

const referrer = await db.studentProfile.findFirstOrThrow({
  where: { user: { email: "ishaan.joshi@example.com" } },
  select: { id: true, userId: true, referralCode: true, user: { select: { email: true } } },
})

describe("health", () => {
  test("reports the database as up", async () => {
    const response = await fetch(`${BASE}/api/health`)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: "ok", database: { status: "ok" } })
  })

  test("reports migrations applied and the seeded daily job run", async () => {
    const body = await (await fetch(`${BASE}/api/health`)).json()
    expect(body.migrations).toEqual({ status: "ok" })
    // The seed records yesterday's run at 06:00 IST, so it's "late" after 08:00 IST.
    const sinceLastRun = Date.now() - Date.parse(body.dailyJob.lastRunAt)
    expect(body.dailyJob.status).toBe(sinceLastRun > 26 * 3_600_000 ? "late" : "ok")
    expect(body.release).toHaveProperty("commit")
  })
})

describe("client error reports", () => {
  const send = (body: unknown, origin: string | null = BASE) =>
    fetch(`${BASE}/api/client-errors`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(origin ? { Origin: new URL(origin).origin } : {}),
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  const report = {
    kind: "boundary",
    name: "TypeError",
    message: `integration probe ${stamp}`,
    stack: "TypeError: integration probe\n    at test",
    path: "/student",
  }

  test("accepts a same-origin report", async () => {
    await clearIpLimits()
    expect((await send(report)).status).toBe(204)
  })

  test("refuses other sites and requests without an Origin", async () => {
    expect((await send(report, "https://evil.example")).status).toBe(403)
    expect((await send(report, null)).status).toBe(403)
  })

  test("refuses malformed and oversized bodies", async () => {
    expect((await send("{not json")).status).toBe(400)
    expect((await send({ ...report, kind: "made-up" })).status).toBe(400)
    expect((await send({ ...report, stack: "s".repeat(9_000) })).status).toBe(413)
  })

  test("limits each client to 10 reports a minute", async () => {
    await clearIpLimits()
    const statuses: number[] = []
    for (let i = 0; i < 11; i++) statuses.push((await send(report)).status)
    expect(statuses.slice(0, 10).every((status) => status === 204)).toBe(true)
    expect(statuses[10]).toBe(429)
    await clearIpLimits()
  })
})

describe("sign-up", () => {
  test("with a friend's code creates the account, signs in and records the referral", async () => {
    const client = new ApiClient()
    const email = `api.friend.${stamp}@example.com`
    const result = await client.post("/api/auth/sign-up/email", {
      name: "Api Friend",
      email,
      password: PASSWORD,
      referralCode: referrer.referralCode.toLowerCase(),
    })
    expect(result.status).toBe(200)
    expect([...client.jar.keys()].some((name) => name.includes("session"))).toBe(true)

    const user = await db.user.findUniqueOrThrow({
      where: { email },
      select: {
        role: true,
        emailVerified: true,
        studentProfile: { select: { id: true, referralCode: true } },
      },
    })
    expect(user).toMatchObject({ role: "STUDENT", emailVerified: false })
    expect(user.studentProfile?.referralCode).toMatch(/^API[0-9A-HJKMNP-TV-Z]{4}$/)
    const referral = await db.referral.findUnique({
      where: { refereeId: user.studentProfile!.id },
      select: { referrerId: true, status: true, id: true },
    })
    expect(referral).toMatchObject({ referrerId: referrer.id, status: "PENDING" })
    const joined = await db.notification.findFirst({
      where: { userId: referrer.userId, dedupeKey: `referral-joined:${referral!.id}` },
    })
    expect(joined?.title).toBe("Api joined with your code")
  })

  test("with a code nobody has is refused, and no account is made", async () => {
    const client = new ApiClient()
    const email = `api.badcode.${stamp}@example.com`
    const result = await client.post("/api/auth/sign-up/email", {
      name: "Bad Code",
      email,
      password: PASSWORD,
      referralCode: "NOBODY2222",
    })
    expect(result.status).toBe(400)
    expect(result.body.code).toBe("INVALID_REFERRAL_CODE")
    expect(await db.user.count({ where: { email } })).toBe(0)
  })

  test("with your own code from another address of your mailbox is refused", async () => {
    const [local, domain] = referrer.user.email.split("@")
    const client = new ApiClient()
    const result = await client.post("/api/auth/sign-up/email", {
      name: "Same Person",
      email: `${local}+alt.${stamp}@${domain}`,
      password: PASSWORD,
      referralCode: referrer.referralCode,
    })
    expect(result.status).toBe(400)
    expect(result.body.code).toBe("INVALID_REFERRAL_CODE")
  })

  test("with an email that's already registered doesn't create a second account", async () => {
    const result = await new ApiClient().post("/api/auth/sign-up/email", {
      name: "Copy",
      email: referrer.user.email,
      password: PASSWORD,
    })
    expect(result.status).not.toBe(200)
    expect(await db.user.count({ where: { email: referrer.user.email } })).toBe(1)
  })

  test("with a short password is refused", async () => {
    const email = `api.short.${stamp}@example.com`
    const result = await new ApiClient().post("/api/auth/sign-up/email", {
      name: "Short Password",
      email,
      password: "short",
    })
    expect(result.status).toBe(400)
    expect(await db.user.count({ where: { email } })).toBe(0)
  })
})

describe("sign-in", () => {
  test("with the right password starts a session", async () => {
    await clearIpLimits()
    const client = new ApiClient()
    const result = await client.post("/api/auth/sign-in/email", {
      email: referrer.user.email,
      password: PASSWORD,
    })
    expect(result.status).toBe(200)
    expect([...client.jar.keys()].some((name) => name.includes("session"))).toBe(true)
  })

  test("with a wrong password is refused without saying which part was wrong", async () => {
    await clearIpLimits()
    const wrong = await new ApiClient().post("/api/auth/sign-in/email", {
      email: referrer.user.email,
      password: "not-the-password",
    })
    const unknown = await new ApiClient().post("/api/auth/sign-in/email", {
      email: `nobody.${stamp}@example.com`,
      password: "not-the-password",
    })
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(wrong.body.message).toBe(unknown.body.message)
  })
})

describe("referral link /r/{code}", () => {
  const open = (code: string) =>
    fetch(`${BASE}/r/${code}`, {
      redirect: "manual",
      headers: { "x-forwarded-for": `203.0.113.${(stamp % 200) + 20}` },
    })

  test("a known code opens sign-up with the code and remembers it for 30 days", async () => {
    const response = await open(referrer.referralCode.toLowerCase())
    expect(response.status).toBe(307)
    expect(
      new URL(response.headers.get("location")!).pathname +
        new URL(response.headers.get("location")!).search,
    ).toBe(`/signup?ref=${referrer.referralCode}`)
    const cookie = response.headers.getSetCookie().find((value) => value.startsWith("cr_ref="))
    expect(cookie).toContain(`cr_ref=${referrer.referralCode}`)
    expect(cookie).toMatch(/Max-Age=2592000/i)
  })

  test("a link with broken percent-encoding is a bad request (answered by the proxy)", async () => {
    const response = await open("%E0%A4")
    expect(response.status).toBe(400)
    expect(response.headers.getSetCookie().some((value) => value.startsWith("cr_ref="))).toBe(false)
  })

  test.each(["NOBODY2222", "not-a-code", "AARAV%20"])("%s just opens sign-up", async (code) => {
    const response = await open(code)
    expect(response.status).toBe(307)
    expect(new URL(response.headers.get("location")!).pathname).toBe("/signup")
    expect(new URL(response.headers.get("location")!).search).toBe("")
    expect(response.headers.getSetCookie().some((value) => value.startsWith("cr_ref="))).toBe(false)
  })
})

describe("notifications API", () => {
  test("needs a session", async () => {
    expect((await fetch(`${BASE}/api/notifications`)).status).toBe(401)
    expect((await fetch(`${BASE}/api/notifications/unread`)).status).toBe(401)
  })

  test("returns the signed-in student's latest notifications and unread count", async () => {
    await clearIpLimits()
    const client = new ApiClient()
    await client.post("/api/auth/sign-in/email", { email: referrer.user.email, password: PASSWORD })
    const cookie = [...client.jar].map(([k, v]) => `${k}=${v}`).join("; ")
    const list = await fetch(`${BASE}/api/notifications`, { headers: { cookie } })
    expect(list.status).toBe(200)
    const body = (await list.json()) as { items: { title: string }[]; unread: number }
    expect(body.items.length).toBeGreaterThan(0)
    expect(body.items.length).toBeLessThanOrEqual(8)
    const unread = await fetch(`${BASE}/api/notifications/unread`, { headers: { cookie } })
    expect(unread.headers.get("cache-control")).toContain("no-store")
    const count = await db.notification.count({ where: { userId: referrer.userId, readAt: null } })
    expect(await unread.json()).toEqual({ unread: count })
    expect(body.unread).toBe(count)
  })
})

describe("scheduled job endpoint", () => {
  test("refuses a call without the cron secret", async () => {
    const response = await fetch(`${BASE}/api/jobs/expire-coupons`, {
      headers: { authorization: "Bearer wrong" },
    })
    expect([401, 503]).toContain(response.status)
  })

  test.runIf(Boolean(process.env.CRON_SECRET))("runs with it", async () => {
    const response = await fetch(`${BASE}/api/jobs/expire-coupons`, {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    })
    expect(response.status).toBe(200)
  })
})
