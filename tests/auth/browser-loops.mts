/**
 * In a real browser, every sign-in state settles on one page with no storm of reloads.
 * Guards redirect inside the stream (Partial Prerendering), so only a browser sees where
 * a person ends up. Run on freshly seeded data.
 */
import { hashPassword } from "better-auth/crypto"
import puppeteer, { type BrowserContext, type Page } from "puppeteer-core"

import { BASE, check, clearIpLimits, db, EDGE, finish, PASSWORD, sleep, totp } from "../support.mts"

/** How long a page must stay put to count as settled. */
const QUIET_MS = 6_000

type Tracked = Page & { trail: string[]; documents: number; reloadRequests: number }

async function newPage(context: BrowserContext): Promise<Tracked> {
  const page = (await context.newPage()) as Tracked
  page.trail = []
  page.documents = 0
  page.reloadRequests = 0
  await page.setViewport({ width: 1280, height: 900 })
  page.setDefaultNavigationTimeout(120_000)
  page.on("request", (request) => {
    if (request.resourceType() === "document") page.documents++
  })
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame())
      page.trail.push(new URL(frame.url()).pathname + new URL(frame.url()).search)
  })
  const client = await page.createCDPSession()
  await client.send("Network.enable")
  client.on("Network.webSocketFrameReceived", (event) => {
    if (String(event.response.payloadData).includes("reloadPage")) page.reloadRequests++
  })
  return page
}

async function settle(page: Tracked, path: string) {
  page.trail = []
  page.documents = 0
  page.reloadRequests = 0
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2" }).catch(() => {})
  let url = page.url()
  let stableFor = 0
  while (stableFor < QUIET_MS) {
    await sleep(1_000)
    if (page.url() === url) stableFor += 1_000
    else {
      url = page.url()
      stableFor = 0
    }
  }
  const final = new URL(page.url())
  return {
    final: `${final.pathname}${final.search}`,
    navigations: page.trail.length,
    documents: page.documents,
    reloads: page.reloadRequests,
  }
}

async function login(context: BrowserContext, email: string) {
  await clearIpLimits()
  const page = await newPage(context)
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle2" })
  await page.type('input[name="email"]', email)
  await page.type('input[name="password"]', PASSWORD)
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle2" }),
    page.$eval('button[type="submit"]', (el) => (el as HTMLButtonElement).click()),
  ])
  return page
}

await clearIpLimits()
const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--no-first-run"],
})
try {
  // --- The original symptom: sitting on /login signed out -------------------------
  const guestContext = await browser.createBrowserContext()
  const guest = await newPage(guestContext)
  const loginIdle = await settle(guest, "/login")
  check(
    "signed out: /login loads once and stays put",
    loginIdle.final === "/login" &&
      loginIdle.documents === 1 &&
      loginIdle.reloads === 0 &&
      loginIdle.navigations <= 2,
    loginIdle,
  )
  await settle(guest, "/login")
  await sleep(14_000)
  check(
    "…and is still on /login 20 seconds later, with no extra page loads",
    new URL(guest.url()).pathname === "/login" &&
      guest.documents === 1 &&
      guest.reloadRequests === 0,
    { documents: guest.documents, reloads: guest.reloadRequests, url: guest.url() },
  )
  const signedOutArea = await settle(guest, "/student")
  check(
    "signed out: a student page settles on the login page",
    signedOutArea.final.startsWith("/login") && signedOutArea.documents <= 2,
    signedOutArea,
  )
  await guestContext.close()

  // --- A signed-in student --------------------------------------------------------
  const aarav = await db.user.findUniqueOrThrow({ where: { email: "aarav.kulkarni@example.com" } })
  const studentContext = await browser.createBrowserContext()
  const studentPage = await login(studentContext, aarav.email)
  const dashboard = await settle(studentPage, "/student")
  check(
    "student: the dashboard stays put",
    dashboard.final === "/student" && dashboard.reloads === 0,
    dashboard,
  )
  const loginWhileSignedIn = await settle(studentPage, "/login")
  check(
    "student: /login lands on the dashboard and stops there",
    loginWhileSignedIn.final === "/student" && loginWhileSignedIn.navigations <= 4,
    loginWhileSignedIn,
  )
  const wrongArea = await settle(studentPage, "/class")
  check("student: a class page lands on their dashboard", wrongArea.final === "/student", wrongArea)
  await db.session.deleteMany({ where: { userId: aarav.id } })
  const revokedArea = await settle(studentPage, "/student")
  check(
    "a revoked session: the student page settles on the login page",
    revokedArea.final.startsWith("/login") && revokedArea.documents <= 3,
    revokedArea,
  )
  const revokedLogin = await settle(studentPage, "/login")
  check(
    "…and /login then stays put (no bouncing with /auth/continue)",
    revokedLogin.final === "/login" &&
      revokedLogin.documents === 1 &&
      revokedLogin.navigations <= 2,
    revokedLogin,
  )
  await studentContext.close()

  // --- Class staff whose class is suspended mid-session ------------------------------
  const owner = await db.user.findFirstOrThrow({
    where: { partner: { slug: "shikhar-foundation-classes" }, partnerRole: "OWNER" },
    select: { email: true, partnerId: true },
  })
  const classContext = await browser.createBrowserContext()
  const classPage = await login(classContext, owner.email)
  check(
    "class staff: the inbox opens",
    new URL(classPage.url()).pathname === "/class",
    classPage.url(),
  )
  await db.classPartner.update({ where: { id: owner.partnerId! }, data: { status: "SUSPENDED" } })
  const suspended = await settle(classPage, "/class")
  check(
    "a suspended class: settles on the login page with the reason",
    suspended.final.includes("error=class_suspended") && suspended.documents <= 3,
    suspended,
  )
  const suspendedLogin = await settle(classPage, "/login")
  check(
    "…and /login then stays put",
    suspendedLogin.final.startsWith("/login") && suspendedLogin.documents === 1,
    suspendedLogin,
  )
  await db.classPartner.update({ where: { id: owner.partnerId! }, data: { status: "ACTIVE" } })
  await classContext.close()

  // --- An admin: before 2FA, turning it on from the page, after 8 hours -----------------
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

  const adminContext = await browser.createBrowserContext()
  const adminPage = await login(adminContext, admin.email)
  const setup = await settle(adminPage, "/admin/security")
  check(
    "admin without 2FA: the setup page stays put",
    setup.final === "/admin/security" && setup.reloads === 0,
    setup,
  )
  const blocked = await settle(adminPage, "/admin/emails")
  check(
    "admin without 2FA: another admin page settles on the setup page",
    blocked.final === "/admin/security" && blocked.documents <= 3,
    blocked,
  )
  const adminLogin = await settle(adminPage, "/login")
  check(
    "admin without 2FA: /login settles on the setup page",
    adminLogin.final === "/admin/security",
    adminLogin,
  )

  await adminPage.goto(`${BASE}/admin/security`, { waitUntil: "networkidle2" })
  await adminPage.waitForSelector('input[name="password"]')
  // The stored secret is encrypted; take it from the enable response, as the QR code does.
  const enableResponse = adminPage.waitForResponse((r) => r.url().includes("/two-factor/enable"))
  await adminPage.type('input[name="password"]', PASSWORD)
  await adminPage.$eval('form button[type="submit"]', (el) => (el as HTMLButtonElement).click())
  const { totpURI } = (await (await enableResponse).json()) as { totpURI: string }
  const secret = new URL(totpURI).searchParams.get("secret")!
  await adminPage.waitForSelector('input[name="code"]', { timeout: 60_000 })
  await adminPage.type('input[name="code"]', totp(secret))
  await adminPage.$eval('form button[type="submit"]', (el) => (el as HTMLButtonElement).click())
  let enabledNow = false
  for (let i = 0; i < 30 && !enabledNow; i++) {
    await sleep(1_000)
    enabledNow = (await db.user.findUniqueOrThrow({ where: { id: admin.id } })).twoFactorEnabled
  }
  check("admin turns 2FA on from the page", enabledNow)
  const afterSetup = await settle(adminPage, "/admin/emails")
  check(
    "…and can then open admin pages, with no bouncing back to setup",
    afterSetup.final === "/admin/emails" && afterSetup.documents <= 2,
    afterSetup,
  )

  await db.session.updateMany({
    where: { userId: admin.id },
    data: { createdAt: new Date(Date.now() - 9 * 60 * 60 * 1000) },
  })
  const expired = await settle(adminPage, "/admin/emails")
  check(
    "an admin session over 8 hours old: settles on the login page with the reason",
    expired.final.includes("error=admin_reauth") && expired.documents <= 4,
    expired,
  )
  const expiredLogin = await settle(adminPage, "/login")
  check(
    "…and /login then stays put",
    expiredLogin.final.startsWith("/login") && expiredLogin.documents === 1,
    expiredLogin,
  )
  await adminContext.close()
} finally {
  await browser.close()
}

await clearIpLimits()
finish()
