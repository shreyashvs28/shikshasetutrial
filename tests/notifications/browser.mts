/**
 * Browser checks (Edge headless) for notifications: the bell for students, class staff
 * and admins, the notifications pages, email settings, unsubscribe, the admin Emails
 * pages and the Activity tab. Run on freshly seeded data.
 */
import puppeteer, { type BrowserContext, type Page } from "puppeteer-core"

import {
  BASE,
  check,
  clearIpLimits,
  db,
  EDGE,
  finish,
  PASSWORD,
  signedInAdmin,
  sleep,
} from "../support.mts"

const { unsubscribeToken } = await import("../../src/server/notifications/unsubscribe.ts")

const errors: string[] = []
async function newPage(context: BrowserContext, width = 1280, height = 900) {
  const page = await context.newPage()
  await page.setViewport({ width, height })
  page.setDefaultNavigationTimeout(120_000)
  page.setDefaultTimeout(30_000)
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource"))
      errors.push(`${page.url()} :: ${message.text()}`)
  })
  page.on("pageerror", (error) => errors.push(`${page.url()} :: ${(error as Error).message}`))
  return page
}
const text = (page: Page) => page.evaluate(() => document.body.innerText)
const waitForText = (page: Page, value: string, timeout = 30_000) =>
  page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, value)
async function clickText(page: Page, selector: string, label: string) {
  const ok = await page.evaluate(
    (sel, wanted) => {
      const element = [...document.querySelectorAll<HTMLElement>(sel)].find((el) =>
        `${el.textContent ?? ""}|${el.getAttribute("aria-label") ?? ""}`.includes(wanted),
      )
      element?.click()
      return Boolean(element)
    },
    selector,
    label,
  )
  if (!ok) throw new Error(`No ${selector} "${label}" on ${page.url()}`)
}
const bellLabel = (page: Page) =>
  page.$eval('button[aria-label^="Notifications"]', (el) => el.getAttribute("aria-label"))
async function openBell(page: Page) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.$eval('button[aria-label^="Notifications"]', (el) =>
      (el as HTMLButtonElement).click(),
    )
    const open = await page
      .waitForFunction(() => document.querySelectorAll('[role="dialog"] li').length > 0, {
        timeout: 8_000,
      })
      .then(() => true)
      .catch(() => false)
    if (open) return
  }
  throw new Error("The bell panel didn't open")
}
async function login(context: BrowserContext, email: string, width = 1280) {
  await clearIpLimits()
  const page = await newPage(context, width)
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle2" })
  await page.type('input[name="email"]', email)
  await page.type('input[name="password"]', PASSWORD)
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle2" }),
    page.$eval('button[type="submit"]', (el) => (el as HTMLButtonElement).click()),
  ])
  return page
}

const aarav = await db.user.findUniqueOrThrow({ where: { email: "aarav.kulkarni@example.com" } })
const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--no-first-run"],
})
try {
  // --- Student: bell, panel, polling, settings -----------------------------------
  const ctx = await browser.createBrowserContext()
  const page = await login(ctx, aarav.email)
  await page.waitForSelector('button[aria-label^="Notifications"]')
  const unread = await db.notification.count({ where: { userId: aarav.id, readAt: null } })
  check(
    "student header: bell with the unread count",
    (await bellLabel(page)) === (unread > 0 ? `Notifications, ${unread} unread` : "Notifications"),
    { label: await bellLabel(page), unread },
  )
  const navLinks = await page.$$eval('nav[aria-label="Sections"] a', (as) =>
    as.map((a) => a.textContent?.trim()),
  )
  check(
    "no Notifications tab in the nav",
    !navLinks.some((label) => label?.startsWith("Notifications")),
    navLinks,
  )

  await openBell(page)
  const panelItems = await page.$$eval('[role="dialog"] li', (lis) => lis.length)
  check("panel: up to 8 notifications", panelItems >= 1 && panelItems <= 8, panelItems)
  check("panel links to email settings", (await text(page)).includes("Email settings"))
  if (unread > 0) {
    await clickText(page, '[role="dialog"] button', "Mark all as read")
    await page.waitForFunction(
      () =>
        document
          .querySelector('button[aria-label^="Notifications"]')
          ?.getAttribute("aria-label") === "Notifications",
    )
    check(
      "mark all as read: badge gone, all read",
      (await db.notification.count({ where: { userId: aarav.id, readAt: null } })) === 0,
    )
  }
  await page.keyboard.press("Escape")

  const fresh = await db.notification.create({
    data: {
      userId: aarav.id,
      type: "COUPON_STATUS_CHANGED",
      title: "Browser test: a new update",
      body: "Shows up without reloading.",
      href: "/student/coupons",
      dedupeKey: `browser-test:${Date.now()}`,
    },
  })
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await page.waitForFunction(
    () =>
      document.querySelector('button[aria-label^="Notifications"]')?.getAttribute("aria-label") ===
      "Notifications, 1 unread",
    { timeout: 15_000 },
  )
  check("count refreshes when the tab gets focus", true)
  await db.notification.create({
    data: {
      userId: aarav.id,
      type: "COUPON_STATUS_CHANGED",
      title: "Browser test: another",
      body: "Counted on the next page.",
      href: "/student/coupons",
      dedupeKey: `browser-test:${Date.now()}:2`,
    },
  })
  await clickText(page, 'nav[aria-label="Sections"] a', "Coupons")
  await page.waitForFunction(
    () =>
      document.querySelector('button[aria-label^="Notifications"]')?.getAttribute("aria-label") ===
      "Notifications, 2 unread",
    { timeout: 30_000 },
  )
  check("count refreshes on page change", true)

  await openBell(page)
  await waitForText(page, "Browser test: a new update")
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle2" }),
    clickText(page, '[role="dialog"] button[type="submit"]', "Browser test: a new update"),
  ])
  const opened = await db.notification.findUniqueOrThrow({ where: { id: fresh.id } })
  check(
    "opening one from the panel marks it read and goes to it",
    opened.readAt !== null && new URL(page.url()).pathname === "/student/coupons",
    page.url(),
  )
  await page
    .waitForFunction(() => document.querySelector('[role="dialog"]') === null, { timeout: 10_000 })
    .catch(() => {})
  check("panel closed after navigating", (await page.$('[role="dialog"]')) === null)

  await page.goto(`${BASE}/student/notifications`, { waitUntil: "networkidle2" })
  await waitForText(page, "Email settings")
  check("notifications page has an Email settings button", true)
  await page.goto(`${BASE}/student/notifications/settings`, { waitUntil: "networkidle2" })
  await page.waitForSelector('input[name="REMINDERS"]')
  const switches = await page.$$eval('input[role="switch"]', (inputs) =>
    inputs.map((input) => ({
      checked: (input as HTMLInputElement).checked,
      label: document.querySelector(`label[for="${input.id}"]`)?.textContent,
    })),
  )
  check(
    "settings: one switch per kind of email, all on, labelled",
    switches.length === 3 && switches.every((item) => item.checked && item.label),
    switches,
  )
  check("settings: sent to the student's address", (await text(page)).includes(aarav.email))
  await page.$eval('input[name="REMINDERS"]', (el) => (el as HTMLInputElement).click())
  await clickText(page, 'button[type="submit"]', "Save email settings")
  await waitForText(page, "No more reminders emails")
  const reminderPref = await db.notificationPreference.findUnique({
    where: {
      userId_channel_category: { userId: aarav.id, channel: "EMAIL", category: "REMINDERS" },
    },
  })
  check("saved: reminders off", reminderPref?.enabled === false, reminderPref)
  const changed = await db.activityEvent.findFirst({
    where: { action: "EMAIL_SETTINGS_CHANGED", actorId: aarav.id },
    orderBy: { seq: "desc" },
  })
  check(
    "settings change in the activity log, before and after",
    JSON.stringify(changed?.details).includes('"REMINDERS":false'),
    changed?.details,
  )
  await page.reload({ waitUntil: "networkidle2" })
  check(
    "switch stays off after reload",
    (await page.$eval('input[name="REMINDERS"]', (el) => (el as HTMLInputElement).checked)) ===
      false,
  )

  const phone = await newPage(ctx, 390, 844)
  await phone.goto(`${BASE}/student`, { waitUntil: "networkidle2" })
  await phone.waitForSelector('button[aria-label^="Notifications"]')
  check(
    "phone: header fits",
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  )
  await openBell(phone)
  await sleep(400)
  const box = await phone.$eval('[role="dialog"]', (el) => {
    const r = el.getBoundingClientRect()
    return { left: r.left, right: r.right, width: window.innerWidth }
  })
  check("phone: panel inside the screen", box.left >= 0 && box.right <= box.width, box)
  for (const path of ["/student/notifications", "/student/notifications/settings"]) {
    await phone.goto(`${BASE}${path}`, { waitUntil: "networkidle2" })
    check(
      `phone: ${path} fits`,
      await phone.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
      ),
    )
  }
  await ctx.close()

  // --- Unsubscribe page ---------------------------------------------------------------
  const ishaan = await db.user.findUniqueOrThrow({ where: { email: "ishaan.joshi@example.com" } })
  const uctx = await browser.createBrowserContext()
  const upage = await newPage(uctx, 390, 844)
  const token = unsubscribeToken({
    userId: ishaan.id,
    channel: "EMAIL",
    category: "COUPON_UPDATES",
  })
  await upage.goto(`${BASE}/unsubscribe?t=${encodeURIComponent(token)}`, {
    waitUntil: "networkidle2",
  })
  await waitForText(upage, "Stop these emails?")
  check(
    "unsubscribe page: two choices",
    (await text(upage)).includes("Stop coupon updates emails") &&
      (await text(upage)).includes("Stop all notification emails"),
  )
  await clickText(upage, "button", "Stop coupon updates emails")
  await waitForText(upage, "We won't email you about coupon updates")
  const ishaanPrefs = await db.notificationPreference.findMany({ where: { userId: ishaan.id } })
  check(
    "only coupon updates turned off",
    ishaanPrefs.length === 1 &&
      ishaanPrefs[0]!.category === "COUPON_UPDATES" &&
      !ishaanPrefs[0]!.enabled,
    ishaanPrefs,
  )
  check(
    "phone: unsubscribe page fits",
    await upage.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  )
  await uctx.close()

  // --- Class staff ----------------------------------------------------------------------
  const shikharOwner = await db.user.findFirstOrThrow({
    where: { partner: { slug: "shikhar-foundation-classes" }, partnerRole: "OWNER" },
  })
  const cctx = await browser.createBrowserContext()
  const cpage = await login(cctx, shikharOwner.email)
  await cpage.waitForSelector('button[aria-label^="Notifications"]')
  check("class header: bell", (await bellLabel(cpage))?.startsWith("Notifications") === true)
  await openBell(cpage)
  check(
    "class panel has no email settings link",
    !(await cpage.$$eval('[role="dialog"] a', (as) => as.map((a) => a.textContent))).some((label) =>
      label?.includes("Email settings"),
    ),
  )
  await Promise.all([
    cpage.waitForNavigation({ waitUntil: "networkidle2" }),
    clickText(cpage, '[role="dialog"] a', "See all notifications"),
  ])
  await cpage.waitForFunction(
    () => document.querySelector("main h1")?.textContent === "Notifications",
    { timeout: 60_000 },
  )
  const classMain = await cpage.$eval("main", (el) => (el as HTMLElement).innerText)
  check(
    "class notifications page lists the admission notices",
    new URL(cpage.url()).pathname === "/class/notifications" &&
      classMain.includes("waiting for an admission decision"),
    classMain.slice(0, 200),
  )
  await cctx.close()

  // --- Admin: bell, Emails, Retry, templates, Activity tab ---------------------------------
  const { client, admin } = await signedInAdmin()
  const actx = await browser.createBrowserContext()
  await actx.setCookie(...client.cookies())
  const apage = await newPage(actx)
  await apage.goto(`${BASE}/admin`, { waitUntil: "networkidle2" })
  await apage.waitForSelector('button[aria-label^="Notifications"]')
  const adminUnread = await db.notification.count({ where: { userId: admin.id, readAt: null } })
  check(
    "admin header: bell with the unread count",
    (await bellLabel(apage)) ===
      (adminUnread ? `Notifications, ${adminUnread} unread` : "Notifications"),
  )
  const sidebar = await apage.$$eval('nav[aria-label="Sections"] a', (as) =>
    as.map((a) => a.textContent?.replace(/\s+/g, " ").trim()),
  )
  check(
    "admin menu: Emails with the failed count",
    sidebar.some((label) => /^Emails ?1 failed$/.test(label ?? "")),
    sidebar,
  )

  await apage.goto(`${BASE}/admin/emails?status=failed`, { waitUntil: "networkidle2" })
  await waitForText(apage, "Gave up after")
  const failedRowText = await text(apage)
  check(
    "failed email listed with its error",
    failedRowText.includes("rate_limit_exceeded") && failedRowText.includes("Sahil"),
  )
  await clickText(apage, "button", "Retry")
  await waitForText(apage, "Queued again")
  check(
    "Retry recorded in the activity log",
    (await db.activityEvent.findFirst({
      where: { action: "EMAIL_RETRIED", actorId: admin.id },
    })) !== null,
  )
  await apage.goto(`${BASE}/admin/emails`, { waitUntil: "networkidle2" })
  const tabs = await apage.$$eval('nav[aria-label="Email status"] a', (as) =>
    as.map((a) => a.textContent),
  )
  check(
    "status tabs with counts",
    tabs.length === 5 && tabs.some((label) => label?.startsWith("Sent")),
    tabs,
  )

  await apage.goto(`${BASE}/admin/emails/templates`, { waitUntil: "networkidle2" })
  await apage.waitForSelector("iframe")
  const frame = await apage.$("iframe")
  const sandbox = await frame!.evaluate((el) => el.getAttribute("sandbox"))
  const inner = await (await frame!.contentFrame())!.evaluate(() => document.body.innerText)
  check(
    "template preview: sandboxed, shows the email",
    sandbox === "" && inner.includes("Coupon code") && inner.includes("Open your coupon"),
    { sandbox },
  )
  await Promise.all([
    apage.waitForNavigation({ waitUntil: "networkidle2" }),
    clickText(apage, 'nav[aria-label="Email templates"] a', "Tier bonus"),
  ])
  await waitForText(apage, "Bronze badge")
  check("switching templates", (await text(apage)).includes("Plain-text version"))

  await apage.goto(`${BASE}/admin/audit?view=activity`, { waitUntil: "networkidle2" })
  await waitForText(apage, "entries, newest first")
  await apage.select("#audit-kind", "SIGN_IN_FAILED")
  await apage.waitForFunction(() => location.search.includes("event=SIGN_IN_FAILED"), {
    timeout: 30_000,
  })
  await waitForText(apage, "Sign-in failed")
  const rows = await apage.$$eval("ol li", (lis) => lis.map((li) => li.textContent ?? ""))
  check(
    "activity filter: only failed sign-ins",
    rows.length > 0 && rows.every((row) => row.includes("Sign-in failed")),
    rows.slice(0, 2),
  )
  await clickText(apage, "a", "Check the hash chains")
  await waitForText(apage, "Every chain verified", 60_000)
  check("hash check covers the activity log", (await text(apage)).includes("activity entries"))
  await apage.goto(`${BASE}/admin/notifications`, { waitUntil: "networkidle2" })
  check(
    "admin notifications page lists payout and problem notices",
    /Payout request|reported a problem/.test(await text(apage)),
  )
  await actx.close()
} finally {
  await browser.close()
}

check("no console errors", errors.length === 0, errors.slice(0, 5))
await clearIpLimits()
finish()
