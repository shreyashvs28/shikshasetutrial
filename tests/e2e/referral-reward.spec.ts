import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test"

/**
 * The whole referral loop through the UI, as three people in three browsers:
 *   1. A student (the referrer) copies their code.
 *   2. A friend opens the share link, signs up and gets a coupon at Vidya Academy.
 *   3. The class's front desk checks the coupon, admits the friend and records the fee.
 *   4. The referrer sees ₹1,000 arrive in their wallet, on hold, and is notified.
 * Seeded data: Ishaan Joshi has referred nobody yet, so this is his first reward.
 */

const PASSWORD = "ClassRefer-demo-2026"
const REFERRER = "ishaan.joshi@example.com"
const FRONT_DESK = "frontdesk@vidya-academy.example"
const stamp = Date.now()
const FRIEND = { name: "Playwright Friend", email: `playwright.friend.${stamp}@example.com` }
// A 10-digit Indian mobile number nobody in the seed has (they use 98220 1xxxx).
const FRIEND_PHONE = `9${String(stamp).slice(-9)}`
const COUPON_CODE = /CR-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}/

/** Each person gets their own browser profile and their own address (per-IP limits). */
async function person(
  browser: Browser,
  octet: number,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${octet}` },
  })
  await context.addInitScript(() => {
    // The reward celebration plays once per browser; it isn't what this test checks.
    localStorage.setItem("classrefer-celebrated", JSON.stringify(["*"]))
  })
  return { context, page: await context.newPage() }
}

async function signIn(page: Page, email: string, landing: RegExp) {
  await page.goto("/login")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await page.getByRole("button", { name: "Sign in" }).click()
  await expect(page).toHaveURL(landing)
}

/** The rupee value shown under a stat label, e.g. "Balance" -> 230000 (paise). */
async function statPaise(page: Page, label: string): Promise<number> {
  const value = page
    .getByText(label, { exact: true })
    .first()
    .locator("xpath=following::*[contains(normalize-space(.), '₹') and not(*)][1]")
  const text = (await value.textContent()) ?? ""
  return Number(text.replace(/[^\d]/g, "")) * 100
}

test("a friend's fee, recorded by the class, earns the referrer ₹1,000", async ({ browser }) => {
  const referrer = await person(browser, 21)
  const friend = await person(browser, 22)
  const desk = await person(browser, 23)
  let referralCode = ""
  let couponCode = ""
  let balanceBefore = 0

  await test.step("the referrer finds their code and wallet balance", async () => {
    const { page } = referrer
    await signIn(page, REFERRER, /\/student$/)
    await page.goto("/student/referrals")
    const code = page
      .getByText("Your code", { exact: true })
      .locator("xpath=following-sibling::*[1]")
    referralCode = ((await code.textContent()) ?? "").trim()
    expect(referralCode).toMatch(/^[A-Z]{2,8}[0-9A-HJKMNP-TV-Z]{4}$/)
    await page.goto("/student/wallet")
    balanceBefore = await statPaise(page, "Balance")
  })

  await test.step("the friend opens the share link and signs up with the code filled in", async () => {
    const { page } = friend
    await page.goto(`/r/${referralCode}`)
    await expect(page).toHaveURL(new RegExp(`/signup\\?ref=${referralCode}$`))
    await expect(page.getByLabel("Referral code (optional)")).toHaveValue(referralCode)
    await page.getByLabel("Full name").fill(FRIEND.name)
    await page.getByLabel("Email").fill(FRIEND.email)
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD)
    await page.getByRole("button", { name: "Create account" }).click()
    await expect(page).toHaveURL(/\/student$/)
  })

  await test.step("the friend gets a coupon at Vidya Academy", async () => {
    const { page } = friend
    await page.goto("/classes/vidya-academy")
    await page.getByLabel("Your mobile number").fill(FRIEND_PHONE)
    await page.getByRole("button", { name: "Get my coupon" }).click()
    await expect(page).toHaveURL(/\/student\/coupons\/[0-9a-f-]{36}\?new=1$/)
    await expect(page.getByText("Your coupon is ready")).toBeVisible()
    const heading = (await page.locator("h1").first().textContent()) ?? ""
    couponCode = COUPON_CODE.exec(heading)?.[0] ?? ""
    expect(couponCode).toMatch(COUPON_CODE)
  })

  await test.step("the front desk checks the coupon and the friend's ID", async () => {
    const { page } = desk
    await signIn(page, FRONT_DESK, /\/class$/)
    await page.goto(`/class/verify?code=${couponCode}`)
    const coupon = page.getByRole("article", { name: `Coupon ${couponCode}` })
    await expect(coupon).toBeVisible()
    await expect(coupon).toContainText(FRIEND.name)
    await coupon.getByLabel(/I’ve checked a photo ID/).check()
    await coupon.getByRole("button", { name: "Mark applied" }).click()
    await expect(page.getByText(/Marked as applied/).first()).toBeVisible()
  })

  await test.step("the class admits the friend and records the fee", async () => {
    const { page } = desk
    await page.getByRole("link", { name: "Open lead" }).first().click()
    await expect(page).toHaveURL(/\/class\/admissions\/[0-9a-f-]{36}$/)
    await page.getByRole("button", { name: "Mark admitted" }).click()
    await expect(page.getByText(/Marked as admitted/).first()).toBeVisible()
    // The amount is filled in with the coupon fee; the class adds its receipt number.
    await expect(page.getByLabel("Amount collected (₹)")).not.toHaveValue("")
    await page.getByLabel("Receipt number").fill(`PW-${stamp}`)
    await page.getByRole("button", { name: "Record fee paid" }).click()
    await expect(page.getByText("Fee recorded. The admission is complete.").first()).toBeVisible()
  })

  await test.step("the friend's coupon shows fee paid", async () => {
    const { page } = friend
    await page.reload()
    await expect(page.getByText("Fee paid", { exact: true }).first()).toBeVisible()
  })

  await test.step("the referrer has ₹1,000 more, on hold, and was told", async () => {
    const { page } = referrer
    await page.goto("/student/wallet")
    await expect(page.getByText("Reward: Playwright F. paid their fee")).toBeVisible()
    const row = page.getByRole("row", { name: /Reward: Playwright F\. paid their fee/ })
    await expect(row).toContainText("+₹1,000")
    await expect(row).toContainText(/Available from/)
    expect(await statPaise(page, "Balance")).toBe(balanceBefore + 100_000)

    await page.goto("/student/notifications")
    await expect(page.getByText("You earned ₹1,000").first()).toBeVisible()
    await expect(page.getByText(/Playwright paid their fee at Vidya Academy/).first()).toBeVisible()
  })

  await Promise.all([referrer.context.close(), friend.context.close(), desk.context.close()])
})
