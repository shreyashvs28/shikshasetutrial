/**
 * Shared helpers for the test suites in tests/. Each suite runs against a server
 * (TEST_BASE, default http://localhost:3000) on freshly seeded data:
 *
 *   npm run db:seed   (with SEED_DEMO_PASSWORD=ClassRefer-demo-2026 SEED_ALLOW_WIPE=1)
 *   npx tsx --conditions=react-server tests/<suite>.mts
 */
import { createHmac } from "node:crypto"

import nextEnv from "@next/env"

nextEnv.loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error })

export const BASE = process.env.TEST_BASE ?? "http://localhost:3000"
export const PASSWORD = "ClassRefer-demo-2026"
export const EDGE =
  process.env.TEST_BROWSER ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"

export const { db } = await import("../src/server/db/index.ts")

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Better Auth's per-IP counters (the per-email ones are kept). */
export const clearIpLimits = () =>
  db.$executeRaw`DELETE FROM rate_limits WHERE key NOT LIKE 'email:%'`

let passed = 0
let failed = 0
export function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++
  else failed++
  console.log(
    `${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` :: ${JSON.stringify(detail)?.slice(0, 600)}`}`,
  )
}
/** Prints the totals and exits with 1 when anything failed. */
export function finish(): never {
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed > 0 ? 1 : 0)
}

/** The current 6-digit code for a base32 TOTP secret. */
export function totp(secret: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  let bits = ""
  for (const char of secret.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0")
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const hmac = createHmac("sha1", key).update(counter).digest()
  const offset = hmac[hmac.length - 1]! & 0x0f
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0")
}

/** A cookie jar over fetch, for signing in through the auth API. */
export class ApiClient {
  jar = new Map<string, string>()
  constructor(public ip = `198.51.100.${Math.floor(Math.random() * 200) + 20}`) {}

  async post(path: string, body: unknown) {
    const response = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE,
        "x-forwarded-for": this.ip,
        cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "),
      },
      body: JSON.stringify(body),
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";")
      const index = pair!.indexOf("=")
      const name = pair!.slice(0, index).trim()
      const value = pair!.slice(index + 1)
      if (!value || /max-age=0/i.test(cookie)) this.jar.delete(name)
      else this.jar.set(name, value)
    }
    const text = await response.text()
    try {
      return { status: response.status, body: JSON.parse(text) as Record<string, unknown> }
    } catch {
      return { status: response.status, body: { text } as Record<string, unknown> }
    }
  }

  /** Cookies in the shape puppeteer's `page.setCookie` / `browser.setCookie` take. */
  cookies() {
    const url = new URL(BASE)
    return [...this.jar].map(([name, value]) => ({
      name,
      value,
      domain: url.hostname,
      path: "/",
      httpOnly: true,
      secure: url.protocol === "https:",
      sameSite: "Lax" as const,
    }))
  }
}

/** Signs a seeded student or class account in through the API. */
export async function signedIn(email: string) {
  await clearIpLimits()
  const client = new ApiClient()
  const result = await client.post("/api/auth/sign-in/email", { email, password: PASSWORD })
  if (result.status !== 200) throw new Error(`Sign-in for ${email} failed: ${result.status}`)
  return client
}

/**
 * The seeded admin, signed in with a fresh password and a fresh authenticator (2FA on).
 * Returns the client and the TOTP secret.
 */
export async function signedInAdmin() {
  const { hashPassword } = await import("better-auth/crypto")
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
  await clearIpLimits()
  const client = new ApiClient()
  await client.post("/api/auth/sign-in/email", { email: admin.email, password: PASSWORD })
  const enabled = await client.post("/api/auth/two-factor/enable", { password: PASSWORD })
  const secret = new URL(String(enabled.body.totpURI)).searchParams.get("secret")!
  await clearIpLimits()
  const verified = await client.post("/api/auth/two-factor/verify-totp", { code: totp(secret) })
  if (verified.status !== 200) throw new Error(`Admin 2FA failed: ${verified.status}`)
  return { client, secret, admin }
}
