/**
 * No sign-in state may bounce between the login page and the guards. Follows each
 * redirect chain hop by hop (HTTP only). Guards that run inside a page redirect in the
 * stream, so those are checked in a browser by tests/auth/browser-loops.mts.
 * Run against a server on freshly seeded data.
 */
import { hashPassword } from "better-auth/crypto"

import { BASE, check, clearIpLimits, db, finish, PASSWORD } from "../support.mts"

const MAX_HOPS = 6
let ipCounter = 40

class Client {
  jar = new Map<string, string>()
  constructor(public ip = `203.0.113.${ipCounter++}`) {}

  async hop(path: string, init: { method?: string; body?: unknown } = {}) {
    const headers = new Headers({ "x-forwarded-for": this.ip })
    const method = init.method ?? (init.body === undefined ? "GET" : "POST")
    if (method !== "GET") headers.set("origin", BASE)
    if (init.body !== undefined) headers.set("content-type", "application/json")
    if (this.jar.size) headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "))
    const response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      redirect: "manual",
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";")
      const index = pair!.indexOf("=")
      const name = pair!.slice(0, index).trim()
      const value = pair!.slice(index + 1)
      if (!value || /max-age=0|expires=thu, 01 jan 1970/i.test(cookie)) this.jar.delete(name)
      else this.jar.set(name, value)
    }
    return response
  }

  /**
   * Follows redirects to the end. A path may repeat when the hop in between changed the
   * cookies (signing out, then the login page); it's a loop only when the same path
   * repeats with the cookies unchanged.
   */
  async follow(path: string) {
    const chain: string[] = [path]
    const seen = new Map<string, string>()
    let current = path
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const cookies = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ")
      if (seen.get(current) === cookies)
        return { settled: false, status: 0, chain, final: current, loop: true }
      seen.set(current, cookies)
      const response = await this.hop(current)
      if (response.status < 300 || response.status >= 400) {
        return { settled: true, status: response.status, chain, final: current, loop: false }
      }
      const next = new URL(response.headers.get("location") ?? "", BASE)
      current = `${next.pathname}${next.search}`
      chain.push(current)
    }
    return { settled: false, status: 0, chain, final: current, loop: true }
  }

  async signIn(email: string) {
    await clearIpLimits()
    return this.hop("/api/auth/sign-in/email", { body: { email, password: PASSWORD } })
  }
}

// --- Signed out ----------------------------------------------------------------
const guest = new Client()
const loginPage = await guest.follow("/login")
check(
  "signed out: /login shows the page",
  loginPage.settled && loginPage.status === 200 && loginPage.chain.length === 1,
  loginPage,
)
for (const path of ["/student", "/class", "/admin", "/student/notifications/settings"]) {
  const result = await guest.follow(path)
  check(
    `signed out: ${path} settles on the login page`,
    result.settled && result.status === 200 && result.final.startsWith("/login?next="),
    result,
  )
}
const continueGuest = await guest.follow("/auth/continue")
check(
  "signed out: /auth/continue settles on the login page",
  continueGuest.settled && continueGuest.final.startsWith("/login"),
  continueGuest,
)

// --- A student -------------------------------------------------------------------
const aarav = await db.user.findUniqueOrThrow({ where: { email: "aarav.kulkarni@example.com" } })
const student = new Client()
check("student signs in", (await student.signIn(aarav.email)).status === 200)
const home = await student.follow("/student")
check(
  "student: /student opens",
  home.settled && home.status === 200 && home.chain.length === 1,
  home,
)
const backToLogin = await student.follow("/login")
check(
  "student: /login sends them to their dashboard, in two hops",
  backToLogin.settled &&
    backToLogin.status === 200 &&
    backToLogin.final === "/student" &&
    backToLogin.chain.length === 3,
  backToLogin,
)
const wrongArea = await student.follow("/class")
check(
  "student: /class settles on their own dashboard",
  wrongArea.settled && wrongArea.final === "/student",
  wrongArea,
)
const adminArea = await student.follow("/admin/emails")
check(
  "student: an admin page settles on their own dashboard",
  adminArea.settled && adminArea.final === "/student",
  adminArea,
)
const deepNext = await student.follow("/login?next=%2Fstudent%2Fwallet")
check(
  "student: /login?next= returns them to that page",
  deepNext.settled && deepNext.final === "/student/wallet",
  deepNext,
)
const foreignNext = await student.follow("/login?next=https%3A%2F%2Fevil.example%2Fx")
check(
  "student: a next pointing off-site is dropped",
  foreignNext.settled && foreignNext.final === "/student",
  foreignNext,
)

const stale = new Client()
await stale.signIn(aarav.email)
await db.session.deleteMany({ where: { userId: aarav.id } })
const staleArea = await stale.follow("/student")
check(
  "a session that no longer exists: no redirect loop",
  staleArea.settled && !staleArea.loop,
  staleArea,
)
const staleLogin = await stale.follow("/login")
check(
  "…and /login clears the cookies once and stays on /login",
  staleLogin.settled &&
    !staleLogin.loop &&
    staleLogin.final === "/login" &&
    staleLogin.chain.length <= 3,
  staleLogin,
)
check(
  "…and the stale cookies were cleared",
  ![...stale.jar.keys()].some((name) => name.includes("session_token")),
  [...stale.jar.keys()],
)

// --- Class staff whose class is suspended -------------------------------------------
const owner = await db.user.findFirstOrThrow({
  where: { partner: { slug: "shikhar-foundation-classes" }, partnerRole: "OWNER" },
  select: { email: true, partnerId: true },
})
const classClient = new Client()
await classClient.signIn(owner.email)
const classHome = await classClient.follow("/class")
check("class staff: /class opens", classHome.settled && classHome.status === 200, classHome)
await db.classPartner.update({ where: { id: owner.partnerId! }, data: { status: "SUSPENDED" } })
const suspended = await classClient.follow("/class")
check("a suspended class: no redirect loop", suspended.settled && !suspended.loop, suspended)
const suspendedLogin = await classClient.follow("/login")
check(
  "…and /login signs them out once, with the reason",
  suspendedLogin.settled &&
    !suspendedLogin.loop &&
    suspendedLogin.final.includes("error=class_suspended") &&
    suspendedLogin.chain.length <= 3,
  suspendedLogin,
)
await db.classPartner.update({ where: { id: owner.partnerId! }, data: { status: "ACTIVE" } })

// --- An admin: before 2FA, after 2FA, and after 8 hours -------------------------------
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
await adminClient.signIn(admin.email)
const setup = await adminClient.follow("/admin/security")
check(
  "admin without 2FA: the setup page opens",
  setup.settled && setup.status === 200 && setup.chain.length === 1,
  setup,
)
for (const path of ["/admin", "/admin/emails", "/admin/audit"]) {
  const result = await adminClient.follow(path)
  check(
    `admin without 2FA: ${path} settles on the setup page`,
    result.settled && result.status === 200 && result.final === "/admin/security",
    result,
  )
}
const adminLogin = await adminClient.follow("/login")
check(
  "admin without 2FA: /login settles on the setup page",
  adminLogin.settled && adminLogin.final === "/admin/security",
  adminLogin,
)
await db.user.update({ where: { id: admin.id }, data: { twoFactorEnabled: true } })
const withTwoFactor = await adminClient.follow("/admin/emails")
check(
  "admin after 2FA is switched on behind the cookie cache: no redirect loop",
  withTwoFactor.settled && !withTwoFactor.loop,
  withTwoFactor,
)
await db.session.updateMany({
  where: { userId: admin.id },
  data: { createdAt: new Date(Date.now() - 9 * 60 * 60 * 1000) },
})
const expired = await adminClient.follow("/admin/emails")
check(
  "an admin session over 8 hours old: no redirect loop",
  expired.settled && !expired.loop,
  expired,
)
const expiredLogin = await adminClient.follow("/login")
check(
  "…and /login signs them out once, with the reason",
  expiredLogin.settled &&
    !expiredLogin.loop &&
    expiredLogin.final.includes("error=admin_reauth") &&
    expiredLogin.chain.length <= 3,
  expiredLogin,
)

// --- Public paths the proxy looks at ---------------------------------------------------
const referralCode = (await db.studentProfile.findUniqueOrThrow({ where: { userId: aarav.id } }))
  .referralCode
await db.$executeRaw`DELETE FROM rate_limits WHERE key LIKE 'ip:referral-link:%'`
const share = await new Client().follow(`/r/${referralCode}`)
check(
  "a share link settles on sign-up",
  share.settled && share.status === 200 && share.final.startsWith("/signup"),
  share,
)
const activeClass = await db.classPartner.findFirstOrThrow({
  where: { status: "ACTIVE" },
  select: { slug: true },
})
for (const path of [
  "/",
  "/classes",
  `/classes/${activeClass.slug}`,
  "/verify-coupon",
  "/signup",
  "/forgot-password",
]) {
  const result = await new Client().follow(path)
  check(
    `public: ${path} opens directly`,
    result.settled && result.status === 200 && result.chain.length === 1,
    result,
  )
}

await clearIpLimits()
finish()
