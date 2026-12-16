// No "server-only" import: the seed runs this outside Next.js. It only reads and writes
// through the client it is given and holds no secrets.
import { Prisma } from "@/generated/prisma/client"
import type { FraudSignal } from "@/generated/prisma/enums"
import { FRAUD_RULES } from "@/lib/fraud"
import { formatINR } from "@/lib/format"
import { recordActivity, SYSTEM_ACTIVITY_ACTOR } from "@/server/activity/log"

/**
 * Automatic warning signs for the fraud queue. Each rule is one query; each finding
 * becomes an OPEN flag with a dedupe key, so running the scan again (the daily job, or
 * "Check now" in the admin panel) never raises the same finding twice, and a dismissed
 * finding stays dismissed. Rules that look at a period (declines, report counts,
 * referral bursts) can raise again in a later IST month.
 */

type Client = Pick<Prisma.TransactionClient, "$queryRaw" | "fraudFlag" | "activityEvent">

export type AutomaticFlag = {
  signal: Exclude<FraudSignal, "MANUAL">
  dedupeKey: string
  summary: string
  evidence?: Prisma.InputJsonObject
  partnerId?: string | null
  enrollmentId?: string | null
  studentId?: string | null
  referralId?: string | null
  payoutId?: string | null
}

const DAY_MS = 24 * 60 * 60 * 1000
const IST_OFFSET_MS = 330 * 60 * 1000
/** Addresses every local request shares; never evidence of anything. */
const LOOPBACK = ["127.0.0.1", "::1", "::ffff:127.0.0.1", ""]

const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS)
const monthKey = (now: Date) => new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 7)
const percent = (share: number) => `${Math.round(share * 100)}%`

/**
 * Inserts flags that aren't already in the queue. Returns how many were new.
 * `at` is only used when the seed backdates events; the database otherwise stamps its own time.
 */
export async function raiseAutomaticFlags(client: Client, flags: AutomaticFlag[], at?: Date) {
  if (flags.length === 0) return 0
  const raised = await client.fraudFlag.createManyAndReturn({
    data: flags.map((flag) => ({
      ...(at ? { createdAt: at } : {}),
      signal: flag.signal,
      dedupeKey: flag.dedupeKey,
      summary: flag.summary.length > 500 ? `${flag.summary.slice(0, 497)}…` : flag.summary,
      evidence: flag.evidence,
      partnerId: flag.partnerId ?? null,
      enrollmentId: flag.enrollmentId ?? null,
      studentId: flag.enrollmentId ? null : (flag.studentId ?? null),
      referralId: flag.referralId ?? null,
      payoutId: flag.payoutId ?? null,
    })),
    skipDuplicates: true,
    select: { id: true, signal: true, summary: true, partnerId: true },
  })
  // Each new flag in the activity log, raised by the system.
  await recordActivity(
    client,
    raised.map((flag) => ({
      action: "FRAUD_FLAG_RAISED" as const,
      actor: SYSTEM_ACTIVITY_ACTOR,
      target: { type: "FRAUD_FLAG" as const, id: flag.id },
      partnerId: flag.partnerId,
      details: { signal: flag.signal, summary: flag.summary },
      ...(at ? { at } : {}),
    })),
  )
  return raised.length
}

async function declineRate(client: Client, now: Date): Promise<AutomaticFlag[]> {
  const rows = await client.$queryRaw<
    { partner_id: string; name: string; applied: number; lost: number }[]
  >`
    SELECT p.id AS partner_id, p.name, count(*)::int AS applied,
           count(*) FILTER (WHERE e.status IN ('REJECTED', 'CANCELLED') AND e.fee_paid_at IS NULL)::int AS lost
    FROM enrollments e
    JOIN class_partners p ON p.id = e.partner_id
    WHERE e.applied_at >= ${daysAgo(now, FRAUD_RULES.declineWindowDays)} AND p.status = 'ACTIVE'
    GROUP BY p.id, p.name`
  return rows
    .filter(
      (row) =>
        row.lost >= FRAUD_RULES.declineMin && row.lost / row.applied >= FRAUD_RULES.declineShare,
    )
    .map((row) => ({
      signal: "HIGH_DECLINE_RATE",
      dedupeKey: `decline:${row.partner_id}:${monthKey(now)}`,
      summary: `${row.name} declined or lost ${row.lost} of the ${row.applied} students who applied in the last ${FRAUD_RULES.declineWindowDays} days (${percent(row.lost / row.applied)}). Check whether they were admitted outside ClassRefer.`,
      evidence: { applied: row.applied, lost: row.lost, windowDays: FRAUD_RULES.declineWindowDays },
      partnerId: row.partner_id,
    }))
}

async function admittedNoFee(client: Client, now: Date): Promise<AutomaticFlag[]> {
  const rows = await client.$queryRaw<
    { id: string; admitted_at: Date; class_name: string; student: string; course: string }[]
  >`
    SELECT e.id, e.admitted_at, p.name AS class_name, u.name AS student, c.title AS course
    FROM enrollments e
    JOIN class_partners p ON p.id = e.partner_id
    JOIN courses c ON c.id = e.course_id
    JOIN student_profiles sp ON sp.id = e.student_id
    JOIN users u ON u.id = sp.user_id
    WHERE e.status = 'ADMITTED' AND e.admitted_at <= ${daysAgo(now, FRAUD_RULES.admittedNoFeeDays)}`
  return rows.map((row) => {
    const days = Math.floor((now.getTime() - row.admitted_at.getTime()) / DAY_MS)
    return {
      signal: "ADMITTED_NO_FEE",
      dedupeKey: `admitted-no-fee:${row.id}`,
      summary: `${row.class_name} admitted ${row.student} to ${row.course} ${days} days ago and hasn't recorded a fee.`,
      evidence: { admittedAt: row.admitted_at.toISOString(), days },
      enrollmentId: row.id,
    }
  })
}

async function overcharged(client: Client): Promise<AutomaticFlag[]> {
  const rows = await client.$queryRaw<
    {
      id: string
      collected: number
      coupon_fee: number
      class_name: string
      student: string
      course: string
    }[]
  >`
    SELECT e.id, e.amount_collected_paise AS collected, cp.final_fee_paise AS coupon_fee,
           p.name AS class_name, u.name AS student, c.title AS course
    FROM enrollments e
    JOIN coupons cp ON cp.enrollment_id = e.id
    JOIN class_partners p ON p.id = e.partner_id
    JOIN courses c ON c.id = e.course_id
    JOIN student_profiles sp ON sp.id = e.student_id
    JOIN users u ON u.id = sp.user_id
    WHERE e.amount_collected_paise > cp.final_fee_paise`
  return rows.map((row) => overchargedFlag(row))
}

export function overchargedFlag(row: {
  id: string
  collected: number
  coupon_fee: number
  class_name: string
  student: string
  course: string
}): AutomaticFlag {
  return {
    signal: "OVERCHARGED",
    dedupeKey: `overcharged:${row.id}`,
    summary: `${row.class_name} recorded ${formatINR(row.collected)} from ${row.student} for ${row.course}. The coupon fee was ${formatINR(row.coupon_fee)}, so that's ${formatINR(row.collected - row.coupon_fee)} more.`,
    evidence: { collectedPaise: row.collected, couponFeePaise: row.coupon_fee },
    enrollmentId: row.id,
  }
}

async function sharedUpi(client: Client): Promise<AutomaticFlag[]> {
  const rows = await client.$queryRaw<
    { upi: string; students: number; names: string[]; payout_id: string; student_id: string }[]
  >`
    WITH shared AS (
      SELECT lower(payout_upi_id) AS upi
      FROM wallet_transactions
      WHERE type = 'PAYOUT'
      GROUP BY lower(payout_upi_id)
      HAVING count(DISTINCT student_id) >= 2
    )
    SELECT s.upi,
           count(DISTINCT w.student_id)::int AS students,
           array_agg(DISTINCT u.name) AS names,
           (array_agg(w.id ORDER BY w.created_at DESC))[1] AS payout_id,
           (array_agg(w.student_id ORDER BY w.created_at DESC))[1] AS student_id
    FROM shared s
    JOIN wallet_transactions w ON w.type = 'PAYOUT' AND lower(w.payout_upi_id) = s.upi
    JOIN student_profiles sp ON sp.id = w.student_id
    JOIN users u ON u.id = sp.user_id
    GROUP BY s.upi`
  return rows.map((row) => ({
    signal: "SHARED_UPI",
    // A new student using the same ID raises it again.
    dedupeKey: `shared-upi:${row.upi}:${row.students}`,
    summary: `UPI ID ${row.upi} is on payout requests from ${row.students} different students: ${row.names.join(", ")}.`,
    evidence: { upiId: row.upi, students: row.students, names: row.names },
    payoutId: row.payout_id,
    studentId: row.student_id,
  }))
}

// ---------------------------------------------------------------------------
// Referral rules. Each can run for every referral (the daily scan) or for a few
// (at sign-in and when the friend's fee is paid, see checkReferralSignals).
// ---------------------------------------------------------------------------

function onlyReferrals(referralIds: readonly string[] | undefined) {
  return referralIds ? Prisma.sql`AND r.id IN (${Prisma.join(referralIds)})` : Prisma.empty
}

async function sameIpReferral(
  client: Client,
  referralIds?: readonly string[],
): Promise<AutomaticFlag[]> {
  const rows = await client.$queryRaw<
    { id: string; referrer_id: string; referrer: string; referee: string; ip: string }[]
  >`
    SELECT DISTINCT ON (r.id) r.id, r.referrer_id, ua.name AS referrer, ub.name AS referee,
           s1.ip_address AS ip
    FROM referrals r
    JOIN student_profiles a ON a.id = r.referrer_id
    JOIN student_profiles b ON b.id = r.referee_id
    JOIN users ua ON ua.id = a.user_id
    JOIN users ub ON ub.id = b.user_id
    JOIN sessions s1 ON s1.user_id = a.user_id
    JOIN sessions s2 ON s2.user_id = b.user_id AND s2.ip_address = s1.ip_address
    WHERE r.status <> 'VOID' AND s1.ip_address IS NOT NULL
      AND NOT (s1.ip_address = ANY (${LOOPBACK})) ${onlyReferrals(referralIds)}
    ORDER BY r.id, s1.created_at DESC`
  return rows.map((row) => ({
    signal: "SAME_IP_REFERRAL",
    dedupeKey: `same-ip:${row.id}`,
    summary: `${row.referrer} and the friend they referred, ${row.referee}, signed in from the same IP address (${row.ip}).`,
    evidence: { ip: row.ip },
    referralId: row.id,
    studentId: row.referrer_id,
  }))
}

/**
 * The same device ID cookie, or the same browser traits from the same IP address (a
 * device whose cookies were cleared). Traits alone aren't enough: many phones of one
 * model in one city share them.
 */
async function sameDeviceReferral(
  client: Client,
  referralIds?: readonly string[],
): Promise<AutomaticFlag[]> {
  const rows = await client.$queryRaw<
    { id: string; referrer_id: string; referrer: string; referee: string; same_id: boolean }[]
  >`
    SELECT DISTINCT ON (r.id) r.id, r.referrer_id, ua.name AS referrer, ub.name AS referee,
           (d1.device_hash = d2.device_hash) AS same_id
    FROM referrals r
    JOIN student_profiles a ON a.id = r.referrer_id
    JOIN student_profiles b ON b.id = r.referee_id
    JOIN users ua ON ua.id = a.user_id
    JOIN users ub ON ub.id = b.user_id
    JOIN device_sightings d1 ON d1.user_id = a.user_id
    JOIN device_sightings d2 ON d2.user_id = b.user_id
      AND (d2.device_hash = d1.device_hash
           OR (d2.traits_hash = d1.traits_hash AND d2.ip_address = d1.ip_address
               AND NOT (d2.ip_address = ANY (${LOOPBACK}))))
    WHERE r.status <> 'VOID' ${onlyReferrals(referralIds)}
    ORDER BY r.id, (d1.device_hash = d2.device_hash) DESC`
  return rows.map((row) => ({
    signal: "SAME_DEVICE_REFERRAL",
    dedupeKey: `same-device:${row.id}`,
    summary: row.same_id
      ? `${row.referrer} and the friend they referred, ${row.referee}, signed in on the same device.`
      : `${row.referrer} and the friend they referred, ${row.referee}, signed in from a device with the same screen, time zone and language, on the same IP address.`,
    evidence: { match: row.same_id ? "device-id" : "traits-and-ip" },
    referralId: row.id,
    studentId: row.referrer_id,
  }))
}

/** The referred friend's email delivers to the same mailbox as another account's. */
async function sameMailbox(
  client: Client,
  referralIds?: readonly string[],
): Promise<AutomaticFlag[]> {
  const rows = await client.$queryRaw<
    {
      id: string
      referrer_id: string
      referee: string
      referee_email: string
      other: string
      other_email: string
    }[]
  >`
    SELECT DISTINCT ON (r.id) r.id, r.referrer_id, ub.name AS referee, ub.email AS referee_email,
           o.name AS other, o.email AS other_email
    FROM referrals r
    JOIN student_profiles b ON b.id = r.referee_id
    JOIN users ub ON ub.id = b.user_id
    JOIN users o ON o.id <> ub.id AND cr_mailbox(o.email) = cr_mailbox(ub.email)
    WHERE r.status <> 'VOID' ${onlyReferrals(referralIds)}
    ORDER BY r.id, o.created_at`
  return rows.map((row) => ({
    signal: "SAME_MAILBOX",
    dedupeKey: `same-mailbox:${row.id}`,
    summary: `${row.referee} signed up as ${row.referee_email}, which delivers to the same mailbox as another account: ${row.other} (${row.other_email}).`,
    evidence: { refereeEmail: row.referee_email, otherEmail: row.other_email },
    referralId: row.id,
    studentId: row.referrer_id,
  }))
}

/** The friend's phone number is in a UPI ID the referrer withdraws to, or the reverse. */
async function phoneInUpi(
  client: Client,
  referralIds?: readonly string[],
): Promise<AutomaticFlag[]> {
  const rows = await client.$queryRaw<
    {
      id: string
      referrer_id: string
      referrer: string
      referee: string
      upi: string
      owner: "referrer" | "referee"
    }[]
  >`
    SELECT DISTINCT ON (r.id) r.id, r.referrer_id, ua.name AS referrer, ub.name AS referee,
           w.payout_upi_id AS upi,
           CASE WHEN w.student_id = a.id THEN 'referrer' ELSE 'referee' END AS owner
    FROM referrals r
    JOIN student_profiles a ON a.id = r.referrer_id
    JOIN student_profiles b ON b.id = r.referee_id
    JOIN users ua ON ua.id = a.user_id
    JOIN users ub ON ub.id = b.user_id
    JOIN wallet_transactions w ON w.type = 'PAYOUT' AND (
         (w.student_id = a.id AND b.phone IS NOT NULL
          AND position(right(b.phone, 10) IN w.payout_upi_id) > 0)
      OR (w.student_id = b.id AND a.phone IS NOT NULL
          AND position(right(a.phone, 10) IN w.payout_upi_id) > 0))
    WHERE r.status <> 'VOID' ${onlyReferrals(referralIds)}
    ORDER BY r.id, w.created_at DESC`
  return rows.map((row) => ({
    signal: "PHONE_IN_UPI",
    dedupeKey: `phone-in-upi:${row.id}`,
    summary:
      row.owner === "referrer"
        ? `${row.referrer} asked for a payout to ${row.upi}, which contains the phone number of ${row.referee}, the friend they referred.`
        : `${row.referee} asked for a payout to ${row.upi}, which contains the phone number of ${row.referrer}, who referred them.`,
    evidence: { upiId: row.upi, owner: row.owner },
    referralId: row.id,
    studentId: row.referrer_id,
  }))
}

/**
 * The referral rules for a few referrals: when someone in them signs in, and when the
 * friend's fee is paid (in the same transaction, so a flagged reward is held from the
 * moment it's credited). Returns how many flags were new.
 */
export async function checkReferralSignals(client: Client, referralIds: readonly string[]) {
  if (referralIds.length === 0) return 0
  const findings = (
    await Promise.all([
      sameIpReferral(client, referralIds),
      sameDeviceReferral(client, referralIds),
      sameMailbox(client, referralIds),
      phoneInUpi(client, referralIds),
    ])
  ).flat()
  return raiseAutomaticFlags(client, findings)
}

async function referralBurst(client: Client, now: Date): Promise<AutomaticFlag[]> {
  const rows = await client.$queryRaw<{ referrer_id: string; name: string; paid: number }[]>`
    SELECT r.referrer_id, u.name, count(*)::int AS paid
    FROM referrals r
    JOIN student_profiles sp ON sp.id = r.referrer_id
    JOIN users u ON u.id = sp.user_id
    WHERE r.status IN ('QUALIFIED', 'CAP_REACHED')
      AND r.qualified_at >= ${daysAgo(now, FRAUD_RULES.referralBurstDays)}
    GROUP BY r.referrer_id, u.name
    HAVING count(*) >= ${FRAUD_RULES.referralBurstMin}`
  return rows.map((row) => ({
    signal: "REFERRAL_BURST",
    dedupeKey: `referral-burst:${row.referrer_id}:${monthKey(now)}`,
    summary: `${row.paid} of ${row.name}'s referred friends paid their fees in the last ${FRAUD_RULES.referralBurstDays} days.`,
    evidence: { paid: row.paid, windowDays: FRAUD_RULES.referralBurstDays },
    studentId: row.referrer_id,
  }))
}

async function wrongFeeReports(client: Client, now: Date): Promise<AutomaticFlag[]> {
  const rows = await client.$queryRaw<{ partner_id: string; name: string; reports: number }[]>`
    SELECT e.partner_id, p.name, count(*)::int AS reports
    FROM disputes d
    JOIN enrollments e ON e.id = d.enrollment_id
    JOIN class_partners p ON p.id = e.partner_id
    WHERE d.category = 'WRONG_FEE'
      AND d.created_at >= ${daysAgo(now, FRAUD_RULES.wrongFeeWindowDays)}
    GROUP BY e.partner_id, p.name
    HAVING count(*) >= ${FRAUD_RULES.wrongFeeReportsMin}`
  return rows.map((row) => ({
    signal: "WRONG_FEE_REPORTS",
    dedupeKey: `wrong-fee:${row.partner_id}:${monthKey(now)}`,
    summary: `${row.reports} students reported that ${row.name} charged a different fee in the last ${FRAUD_RULES.wrongFeeWindowDays} days.`,
    evidence: { reports: row.reports, windowDays: FRAUD_RULES.wrongFeeWindowDays },
    partnerId: row.partner_id,
  }))
}

export type FraudScanReport = { found: number; raised: number }

/** Runs every rule and queues what's new. Safe to repeat and to run in parallel. */
export async function detectFraudSignals(client: Client, now: Date): Promise<FraudScanReport> {
  const findings = (
    await Promise.all([
      declineRate(client, now),
      admittedNoFee(client, now),
      overcharged(client),
      sharedUpi(client),
      sameIpReferral(client),
      sameDeviceReferral(client),
      sameMailbox(client),
      phoneInUpi(client),
      referralBurst(client, now),
      wrongFeeReports(client, now),
    ])
  ).flat()
  const raised = await raiseAutomaticFlags(client, findings, now)
  return { found: findings.length, raised }
}
