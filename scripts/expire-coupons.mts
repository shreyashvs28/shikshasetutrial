/**
 * Runs the daily job once (expire lapsed coupons, send expiring-soon reminders, run the
 * fraud queue's automatic checks, send due emails) against the database in your env
 * files, without starting the app.
 * Usage: npm run jobs:expire-coupons
 *
 * The npm script runs this with the "react-server" export condition, so the app's
 * server-only modules load outside Next.js.
 */
import nextEnv from "@next/env"
nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", {
  info: () => {},
  error: console.error,
})
// Imported after the env files are loaded: the app validates them on import.
const { runDailyJob } = await import("../src/server/jobs/daily.ts")
const report = await runDailyJob({ couponBudgetMs: 10 * 60 * 1000, emailBudgetMs: 5 * 60 * 1000 })
console.log(
  `Expired ${report.expired}, skipped ${report.skipped}, failed ${report.failed}, ` +
    `reminded ${report.reminded} in ${report.durationMs} ms` +
    (report.complete ? "." : ". Time budget ran out; run it again to continue."),
)
console.log(
  "error" in report.fraud
    ? `Fraud checks failed: ${report.fraud.error}`
    : `Fraud checks: ${report.fraud.found} findings, ${report.fraud.raised} new in the queue.`,
)
console.log(
  "error" in report.emails
    ? `Emails failed: ${report.emails.error}`
    : `Emails: ${report.emails.sent} sent, ${report.emails.skipped} not sent (settings or unconfirmed address), ${report.emails.retrying} to retry, ${report.emails.failed} failed.`,
)
process.exit(report.failed > 0 ? 1 : 0)
