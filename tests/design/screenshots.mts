/**
 * Screenshots of the main pages on a phone (390x844) and a desktop (1280x900), in light
 * and dark mode, into design-review/<label>/. Run on freshly seeded data:
 *
 *   npx tsx --conditions=react-server tests/design/screenshots.mts before
 *
 * For a quick look at a few pages: SHOTS=home,login DEVICES=phone THEMES=dark
 */
import { mkdirSync } from "node:fs"
import path from "node:path"

import puppeteer, { type Browser } from "puppeteer-core"

import { BASE, db, EDGE, signedIn, signedInAdmin, sleep } from "../support.mts"

const label = process.argv[2] ?? "after"
const outDir = path.join("design-review", label)
const previewDir = path.join(outDir, "preview")
mkdirSync(previewDir, { recursive: true })
/** Longest side of a preview image, in pixels. */
const PREVIEW_MAX_PX = 4000

const VIEWPORTS = {
  desktop: { width: 1280, height: 900, deviceScaleFactor: 1 },
  phone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
} as const
const pick = <T extends string>(all: readonly T[], env: string | undefined) =>
  env ? all.filter((value) => env.split(",").includes(value)) : all
const THEMES = pick(["light", "dark"] as const, process.env.THEMES)
const DEVICES = pick(["desktop", "phone"] as const, process.env.DEVICES)
const ONLY = process.env.SHOTS?.split(",")

const aarav = await db.user.findUniqueOrThrow({ where: { email: "aarav.kulkarni@example.com" } })
const aaravCoupon = await db.enrollment.findFirstOrThrow({
  where: { student: { userId: aarav.id } },
  orderBy: { createdAt: "desc" },
  select: { id: true },
})
const owner = await db.user.findFirstOrThrow({
  where: { partner: { slug: "shikhar-foundation-classes" }, partnerRole: "OWNER" },
})
const lead = await db.enrollment.findFirstOrThrow({
  where: { partner: { slug: "shikhar-foundation-classes" } },
  orderBy: { updatedAt: "desc" },
  select: { id: true },
})

type Shot = { name: string; path: string }
const groups: { who: "guest" | "student" | "class" | "admin"; shots: Shot[] }[] = [
  {
    who: "guest",
    shots: [
      { name: "home", path: "/" },
      { name: "catalog", path: "/classes" },
      { name: "class-page", path: "/classes/vidya-academy" },
      { name: "verify-coupon", path: "/verify-coupon" },
      { name: "login", path: "/login" },
    ],
  },
  {
    who: "student",
    shots: [
      { name: "student-dashboard", path: "/student" },
      { name: "student-coupon", path: `/student/coupons/${aaravCoupon.id}` },
      { name: "student-referrals", path: "/student/referrals" },
      { name: "student-wallet", path: "/student/wallet" },
    ],
  },
  {
    who: "class",
    shots: [
      { name: "class-inbox", path: "/class" },
      { name: "class-lead", path: `/class/admissions/${lead.id}` },
    ],
  },
  {
    who: "admin",
    shots: [
      { name: "admin-overview", path: "/admin" },
      { name: "admin-enrollments", path: "/admin/enrollments" },
    ],
  },
]

async function cookiesFor(who: (typeof groups)[number]["who"]) {
  if (who === "guest") return []
  if (who === "student") return (await signedIn(aarav.email)).cookies()
  if (who === "class") return (await signedIn(owner.email)).cookies()
  return (await signedInAdmin()).client.cookies()
}

async function shoot(browser: Browser) {
  let count = 0
  for (const group of groups) {
    const shots = group.shots.filter((shot) => !ONLY || ONLY.includes(shot.name))
    if (shots.length === 0) continue
    const cookies = await cookiesFor(group.who)
    for (const theme of THEMES) {
      for (const device of DEVICES) {
        const viewport = VIEWPORTS[device]
        const context = await browser.createBrowserContext()
        if (cookies.length) await context.setCookie(...cookies)
        const page = await context.newPage()
        await page.setViewport(viewport)
        // Reduced motion: every page is captured in its final state (scroll reveals and
        // entrance animations finished), so before and after compare like for like.
        await page.emulateMediaFeatures([
          { name: "prefers-color-scheme", value: theme },
          { name: "prefers-reduced-motion", value: "reduce" },
        ])
        await page.evaluateOnNewDocument((value) => {
          localStorage.setItem("classrefer-theme", value)
          // The coupons/rewards celebration is shown once; screenshots show the page itself.
          localStorage.setItem("classrefer-celebrated", JSON.stringify(["*"]))
        }, theme)
        for (const shot of shots) {
          await page.goto(`${BASE}${shot.path}`, { waitUntil: "networkidle2", timeout: 120_000 })
          // Scroll through the page as a visitor would, so scroll-triggered content has
          // appeared, then back to the top. Entrance animations and streamed sections settle.
          await page.evaluate(async () => {
            const step = Math.max(200, Math.floor(window.innerHeight * 0.6))
            for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
              window.scrollTo(0, y)
              await new Promise((resolve) => setTimeout(resolve, 60))
            }
            window.scrollTo(0, 0)
          })
          await sleep(2_500)
          const file = `${shot.name}--${device}--${theme}.png`
          // Full size, for people reviewing the design.
          await page.screenshot({ path: path.join(outDir, file), fullPage: true })
          // A scaled-down copy no taller than PREVIEW_MAX_PX, for tools with image size
          // limits (long phone pages at 2x density run past 10,000 px).
          const { width, height } = await page.evaluate(() => ({
            width: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight,
          }))
          const density: number = viewport.deviceScaleFactor
          const scale = Math.min(
            1,
            PREVIEW_MAX_PX / (height * density),
            PREVIEW_MAX_PX / (width * density),
          )
          await page.screenshot({
            path: path.join(previewDir, file),
            captureBeyondViewport: true,
            clip: { x: 0, y: 0, width, height, scale },
          })
          count++
        }
        await context.close()
      }
    }
  }
  return count
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--no-first-run", "--hide-scrollbars"],
})
try {
  const count = await shoot(browser)
  console.log(`${count} screenshots in ${outDir}`)
} finally {
  await browser.close()
}
process.exit(0)
