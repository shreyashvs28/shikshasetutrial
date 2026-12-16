/**
 * Browser checks (Edge headless) for the security work: the public coupon check, CSP
 * violations across the app, framing, the server action origin check, the phone-number
 * limit, and the admin area before and after 2FA. Run on freshly seeded data.
 */
import { hashPassword } from "better-auth/crypto"
import puppeteer, { type BrowserContext, type Page } from "puppeteer-core"

import { BASE, check, clearIpLimits, db, EDGE, finish, PASSWORD, sleep, totp } from "../support.mts"

const { rateLimitKey } = await import("../../src/server/rate-limit.ts")

const errors: string[] = []
const violations: string[] = []

async function newPage(context: BrowserContext, width = 1280, height = 900) {
  const page = await context.newPage()
  await page.setViewport({ width, height })
  page.setDefaultNavigationTimeout(120_000)
  page.setDefaultTimeout(30_000)
  await page.evaluateOnNewDocument(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const list = ((window as unknown as { __csp?: string[] }).__csp ??= [])
      list.push(`${event.effectiveDirective} ${event.blockedURI}`)
    })
  })
  page.on("console", (message) => {
    const text = message.text()
    if (/Content.Security.Policy|Refused to/i.test(text))
      violations.push(`${page.url()} :: ${text}`)
    else if (message.type() === "error" && !text.startsWith("Failed to load resource"))
      errors.push(`${page.url()} :: ${text}`)
  })
  page.on("response", (response) => {
    if (response.status() >= 400 && !response.url().endsWith("/favicon.ico")) {
      errors.push(`${page.url()} :: ${response.status()} ${response.url()}`)
    }
  })
  page.on("pageerror", (error) => errors.push(`${page.url()} :: ${(error as Error).message}`))
  return page
}
async function visit(page: Page, path: string) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2" })
  await sleep(300)
  return page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])
}
const text = (page: Page) => page.evaluate(() => document.body.innerText)
const waitForText = (page: Page, value: string, timeout = 30_000) =>
  page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, value)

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
await db.$executeRaw`DELETE FROM rate_limits WHERE key LIKE 'ip:public-coupon-status:%'`
const coupons = await db.coupon.findMany({
  select: {
    code: true,
    expiresAt: true,
    finalFeePaise: true,
    enrollment: {
      select: {
        status: true,
        partner: { select: { name: true } },
        course: { select: { title: true } },
        student: { select: { user: { select: { name: true } } } },
      },
    },
  },
})
const now = new Date()
const paid = coupons.find((coupon) => coupon.enrollment.status === "FEE_PAID")!
const issued = coupons.find(
  (coupon) => coupon.enrollment.status === "COUPON_ISSUED" && coupon.expiresAt > now,
)!
const activeClass = await db.classPartner.findFirstOrThrow({
  where: { status: "ACTIVE" },
  select: { slug: true },
})

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--no-first-run"],
})
try {
  // --- Public coupon check -------------------------------------------------
  const publicContext = await browser.createBrowserContext()
  const pub = await newPage(publicContext)
  const actionRequests: { id: string; body: string; headers: Record<string, string> }[] = []
  pub.on("request", (request) => {
    const id = request.headers()["next-action"]
    if (id && request.method() === "POST")
      actionRequests.push({ id, body: request.postData() ?? "", headers: request.headers() })
  })
  await visit(pub, "/verify-coupon")
  check(
    "public page: heading and form",
    (await text(pub)).includes("Check a coupon") && (await pub.$('input[name="code"]')) !== null,
  )
  check(
    "public page: linked from the footer",
    await pub.$$eval("footer a", (as) =>
      as.some((a) => a.getAttribute("href") === "/verify-coupon"),
    ),
  )

  async function checkCode(page: Page, code: string, expectInvalid = false) {
    await page.$eval('input[name="code"]', (el) => {
      const input = el as HTMLInputElement
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await page.type('input[name="code"]', code)
    const before = await page.evaluate(
      () => document.querySelector("[data-coupon-result-region]")?.textContent ?? "",
    )
    await page.$eval("form[data-public-coupon-form] button[type=submit]", (el) =>
      (el as HTMLButtonElement).click(),
    )
    await page.waitForFunction(
      (old, invalidExpected) => {
        if (invalidExpected) return document.body.innerText.includes("Coupon codes look like")
        const current = document.querySelector("[data-coupon-result-region]")?.textContent ?? ""
        return current !== "" && current !== old
      },
      { timeout: 30_000 },
      before,
      expectInvalid,
    )
    await sleep(400)
    return page.evaluate(
      () => document.querySelector("[data-coupon-result-region]")?.textContent ?? "",
    )
  }

  const paidResult = await checkCode(pub, paid.code)
  check(
    "fee-paid code: shown as used",
    paidResult.includes("Used") && paidResult.includes("Fee paid"),
    paidResult,
  )
  check(
    "fee-paid code: nothing about the student, class, course or fee",
    ![
      paid.enrollment.student.user.name,
      paid.enrollment.partner.name,
      paid.enrollment.course.title,
      String(paid.finalFeePaise / 100),
    ].some((part) => paidResult.includes(part)),
    paidResult,
  )
  check("the code isn't put in the address bar", new URL(pub.url()).search === "", pub.url())
  const issuedResult = await checkCode(pub, issued.code.toLowerCase().replace(/-/g, " "))
  check(
    "issued code typed loosely (lowercase, spaces): valid",
    issuedResult.includes("Valid and not used yet") && issuedResult.includes(issued.code),
    issuedResult,
  )
  const unknownResult = await checkCode(pub, "CR-00000-00000")
  check(
    "unknown code: says no coupon has it",
    unknownResult.includes("No coupon has this code"),
    unknownResult,
  )
  await checkCode(pub, "hello", true)
  check(
    "not a code: field error, nothing looked up",
    (await text(pub)).includes("Coupon codes look like"),
  )

  const sample = actionRequests.find((request) => request.body.includes(paid.code))
  check("the check is a POST server action", sample !== undefined, actionRequests.length)
  if (sample) {
    const replay = async (origin: string) => {
      const response = await fetch(`${BASE}/verify-coupon`, {
        method: "POST",
        headers: {
          "next-action": sample.id,
          "content-type": sample.headers["content-type"]!,
          accept: "text/x-component",
          origin,
          "x-forwarded-for": "198.51.100.77",
        },
        body: sample.body,
      })
      return { status: response.status, body: await response.text() }
    }
    const same = await replay(BASE)
    check(
      "replayed from this site: answers (sanity check)",
      same.status === 200 && same.body.includes("FEE_PAID"),
      same.status,
    )
    const foreign = await replay("https://evil.example")
    check(
      "replayed from another site: refused, no answer",
      foreign.status >= 400 && !foreign.body.includes("FEE_PAID"),
      foreign.status,
    )
  }

  const [limitRow] = await db.$queryRaw<{ key: string }[]>`
    SELECT key FROM rate_limits WHERE key LIKE 'ip:public-coupon-status:0:%' ORDER BY last_request DESC LIMIT 1`
  check(
    "checks are counted per visitor (hashed IP)",
    limitRow !== undefined && /:[0-9a-f]{64}$/.test(limitRow.key),
    limitRow,
  )
  await db.$executeRaw`UPDATE rate_limits SET count = 10 WHERE key LIKE 'ip:public-coupon-status:0:%'`
  const limitedResult = await checkCode(pub, paid.code)
  check(
    "over the limit: 'Too many checks', no status shown",
    limitedResult.includes("Too many checks") && !limitedResult.includes("Fee paid"),
    limitedResult,
  )
  await db.$executeRaw`DELETE FROM rate_limits WHERE key LIKE 'ip:public-coupon-status:%'`

  // Without JavaScript: a notice instead of a form that can't answer.
  const nojs = await newPage(publicContext, 390, 844)
  await nojs.setJavaScriptEnabled(false)
  await nojs.goto(`${BASE}/verify-coupon`, { waitUntil: "networkidle2" })
  check(
    "with JavaScript on: no notice, form shown",
    !(await text(pub)).includes("Turn on JavaScript") &&
      (await pub.$eval(
        "form[data-public-coupon-form]",
        (form) => getComputedStyle(form).display !== "none",
      )),
  )
  check(
    "without JavaScript: the page says to turn it on",
    (await text(nojs)).includes("Turn on JavaScript to check a coupon"),
  )
  check(
    "without JavaScript: the form is hidden",
    await nojs.$eval(
      "form[data-public-coupon-form]",
      (form) => getComputedStyle(form).display === "none",
    ),
  )
  check(
    "phone width: the page fits",
    await nojs.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  )

  // Framing is refused.
  const framer = await newPage(publicContext)
  await framer.setContent(`<iframe id="f" src="${BASE}/login" width="600" height="400"></iframe>`)
  await sleep(4000)
  const child = framer.frames().find((frame) => frame !== framer.mainFrame())
  const framedLogin = await child?.$('input[name="password"]').catch(() => null)
  check(
    "another site can't frame the app (clickjacking)",
    !framedLogin && !(child?.url() ?? "").startsWith(BASE),
    child?.url(),
  )

  for (const path of [
    "/",
    "/classes",
    `/classes/${activeClass.slug}`,
    "/login",
    "/signup",
    "/forgot-password",
    "/unsubscribe?t=x",
    "/verify-coupon",
  ]) {
    const found = await visit(pub, path)
    check(`no CSP violations: ${path}`, found.length === 0, found)
  }
  await publicContext.close()

  // --- Student pages and the phone-number limit ------------------------------
  const aarav = await db.user.findUniqueOrThrow({ where: { email: "aarav.kulkarni@example.com" } })
  const sctx = await browser.createBrowserContext()
  const spage = await login(sctx, aarav.email)
  const aaravCoupon = await db.enrollment.findFirstOrThrow({
    where: { student: { userId: aarav.id } },
    select: { id: true },
  })
  for (const path of [
    "/student",
    "/student/coupons",
    `/student/coupons/${aaravCoupon.id}`,
    "/student/referrals",
    "/student/wallet",
    "/student/notifications/settings",
  ]) {
    const found = await visit(spage, path)
    check(`no CSP violations: ${path.replace(aaravCoupon.id, "[id]")}`, found.length === 0, found)
  }
  let panelOpen = false
  for (let attempt = 0; attempt < 3 && !panelOpen; attempt++) {
    await spage.$eval('button[aria-label^="Notifications"]', (el) =>
      (el as HTMLButtonElement).click(),
    )
    panelOpen = await spage
      .waitForFunction(() => document.querySelectorAll('[role="dialog"] li').length > 0, {
        timeout: 8_000,
      })
      .then(() => true)
      .catch(() => false)
  }
  check("the bell panel works under the CSP", panelOpen)
  await sctx.close()

  const kavya = await db.user.findUniqueOrThrow({
    where: { email: "kavya.rao@example.com" },
    include: { studentProfile: true },
  })
  const course = await db.course.findFirstOrThrow({
    where: {
      isActive: true,
      partner: { status: "ACTIVE" },
      enrollments: { none: { studentId: kavya.studentProfile!.id } },
    },
    select: { slug: true, partner: { select: { slug: true } } },
  })
  const originalPhone = kavya.studentProfile!.phone
  await db.studentProfile.update({ where: { id: kavya.studentProfile!.id }, data: { phone: null } })
  const kctx = await browser.createBrowserContext()
  const kpage = await login(kctx, kavya.email)
  await db.$executeRaw`
    INSERT INTO rate_limits (id, key, count, last_request)
    VALUES (gen_random_uuid()::text, ${rateLimitKey("user:phone-save", kavya.id)}, 10, ${Date.now()})
    ON CONFLICT (key) DO UPDATE SET count = 10, last_request = EXCLUDED.last_request`
  await visit(kpage, `/classes/${course.partner.slug}?course=${course.slug}`)
  await kpage.waitForSelector('input[name="phone"]')
  await kpage.type('input[name="phone"]', "98220 00017")
  await kpage.$$eval("form button[type='submit']", (buttons) =>
    (
      buttons.find((button) => button.textContent?.includes("Get my coupon")) as
        HTMLButtonElement | undefined
    )?.click(),
  )
  await waitForText(kpage, "tried a lot of numbers today")
  check(
    "phone number: after 10 tries a day, refused before any lookup",
    (await db.studentProfile.findUniqueOrThrow({ where: { id: kavya.studentProfile!.id } }))
      .phone === null,
  )
  check(
    "…and no coupon was made",
    (await db.enrollment.count({
      where: { studentId: kavya.studentProfile!.id, course: { slug: course.slug } },
    })) === 0,
  )
  await db.studentProfile.update({
    where: { id: kavya.studentProfile!.id },
    data: { phone: originalPhone },
  })
  await db.$executeRaw`DELETE FROM rate_limits WHERE key = ${rateLimitKey("user:phone-save", kavya.id)}`
  await kctx.close()

  // --- Class pages -----------------------------------------------------------
  const owner = await db.user.findFirstOrThrow({
    where: { partner: { slug: "shikhar-foundation-classes" }, partnerRole: "OWNER" },
  })
  const ownCode = await db.coupon.findFirstOrThrow({
    where: { enrollment: { partner: { slug: "shikhar-foundation-classes" } } },
    select: { code: true },
  })
  const cctx = await browser.createBrowserContext()
  const cpage = await login(cctx, owner.email)
  for (const path of [
    "/class",
    "/class/analytics",
    "/class/commission",
    `/class/verify?code=${ownCode.code}`,
    "/class/notifications",
  ]) {
    const found = await visit(cpage, path)
    check(`no CSP violations: ${path.split("?")[0]}`, found.length === 0, found)
  }
  await cctx.close()

  // --- Admin: without 2FA nothing shows; with 2FA everything works -------------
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

  const noTwoFactor = await browser.createBrowserContext()
  const n2 = await login(noTwoFactor, admin.email)
  await waitForText(n2, "authenticator")
  check(
    "admin without 2FA lands on the 2FA setup",
    new URL(n2.url()).pathname === "/admin/security",
    n2.url(),
  )
  await sleep(1500)
  check(
    "admin without 2FA: no notification bell",
    (await n2.$('button[aria-label^="Notifications"]')) === null,
  )
  const badges = await n2.$$eval('nav[aria-label="Sections"] a span', (spans) =>
    spans.map((span) => span.textContent ?? "").filter((t) => /\d/.test(t)),
  )
  check("admin without 2FA: no waiting counts in the menu", badges.length === 0, badges)
  await visit(n2, "/admin/emails")
  check(
    "admin without 2FA: other admin pages go back to the setup",
    new URL(n2.url()).pathname === "/admin/security",
    n2.url(),
  )
  await noTwoFactor.close()

  const jar = new Map<string, string>()
  const api = async (path: string, body: unknown) => {
    const response = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: BASE,
        Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
      },
      body: JSON.stringify(body),
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";")
      const [name, ...rest] = pair!.split("=")
      jar.set(name!.trim(), rest.join("="))
    }
    return response.json() as Promise<Record<string, unknown>>
  }
  await clearIpLimits()
  await api("/api/auth/sign-in/email", { email: admin.email, password: PASSWORD })
  const enabled = await api("/api/auth/two-factor/enable", { password: PASSWORD })
  const secret = new URL(String(enabled.totpURI)).searchParams.get("secret")!
  await api("/api/auth/two-factor/verify-totp", { code: totp(secret) })
  await sleep(31_000) // the next 30-second code, so the sign-in code isn't a replay

  const actx = await browser.createBrowserContext()
  const apage = await login(actx, admin.email)
  await apage.waitForSelector('input[name="code"]')
  await apage.type('input[name="code"]', totp(secret))
  await Promise.all([
    apage.waitForNavigation({ waitUntil: "networkidle2" }),
    apage.$eval('button[type="submit"]', (el) => (el as HTMLButtonElement).click()),
  ])
  check("admin signs in with 2FA", new URL(apage.url()).pathname.startsWith("/admin"), apage.url())
  await apage.waitForSelector('button[aria-label^="Notifications"]')
  await sleep(1000)
  const sidebar = await apage.$$eval('nav[aria-label="Sections"] a', (as) =>
    as.map((a) => a.textContent?.trim()),
  )
  check(
    "admin with 2FA: waiting counts shown",
    sidebar.some((label) => /\d/.test(label ?? "")),
    sidebar,
  )
  for (const path of [
    "/admin",
    "/admin/enrollments",
    "/admin/analytics",
    "/admin/audit",
    "/admin/emails",
    "/admin/emails/templates",
    "/admin/fraud",
    "/admin/payouts",
  ]) {
    const found = await visit(apage, path)
    check(`no CSP violations: ${path}`, found.length === 0, found)
  }
  await visit(apage, "/admin/emails/templates")
  const frame = await apage.$("iframe")
  const inner = await (await frame!.contentFrame())!.evaluate(() => document.body.innerText)
  check(
    "email preview still renders in its sandboxed frame",
    inner.includes("Open your coupon") || inner.includes("Coupon code"),
    inner.slice(0, 120),
  )
  await actx.close()
} finally {
  await browser.close()
}

const unexpected = violations.filter(
  (v) => !(v.startsWith("about:blank") && v.includes("frame-ancestors")),
)
check(
  "the framing block was reported by the browser",
  violations.length - unexpected.length === 1,
  violations,
)
check(
  "no other CSP violations reported in the console",
  unexpected.length === 0,
  unexpected.slice(0, 5),
)
check("no console errors", errors.length === 0, errors.slice(0, 5))
await clearIpLimits()
finish()
