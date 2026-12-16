import "server-only"

import { recordActivity, SYSTEM_ACTIVITY_ACTOR } from "@/server/activity/log"
import { db } from "@/server/db"
import { scanFraudSignals } from "@/server/fraud/review"
import { reportError } from "@/server/monitoring"
import { runDueDeliveries } from "@/server/notifications/deliver"

import { runCouponExpiryJob } from "./coupon-expiry"

/**
 * Everything the daily cron does, in order: expire lapsed coupons and send expiry
 * reminders, run the fraud queue's automatic rules, then send every email that is due
 * (new reminders, and retries of earlier failures). Each step's failure is reported and
 * doesn't stop the next. The run's counts go to the activity log.
 */
export async function runDailyJob(options: { couponBudgetMs: number; emailBudgetMs: number }) {
  const started = Date.now()
  const coupons = await runCouponExpiryJob({ timeBudgetMs: options.couponBudgetMs })

  let fraud: { found: number; raised: number } | { error: string }
  try {
    fraud = await scanFraudSignals()
  } catch (error) {
    await reportError(error, { source: "job", job: "daily", step: "fraud-scan" })
    fraud = { error: "Fraud scan failed" }
  }

  let emails: Awaited<ReturnType<typeof runDueDeliveries>> | { error: string }
  try {
    emails = await runDueDeliveries({ timeBudgetMs: options.emailBudgetMs })
  } catch (error) {
    await reportError(error, { source: "job", job: "daily", step: "emails" })
    emails = { error: "Email delivery failed" }
  }

  const report = { ...coupons, fraud, emails, totalMs: Date.now() - started }
  try {
    await recordActivity(db, {
      action: "DAILY_JOB_RAN",
      actor: SYSTEM_ACTIVITY_ACTOR,
      details: {
        expired: coupons.expired,
        skipped: coupons.skipped,
        failed: coupons.failed,
        reminded: coupons.reminded,
        complete: coupons.complete,
        fraudRaised: "raised" in fraud ? fraud.raised : null,
        emailsSent: "sent" in emails ? emails.sent : null,
        emailsFailed: "failed" in emails ? emails.failed : null,
        emailsRetrying: "retrying" in emails ? emails.retrying : null,
        durationMs: report.totalMs,
      },
    })
  } catch (error) {
    await reportError(error, { source: "job", job: "daily", step: "activity-log" })
  }
  return report
}
