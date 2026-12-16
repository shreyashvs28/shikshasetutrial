/**
 * Accessibility checks for the design pass:
 * 1. The colour tokens in globals.css, light and dark: text pairs reach 4.5:1, form
 *    control borders and focus rings 3:1 (WCAG 1.4.3 and 1.4.11).
 * 2. axe-core (WCAG 2.2 A/AA rules) on the main pages, light and dark, desktop and phone.
 * 3. Keyboard: the skip link comes first, and every element Tab reaches shows a focus ring.
 * Run on freshly seeded data:
 *
 *   npx tsx --conditions=react-server tests/design/a11y.mts
 */
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

import puppeteer, { type Page } from "puppeteer-core"

import { BASE, check, db, EDGE, finish, signedIn, signedInAdmin, sleep } from "../support.mts"
import { contrast, over, ratio, srgb } from "./contrast.mts"

// ---------------------------------------------------------------------------------------
// 1. Token contrast
// ---------------------------------------------------------------------------------------
const css = readFileSync("src/app/globals.css", "utf8")
function tokens(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`)
  const block = css.slice(start, css.indexOf("\n}", start))
  return new Map(
    [...block.matchAll(/--([\w-]+):\s*(oklch\([^)]*\))/g)].map((m) => [m[1]!, m[2]!] as const),
  )
}
const light = tokens(":root")
const dark = new Map([...light, ...tokens(".dark")])

for (const [theme, t] of [
  ["light", light],
  ["dark", dark],
] as const) {
  const get = (name: string) => {
    const value = t.get(name)
    if (!value) throw new Error(`No --${name} in ${theme}`)
    return value
  }
  const text: [string, string][] = [
    ["foreground", "background"],
    ["foreground", "card"],
    ["muted-foreground", "background"],
    ["muted-foreground", "card"],
    ["muted-foreground", "muted"],
    ["muted-foreground", "accent"],
    ["brand-ink", "background"],
    ["brand-ink", "card"],
    ["primary-foreground", "primary"],
    ["brand-foreground", "brand"],
    ["secondary-foreground", "secondary"],
    ["accent-foreground", "accent"],
    ["popover-foreground", "popover"],
    ...["success", "info", "progress", "warning", "destructive"].map(
      (tone) => [tone, "card"] as [string, string],
    ),
  ]
  for (const [fg, bg] of text) {
    const value = contrast(get(fg), get(bg))
    check(`tokens ${theme}: ${fg} on ${bg} ≥ 4.5:1`, value >= 4.5, value.toFixed(2))
  }
  // Tone text on its own 12% tint (badges, alerts), over a card.
  for (const tone of ["success", "info", "progress", "warning", "destructive", "brand-ink"]) {
    const card = srgb(get("card"))
    const tint = over(get(tone === "brand-ink" ? "brand" : tone), card, 0.12)
    const value = ratio(over(get(tone), tint), tint)
    check(`tokens ${theme}: ${tone} on its 12% tint ≥ 4.5:1`, value >= 4.5, value.toFixed(2))
  }
  for (const [fg, bg] of [
    ["input", "card"],
    ["input", "background"],
    ["input", "popover"],
    ["ring", "card"],
    ["ring", "background"],
  ] as const) {
    const value = contrast(get(fg), get(bg))
    check(`tokens ${theme}: ${fg} against ${bg} ≥ 3:1`, value >= 3, value.toFixed(2))
  }
}

// ---------------------------------------------------------------------------------------
// 2. axe-core on the main pages
// ---------------------------------------------------------------------------------------
const require = createRequire(import.meta.url)
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8")

const aarav = await db.user.findUniqueOrThrow({ where: { email: "aarav.kulkarni@example.com" } })
const owner = await db.user.findFirstOrThrow({
  where: { partner: { slug: "shikhar-foundation-classes" }, partnerRole: "OWNER" },
})
const coupon = await db.enrollment.findFirstOrThrow({
  where: {
    studentId: (await db.studentProfile.findUniqueOrThrow({ where: { userId: aarav.id } })).id,
  },
  orderBy: { createdAt: "desc" },
  select: { id: true },
})
const lead = await db.enrollment.findFirstOrThrow({
  where: { partner: { slug: "shikhar-foundation-classes" } },
  orderBy: { updatedAt: "desc" },
  select: { id: true },
})
const cookies = {
  guest: [] as Awaited<ReturnType<typeof signedIn>> extends { cookies(): infer C } ? C : never,
  student: (await signedIn(aarav.email)).cookies(),
  class: (await signedIn(owner.email)).cookies(),
  admin: (await signedInAdmin()).client.cookies(),
}
const PAGES: { who: keyof typeof cookies; path: string }[] = [
  { who: "guest", path: "/" },
  { who: "guest", path: "/classes" },
  { who: "guest", path: "/classes/vidya-academy" },
  { who: "guest", path: "/verify-coupon" },
  { who: "guest", path: "/login" },
  { who: "guest", path: "/signup" },
  { who: "guest", path: "/no-such-page" },
  { who: "student", path: "/student" },
  { who: "student", path: `/student/coupons/${coupon.id}` },
  { who: "student", path: "/student/coupons" },
  { who: "student", path: "/student/referrals" },
  { who: "student", path: "/student/wallet" },
  { who: "student", path: "/student/notifications" },
  { who: "class", path: "/class" },
  { who: "class", path: `/class/admissions/${lead.id}` },
  { who: "class", path: "/class/analytics" },
  { who: "class", path: "/class/commission" },
  { who: "admin", path: "/admin" },
  { who: "admin", path: "/admin/enrollments" },
  { who: "admin", path: `/admin/enrollments/${lead.id}` },
  { who: "admin", path: "/admin/payouts" },
  { who: "admin", path: "/admin/reports" },
]
const VIEWPORTS = {
  desktop: { width: 1280, height: 900 },
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true },
}

type AxeResult = { violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--no-first-run"],
})

async function openPage(
  who: keyof typeof cookies,
  theme: "light" | "dark",
  device: keyof typeof VIEWPORTS,
) {
  const context = await browser.createBrowserContext()
  if (cookies[who].length) await context.setCookie(...cookies[who])
  const page = await context.newPage()
  page.setDefaultNavigationTimeout(120_000)
  await page.setViewport(VIEWPORTS[device])
  // Final states only: entrance animations would make axe read half-faded colours.
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }])
  await page.evaluateOnNewDocument((value) => {
    localStorage.setItem("classrefer-theme", value)
    localStorage.setItem("classrefer-celebrated", JSON.stringify(["*"]))
  }, theme)
  return { context, page }
}

async function axe(page: Page) {
  await page.addScriptTag({ content: axeSource })
  return page.evaluate(async () => {
    const result = (await (
      window as unknown as {
        axe: { run: (context: Document, options: unknown) => Promise<unknown> }
      }
    ).axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    })) as AxeResult
    return result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      targets: violation.nodes.slice(0, 4).map((node) => node.target.join(" ")),
      count: violation.nodes.length,
    }))
  })
}

/** A11Y_ONLY=axe,keyboard runs only those browser sections (both by default). */
const only = (section: string) =>
  !process.env.A11Y_ONLY || process.env.A11Y_ONLY.split(",").includes(section)

for (const theme of only("axe") ? (["light", "dark"] as const) : []) {
  for (const device of ["desktop", "phone"] as const) {
    for (const who of ["guest", "student", "class", "admin"] as const) {
      const { context, page } = await openPage(who, theme, device)
      for (const { path } of PAGES.filter((entry) => entry.who === who)) {
        await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2" })
        await sleep(1_200)
        const violations = await axe(page)
        check(
          `axe ${theme} ${device}: ${path} has no WCAG A/AA violations`,
          violations.length === 0,
          violations,
        )
      }
      await context.close()
    }
  }
}

// ---------------------------------------------------------------------------------------
// 3. Keyboard: skip link first, visible focus everywhere Tab goes
// ---------------------------------------------------------------------------------------
/**
 * Runs in the page (as a string: tsx's helpers don't exist there). Reports whether the
 * focused element shows a ring: an outline, or a shadow or border focus adds.
 */
const FOCUS_PROBE = `(() => {
  const element = document.activeElement
  // The dev-mode Next.js overlay isn't part of the app.
  if (!element || element === document.body || element.tagName === "NEXTJS-PORTAL") return null
  // The ring may be on the element, its label, or a card around it (has-focus-visible).
  const candidates = [element, element.closest("label")]
  for (let parent = element.parentElement, i = 0; parent && i < 4; parent = parent.parentElement, i++)
    candidates.push(parent)
  const boxes = candidates.filter(Boolean)
  const snapshot = () => boxes.map((candidate) => {
    const style = getComputedStyle(candidate)
    return {
      outline: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 1 &&
        !/rgba\\(0, 0, 0, 0\\)|transparent/.test(style.outlineColor),
      shadow: style.boxShadow,
      border: style.borderColor,
    }
  })
  const focused = snapshot()
  let shows = focused.some((state) => state.outline)
  if (!shows) {
    // No outline: a shadow or border ring must be something focus adds, so compare with
    // the same element unfocused.
    element.blur()
    const blurred = snapshot()
    element.focus()
    shows = focused.some((state, index) =>
      state.shadow !== blurred[index].shadow || state.border !== blurred[index].border)
  }
  const label = element.getAttribute("aria-label") ?? (element.textContent || "").trim().slice(0, 40)
  return { shows, label: element.tagName.toLowerCase() + ' "' + label + '"' }
})()`

const KEYBOARD: { who: keyof typeof cookies; path: string }[] = [
  { who: "guest", path: "/" },
  { who: "guest", path: "/login" },
  { who: "guest", path: "/classes/vidya-academy" },
  { who: "student", path: "/student" },
  { who: "admin", path: "/admin/enrollments" },
]
for (const theme of only("keyboard") ? (["light", "dark"] as const) : []) {
  for (const { who, path } of KEYBOARD) {
    const { context, page } = await openPage(who, theme, "desktop")
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2" })
    await sleep(800)
    await page.keyboard.press("Tab")
    const first = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null
      const rect = element?.getBoundingClientRect()
      return {
        text: element?.textContent?.trim(),
        href: element?.getAttribute("href"),
        visible: !!rect && rect.width > 1 && rect.height > 1 && rect.top >= 0,
      }
    })
    check(
      `keyboard ${theme}: ${path} starts with a visible "Skip to content"`,
      first.text === "Skip to content" && first.href === "#main" && first.visible,
      first,
    )
    const missing: string[] = []
    let reached = 0
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("Tab")
      const focus = (await page.evaluate(FOCUS_PROBE)) as { shows: boolean; label: string } | null
      if (!focus) continue
      reached++
      if (!focus.shows) missing.push(focus.label)
    }
    check(
      `keyboard ${theme}: every stop on ${path} shows a focus ring (${reached} checked)`,
      reached > 5 && missing.length === 0,
      missing,
    )
    await context.close()
  }
}

await browser.close()
finish()
