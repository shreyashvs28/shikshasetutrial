import { createHash, timingSafeEqual } from "node:crypto"

import { connection } from "next/server"

import { env } from "@/env/server"
import { runDailyJob } from "@/server/jobs/daily"
import { reportError } from "@/server/monitoring"

/** Seconds the platform lets this run. The job stops starting new work well before. */
export const maxDuration = 60

const NO_STORE = { "Cache-Control": "no-store" }

/** Constant-time comparison of the Authorization header with the expected value. */
function isAuthorized(header: string | null, secret: string): boolean {
  if (!header) return false
  const digest = (value: string) => createHash("sha256").update(value).digest()
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`))
}

/**
 * The daily job (src/server/jobs/daily.ts): expires unused coupons past their date,
 * sends expiring-soon reminders, runs the fraud checks and sends every email that's due.
 * Vercel Cron calls it on the schedule in vercel.json with
 * `Authorization: Bearer $CRON_SECRET`. Safe to call again at any time; a repeat run
 * only picks up what is left.
 */
export async function GET(request: Request) {
  await connection()

  if (!env.CRON_SECRET) {
    await reportError(new Error("CRON_SECRET is not set, the daily job refused to run"), {
      source: "job",
      job: "daily",
    })
    return Response.json({ error: "Not configured" }, { status: 503, headers: NO_STORE })
  }
  if (!isAuthorized(request.headers.get("authorization"), env.CRON_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE })
  }

  try {
    const report = await runDailyJob({ couponBudgetMs: 30_000, emailBudgetMs: 15_000 })
    // eslint-disable-next-line no-console -- one summary line per run, for the cron log
    console.info("[jobs] expire-coupons", report)
    // Work that failed is retried by the next run; a 500 makes it visible in the cron log.
    const failed = report.failed > 0 || "error" in report.fraud || "error" in report.emails
    if (failed) {
      await reportError(new Error("Daily job finished with failures"), {
        source: "job",
        job: "daily",
        couponsFailed: report.failed,
        fraud: "error" in report.fraud ? "failed" : "ok",
        emails: "error" in report.emails ? "failed" : "ok",
      })
    }
    return Response.json(report, { status: failed ? 500 : 200, headers: NO_STORE })
  } catch (error) {
    await reportError(error, { source: "job", job: "daily" })
    return Response.json({ error: "Job failed" }, { status: 500, headers: NO_STORE })
  }
}
