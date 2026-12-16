/**
 * Creates the admin account for an ADMIN_EMAILS address and emails it a link to set a
 * password. For a fresh production database, where the seed never runs.
 *
 * Usage: npm run admin:create -- <email> ["Full name"]
 *
 * - The address must be on ADMIN_EMAILS (the app refuses admin access otherwise).
 * - If the admin account already exists, it just sends a new link.
 * - It refuses an address that already belongs to a student or class account: give the
 *   admin a dedicated address.
 * - After setting the password, the admin signs in and must set up two-factor
 *   authentication at /admin/security before anything else.
 *
 * Runs against the database and Resend account in your env files (or the environment),
 * so for production run it with the production values. The link lasts one hour; if it
 * expires, use "Forgot password" on the sign-in page or run this again.
 */
import nextEnv from "@next/env"

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", {
  info: () => {},
  error: console.error,
})

const [rawEmail, ...nameParts] = process.argv.slice(2)
const email = rawEmail?.trim().toLowerCase() ?? ""
const name = nameParts.join(" ").trim() || "ClassRefer Admin"

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: npm run admin:create -- <email> ["Full name"]')
  process.exit(2)
}

// Imported after the env files are loaded: the app validates them on import.
const { env } = await import("../src/env/server.ts")
const { db } = await import("../src/server/db/index.ts")
const { describeDatabase } = await import("../src/server/db/connection.ts")
const { auth } = await import("../src/server/auth/index.ts")

if (!env.ADMIN_EMAILS.includes(email)) {
  console.error(
    `${email} is not on ADMIN_EMAILS (${env.ADMIN_EMAILS.join(", ")}).\n` +
      "Add it there first (and redeploy, so the app sees it), then run this again.",
  )
  process.exit(1)
}

console.log(`Database: ${describeDatabase(env.DATABASE_URL)}`)
console.log(`App URL:  ${env.BETTER_AUTH_URL}`)

const existing = await db.user.findUnique({
  where: { email },
  select: { id: true, role: true, twoFactorEnabled: true },
})

if (existing && existing.role !== "ADMIN") {
  console.error(
    `${email} already belongs to a ${existing.role.toLowerCase()} account. ` +
      "Use a separate address for the admin.",
  )
  await db.$disconnect()
  process.exit(1)
}

if (existing) {
  console.log(
    `Admin account already exists (two-factor ${existing.twoFactorEnabled ? "on" : "not set up yet"}).`,
  )
} else {
  // Same shape as the seed's admin: verified address, no password until the link is used.
  await db.user.create({ data: { name, email, emailVerified: true, role: "ADMIN" } })
  console.log(`Created the admin account for ${email}.`)
}

try {
  await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } })
  console.log(
    `Requested a password link for ${email} (valid for 1 hour). If an "[email] ... failed"\n` +
      "line follows, the email didn't go out: check RESEND_API_KEY, EMAIL_FROM and the\n" +
      "domain in Resend, then run this again.\n" +
      "Next: open the link, choose a password, sign in, and set up two-factor at /admin/security.",
  )
} catch (error) {
  console.error("Could not send the password link:", error)
  console.error(`Open ${env.BETTER_AUTH_URL}/forgot-password and enter ${email} instead.`)
  process.exitCode = 1
}

// The email may still be on its way (it's sent in the background); let it finish.
await new Promise((resolve) => setTimeout(resolve, 3_000))
await db.$disconnect()
