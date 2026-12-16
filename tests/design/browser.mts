/**
 * The design pass in a real browser: page transitions and micro-interactions, the phone
 * layouts (menu, no sideways scrolling, stacked tables, tap targets), and the reward
 * celebration. Run on freshly seeded data:
 *
 *   npx tsx --conditions=react-server tests/design/browser.mts
 */
import puppeteer, { type Browser, type Page } from "puppeteer-core"

import { BASE, check, db, EDGE, finish, signedIn, signedInAdmin, sleep } from "../support.mts"

const DESKTOP = { width: 1280, height: 900 }
const PHONE = { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true }

type Cookies = Awaited<ReturnType<typeof signedIn>> extends { cookies(): infer C } ? C : never

const aarav = await db.user.findUniqueOrThrow({ where: { email: "aarav.kulkarni@example.com" } })
const owner = await db.user.findFirstOrThrow({
  where: { partner: { slug: "shikhar-foundation-classes" }, partnerRole: "OWNER" },
})
const studentCookies = (await signedIn(aarav.email)).cookies()
const classCookies = (await signedIn(owner.email)).cookies()
const adminCookies = (await signedInAdmin()).client.cookies()

const browser: Browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--no-first-run", "--hide-scrollbars"],
})

async function open(
  options: {
    cookies?: Cookies
    viewport?: typeof DESKTOP | typeof PHONE
    reducedMotion?: boolean
    celebrated?: string[] | null
  } = {},
) {
  const context = await browser.createBrowserContext()
  if (options.cookies?.length) await context.setCookie(...options.cookies)
  await context.overridePermissions(BASE, ["clipboard-read", "clipboard-write"])
  const page = await context.newPage()
  page.setDefaultTimeout(60_000)
  page.setDefaultNavigationTimeout(120_000)
  await page.setViewport(options.viewport ?? DESKTOP)
  await page.emulateMediaFeatures([
    { name: "prefers-reduced-motion", value: options.reducedMotion ? "reduce" : "no-preference" },
  ])
  const celebrated = options.celebrated === undefined ? ["*"] : options.celebrated
  await page.evaluateOnNewDocument(
    (value) => {
      // Set up once per tab, so what the page remembers survives later page loads.
      if (!sessionStorage.getItem("test-storage-ready")) {
        sessionStorage.setItem("test-storage-ready", "1")
        if (value === null) localStorage.removeItem("classrefer-celebrated")
        else localStorage.setItem("classrefer-celebrated", value)
      }
      // Record every view transition the page starts, with its types.
      const w = window as unknown as { __transitions: string[][] }
      w.__transitions = []
      const original = document.startViewTransition?.bind(document)
      if (original) {
        document.startViewTransition = ((arg?: unknown) => {
          const types =
            arg && typeof arg === "object" && "types" in arg
              ? [...((arg as { types?: Iterable<string> }).types ?? [])]
              : []
          w.__transitions.push(types)
          return original(arg as never)
        }) as typeof document.startViewTransition
      }
    },
    celebrated === null ? null : JSON.stringify(celebrated),
  )
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(String(error)))
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text()))
      errors.push(message.text())
  })
  return { context, page, errors }
}

const transitions = (page: Page) =>
  page.evaluate(() => (window as unknown as { __transitions: string[][] }).__transitions)

async function go(page: Page, path: string) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2" })
}

async function clickAndWaitForPath(page: Page, selector: string, pathname: string) {
  await page.click(selector)
  await page.waitForFunction((target) => location.pathname === target, {}, pathname)
  await sleep(800)
}

// ---------------------------------------------------------------------------------------
// Page transitions and the moving nav pill
// ---------------------------------------------------------------------------------------
{
  const { context, page, errors } = await open({ cookies: studentCookies })
  await go(page, "/student")
  check(
    "student: the page area is wrapped for transitions",
    (await page.$("main [data-slot='page-transition']")) !== null,
  )
  const pill = await page.$$eval("nav[aria-label='Sections'] a[aria-current='page']", (links) =>
    links
      .filter((link) => link.getClientRects().length > 0)
      .map((link) => (link as HTMLElement).style.viewTransitionName),
  )
  check(
    "student: the active tab carries the pill's transition name",
    pill.join() === "nav-pill-top",
    pill,
  )

  await clickAndWaitForPath(
    page,
    "nav[aria-label='Sections'] a[href='/student/wallet']",
    "/student/wallet",
  )
  const afterNav = await transitions(page)
  check(
    "student: a menu click starts a view transition typed nav-forward",
    afterNav.some((types) => types.includes("nav-forward")),
    afterNav,
  )
  const movedPill = await page.$$eval("nav[aria-label='Sections'] a", (links) =>
    links
      .filter((link) => (link as HTMLElement).style.viewTransitionName)
      .map((link) => link.getAttribute("href")),
  )
  check(
    "student: the pill moved to the new tab (one per menu)",
    movedPill.filter((href) => href === "/student/wallet").length >= 1 &&
      movedPill.every((href) => href === "/student/wallet"),
    movedPill,
  )

  // A back link plays the "back" transition.
  const enrollment = await db.enrollment.findFirstOrThrow({
    where: { student: { userId: aarav.id } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  })
  await go(page, `/student/coupons/${enrollment.id}`)
  await page.evaluate(() => {
    ;(window as unknown as { __transitions: string[][] }).__transitions = []
  })
  const backTo = await page.$eval("a[data-slot='back-link']", (link) => link.getAttribute("href")!)
  await clickAndWaitForPath(page, "a[data-slot='back-link']", backTo)
  const back = await transitions(page)
  check(
    "student: the back link starts a transition typed nav-back",
    back.some((types) => types.includes("nav-back")),
    back,
  )

  // The copy button swaps its icon for a check (on a coupon that can still be used).
  const usable = await db.enrollment.findFirstOrThrow({
    where: { status: "COUPON_ISSUED", coupon: { expiresAt: { gt: new Date() } } },
    select: { id: true, student: { select: { user: { select: { email: true } } } } },
  })
  const { context: copyContext, page: copyPage } = await open({
    cookies: (await signedIn(usable.student.user.email)).cookies(),
  })
  await go(copyPage, `/student/coupons/${usable.id}`)
  // Headless browsers without focus refuse clipboard writes; this checks the UI only.
  await copyPage.evaluate(
    `Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.resolve() } })`,
  )
  const copyButton = await copyPage.waitForSelector("button::-p-text(Copy code)")
  await copyButton!.click()
  await copyPage.waitForFunction(
    () => [...document.querySelectorAll("button")].some((b) => b.textContent?.includes("Copied")),
    { timeout: 5_000 },
  )
  await sleep(500)
  const copied = await copyPage.$$eval("button svg", (icons) =>
    icons.some((icon) => /lucide-check\b/.test(icon.getAttribute("class") ?? "")),
  )
  await copyContext.close()
  check("student: copying a code shows the animated check", copied)
  check("student: no page errors while navigating", errors.length === 0, errors)
  await context.close()
}

{
  // Same-page tabs (search params) are typed nav-tab and move the tab pill.
  const { context, page, errors } = await open({ cookies: adminCookies })
  await go(page, "/admin/payouts")
  const tabs = await page.$$eval("nav a[aria-current='page']", (links) =>
    links.map((link) => (link as HTMLElement).style.viewTransitionName).filter(Boolean),
  )
  check("admin: the current list tab and sidebar item carry pill names", tabs.length >= 2, tabs)
  const second = await page.$eval(
    "nav[aria-label='Payout status'] li:nth-child(2) a",
    (link) => link.getAttribute("href") ?? "",
  )
  await page.click("nav[aria-label='Payout status'] li:nth-child(2) a")
  await page.waitForFunction((href) => location.href.endsWith(href), {}, second)
  await sleep(800)
  const tab = await transitions(page)
  check(
    "admin: switching a list tab starts a nav-tab transition",
    tab.some((t) => t.includes("nav-tab")),
    tab,
  )
  check("admin: no page errors", errors.length === 0, errors)
  await context.close()
}

{
  // Hero: the coupon tilts toward the mouse, and holds still with reduced motion.
  for (const reducedMotion of [false, true]) {
    const { context, page } = await open({ reducedMotion })
    await go(page, "/")
    const box = await page.$eval("[aria-hidden][style*='--tilt-max']", (element) => {
      const rect = element.getBoundingClientRect()
      return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
    })
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.2)
    await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.1, { steps: 4 })
    await sleep(300)
    const tilt = await page.$eval("[style*='--tilt-max']", (element) =>
      Number((element as HTMLElement).style.getPropertyValue("--tilt-x") || 0),
    )
    check(
      reducedMotion
        ? "home: with reduced motion the hero coupon doesn't tilt"
        : "home: the hero coupon tilts toward the pointer",
      reducedMotion ? tilt === 0 : tilt > 0.5,
      tilt,
    )
    const counter = await page.$eval("p:has(> span.invisible)", (element) => {
      const [ghost, live] = element.querySelectorAll<HTMLElement>("span[aria-hidden]")
      return {
        ghost: ghost?.getBoundingClientRect().width,
        box: element.getBoundingClientRect().width,
        live: live?.textContent,
      }
    })
    if (!reducedMotion)
      check(
        "home: the savings counter reserves its final width",
        counter.ghost !== undefined && Math.abs(counter.box - counter.ghost) < 1,
        counter,
      )
    await context.close()
  }
}

// ---------------------------------------------------------------------------------------
// Phone layouts
// ---------------------------------------------------------------------------------------
{
  const { context, page, errors } = await open({ viewport: PHONE })
  await go(page, "/classes")
  const header = await page.evaluate(() => ({
    signIn: [...document.querySelectorAll("header a")].some(
      (a) => a.textContent?.trim() === "Sign in" && a.getClientRects().length > 0,
    ),
    menu: !!document.querySelector("header button[aria-label='Open menu']"),
  }))
  check("phone: the public header has a menu button", header.menu, header)
  check("phone: header Sign in moves into the menu", !header.signIn, header)

  await page.click("header button[aria-label='Open menu']")
  await page.waitForSelector("[role='dialog']")
  await sleep(400)
  const dialog = await page.evaluate(() => {
    const element = document.querySelector("[role='dialog']")!
    return {
      label: element.getAttribute("aria-labelledby")
        ? document.getElementById(element.getAttribute("aria-labelledby")!)?.textContent
        : element.getAttribute("aria-label"),
      links: [...element.querySelectorAll("a")].map((a) => a.textContent?.trim()),
      current: element.querySelector("a[aria-current='page']")?.textContent?.trim(),
      focusInside: element.contains(document.activeElement),
    }
  })
  check("phone: the menu is a labelled dialog", dialog.label === "Menu", dialog)
  check(
    "phone: the menu lists the site links and sign-in",
    [
      "Classes",
      "How it works",
      "Refer a friend",
      "FAQ",
      "Check a coupon",
      "Sign in",
      "Get started",
    ].every((label) => dialog.links.includes(label)),
    dialog.links,
  )
  check("phone: the menu marks the current page", dialog.current === "Classes", dialog.current)
  check("phone: focus moves into the menu", dialog.focusInside, dialog)
  // Tab stays inside the dialog.
  for (let i = 0; i < 15; i++) await page.keyboard.press("Tab")
  check(
    "phone: Tab stays inside the open menu",
    await page.evaluate(
      () => document.querySelector("[role='dialog']")?.contains(document.activeElement) ?? false,
    ),
  )
  await page.keyboard.press("Escape")
  await sleep(500)
  const closed = await page.evaluate(() => ({
    open: !!document.querySelector("[role='dialog']"),
    focus: document.activeElement?.getAttribute("aria-label"),
  }))
  check(
    "phone: Escape closes the menu and returns focus",
    !closed.open && closed.focus === "Open menu",
    closed,
  )

  // A link in the menu navigates and closes it.
  await page.click("header button[aria-label='Open menu']")
  await page.waitForSelector("[role='dialog'] a[href='/verify-coupon']")
  await sleep(400)
  await page.click("[role='dialog'] a[href='/verify-coupon']")
  await page.waitForFunction(() => location.pathname === "/verify-coupon")
  await sleep(700)
  check("phone: choosing a menu link closes the menu", (await page.$("[role='dialog']")) === null)
  check("phone: no page errors in the menu", errors.length === 0, errors)

  // On touch screens small controls get a 40px hit area (the password toggle).
  await go(page, "/login")
  const target = await page.evaluate(() => {
    const element = document.querySelector(".touch-target")
    if (!element) return null
    const after = getComputedStyle(element, "::after")
    return { minWidth: after.minWidth, minHeight: after.minHeight, content: after.content }
  })
  check(
    "phone: small controls get a 40px touch area",
    target !== null && target.minHeight === "40px" && target.minWidth === "40px",
    target,
  )
  await context.close()
}

/** Pages a phone visitor sees, by who's signed in. None may scroll sideways. */
const PHONE_PAGES: { who: "guest" | "student" | "class" | "admin"; paths: string[] }[] = [
  {
    who: "guest",
    paths: ["/", "/classes", "/classes/vidya-academy", "/verify-coupon", "/login", "/signup"],
  },
  {
    who: "student",
    paths: [
      "/student",
      "/student/coupons",
      "/student/referrals",
      "/student/wallet",
      "/student/notifications",
    ],
  },
  { who: "class", paths: ["/class", "/class/analytics", "/class/commission"] },
  {
    who: "admin",
    paths: [
      "/admin",
      "/admin/enrollments",
      "/admin/classes",
      "/admin/payouts",
      "/admin/reports",
      "/admin/disputes",
    ],
  },
]
const cookiesFor = { guest: [], student: studentCookies, class: classCookies, admin: adminCookies }

for (const group of PHONE_PAGES) {
  const { context, page } = await open({ viewport: PHONE, cookies: cookiesFor[group.who] })
  for (const path of group.paths) {
    await go(page, path)
    await sleep(500)
    const overflow = await page.evaluate(() => {
      const width = document.documentElement.clientWidth
      const wide = [...document.querySelectorAll<HTMLElement>("body *")]
        .filter((element) => {
          const rect = element.getBoundingClientRect()
          if (rect.width === 0 || rect.right <= width + 1) return false
          // Content inside a sideways scroller (tables, tab rows) is fine.
          for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            const style = getComputedStyle(parent)
            if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) return false
          }
          return true
        })
        .slice(0, 3)
        .map(
          (element) => `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 60)}`,
        )
      return { scrollWidth: document.documentElement.scrollWidth, width, wide }
    })
    check(
      `phone: ${path} doesn't scroll sideways`,
      overflow.scrollWidth <= overflow.width && overflow.wide.length === 0,
      overflow,
    )
  }
  if (group.who === "student") {
    await go(page, "/student/wallet")
    const table = await page.evaluate(() => {
      const element = document.querySelector("table[data-mobile='stack']")
      if (!element) return null
      const head = element.querySelector("thead")!.getBoundingClientRect()
      const row = element.querySelector("tbody tr")
      return {
        headHeight: head.height,
        rowDisplay: row ? getComputedStyle(row).display : null,
        labels: row
          ? [...row.querySelectorAll("td[data-label]")].map((td) => td.getAttribute("data-label"))
          : [],
      }
    })
    check(
      "phone: the wallet ledger stacks into cards",
      table !== null &&
        table.headHeight <= 1 &&
        table.rowDisplay === "flex" &&
        table.labels.length === 2,
      table,
    )
  }
  if (group.who === "admin") {
    await go(page, "/admin/enrollments")
    await sleep(800)
    const region = await page.$eval("[data-slot='table-container']", (element) => ({
      tabIndex: element.getAttribute("tabindex"),
      role: element.getAttribute("role"),
      label: element.getAttribute("aria-label"),
      overflowing: element.scrollWidth > element.clientWidth,
    }))
    check(
      "phone: a wide admin table is a focusable, labelled scroll region",
      region.overflowing && region.tabIndex === "0" && region.role === "region" && !!region.label,
      region,
    )
    await page.focus("[data-slot='table-container']")
    await page.keyboard.press("ArrowRight")
    await page.keyboard.press("ArrowRight")
    await sleep(300)
    const scrolled = await page.$eval(
      "[data-slot='table-container']",
      (element) => element.scrollLeft,
    )
    check("phone: arrow keys scroll the table", scrolled > 0, scrolled)
  }
  await context.close()
}

{
  // Desktop: a table that fits adds no extra tab stop.
  const { context, page } = await open({ cookies: studentCookies })
  await go(page, "/student/wallet")
  const container = await page.$eval("[data-slot='table-container']", (element) => ({
    tabIndex: element.getAttribute("tabindex"),
    overflowing: element.scrollWidth > element.clientWidth,
  }))
  check(
    "desktop: a table that fits isn't a tab stop",
    !container.overflowing && container.tabIndex === null,
    container,
  )
  await context.close()
}

// ---------------------------------------------------------------------------------------
// Reward celebration: once per new tier bonus or first reward, remembered in the browser
// ---------------------------------------------------------------------------------------
async function celebrationState(page: Page) {
  await page.waitForSelector("[data-slot='reward-celebration']")
  await page.$eval("[data-slot='reward-celebration']", (element) =>
    element.scrollIntoView({ block: "center" }),
  )
  let confetti = false
  let glow = false
  for (let i = 0; i < 20 && !(confetti && glow); i++) {
    const state = await page.evaluate(() => ({
      confetti: !!document.querySelector("canvas[data-confetti]"),
      glow: !!document.querySelector("[data-celebrating]"),
    }))
    confetti ||= state.confetti
    glow ||= state.glow
    await sleep(100)
  }
  const toast = await page.evaluate(() =>
    [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.textContent ?? ""),
  )
  const stored = await page.evaluate(() => localStorage.getItem("classrefer-celebrated"))
  return { confetti, glow, toast, stored }
}

{
  // An unread tier bonus on the referrals page.
  const tier = await db.notification.findFirstOrThrow({
    where: { userId: aarav.id, type: "REFERRAL_TIER_UNLOCKED" },
    orderBy: { createdAt: "desc" },
  })
  await db.notification.update({ where: { id: tier.id }, data: { readAt: null } })

  const { context, page, errors } = await open({ cookies: studentCookies, celebrated: null })
  await go(page, "/student/referrals")
  const first = await celebrationState(page)
  check("celebration: a new tier bonus throws confetti", first.confetti, first)
  check("celebration: the progress card glows", first.glow, first)
  check(
    "celebration: a toast says what was earned",
    first.toast.some((text) => text.includes(tier.title)),
    first.toast,
  )
  check(
    "celebration: the moment is remembered",
    JSON.parse(first.stored ?? "[]").includes(tier.id),
    first.stored,
  )
  await sleep(3_000)
  check(
    "celebration: the confetti canvas removes itself",
    (await page.$("canvas[data-confetti]")) === null,
  )
  await go(page, "/student")
  const again = await celebrationState(page)
  check(
    "celebration: it doesn't play again (dashboard, same reward)",
    !again.confetti && !again.glow,
    again,
  )
  check("celebration: no page errors", errors.length === 0, errors)
  await context.close()

  // Reduced motion: the glow and the toast, no confetti.
  const reduced = await open({ cookies: studentCookies, celebrated: null, reducedMotion: true })
  await go(reduced.page, "/student/referrals")
  const calm = await celebrationState(reduced.page)
  check(
    "celebration: with reduced motion only the card glows",
    !calm.confetti && calm.glow && calm.toast.length > 0,
    calm,
  )
  await reduced.context.close()

  // Turned off entirely (what screenshots use).
  const off = await open({ cookies: studentCookies, celebrated: ["*"] })
  await go(off.page, "/student/referrals")
  const none = await celebrationState(off.page)
  check('celebration: ["*"] turns it off', !none.confetti && !none.glow, none)
  await off.context.close()

  // A read notification never celebrates.
  await db.notification.update({ where: { id: tier.id }, data: { readAt: new Date() } })
  const read = await open({ cookies: studentCookies, celebrated: null })
  await go(read.page, "/student/referrals")
  const quiet = await celebrationState(read.page)
  check(
    "celebration: an already-read reward doesn't celebrate",
    !quiet.confetti && !quiet.glow,
    quiet,
  )
  await read.context.close()
}

{
  // A student's first ₹1,000 reward, on the dashboard.
  const first = await db.notification.findFirst({
    where: { type: "REFERRAL_QUALIFIED", user: { email: { not: aarav.email } } },
    orderBy: { createdAt: "desc" },
    select: { id: true, userId: true, user: { select: { email: true } } },
  })
  const qualifiedCount = first
    ? await db.notification.count({ where: { userId: first.userId, type: "REFERRAL_QUALIFIED" } })
    : 0
  if (first && qualifiedCount === 1) {
    await db.notification.update({ where: { id: first.id }, data: { readAt: null } })
    const { context, page } = await open({
      cookies: (await signedIn(first.user.email)).cookies(),
      celebrated: null,
    })
    await go(page, "/student")
    const state = await celebrationState(page)
    check("celebration: a first referral reward celebrates on the dashboard", state.confetti, state)
    await context.close()
  } else {
    check("celebration: seed has a student with exactly one reward", false, { qualifiedCount })
  }
}

await browser.close()
finish()
