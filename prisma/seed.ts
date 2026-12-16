/**
 * Seeds a development database with fictional Pune data (see seed-data.ts).
 *
 *   npm run db:seed
 *
 * Every write goes through the database's integrity rules: statuses change by
 * inserting status_history rows, coupon prices are snapshotted by the database,
 * wallet balances are maintained by the ledger trigger. The whole seed runs in one
 * transaction, so it either completes or leaves the database untouched.
 *
 * Safety: refuses to run with NODE_ENV=production, and refuses to wipe a database
 * that contains users the seed did not create unless SEED_ALLOW_WIPE=1 is set.
 *
 * Sign-in: set SEED_DEMO_PASSWORD to give every fictional student and class account
 * that password. The admin account (first ADMIN_EMAILS address) never gets one; use
 * "Forgot password" to set it.
 */
import { createHash } from "node:crypto"

import nextEnv from "@next/env"
import { PrismaPg } from "@prisma/adapter-pg"
import { hashPassword } from "better-auth/crypto"

import { PrismaClient, type Prisma } from "../src/generated/prisma/client.ts"
import type { AdminActionType, AdminTarget } from "../src/generated/prisma/enums.ts"
import { generateCouponCode, generateReferralCode, type RandomBytes } from "../src/lib/codes.ts"
import { DISPUTE_CATEGORY_META } from "../src/lib/disputes.ts"
import { formatDate, formatINR } from "../src/lib/format.ts"
import {
  isReferralTier,
  nextReferralTier,
  REFERRAL_REWARD_PAISE,
  REFERRAL_TIER_BADGE,
  REFERRAL_TIER_BONUS_PAISE,
  REWARD_HOLD_DAYS,
} from "../src/lib/referrals.ts"
import { NOTIFICATION_CATEGORY } from "../src/lib/notifications.ts"
import { type ActivityEntry, recordActivity } from "../src/server/activity/log.ts"
import { describeDatabase, pgPoolConfig } from "../src/server/db/connection.ts"
import { detectFraudSignals } from "../src/server/fraud/signals.ts"
import {
  COURSES,
  DISPUTES,
  JOURNEYS,
  MANUAL_FLAGS,
  PARTNERS,
  EMAIL_OPT_OUTS,
  FAILED_EMAIL_STUDENT,
  PAYOUTS,
  PRICE_CHANGES,
  SHARED_DEVICES,
  STAFF,
  STUDENTS,
  VOIDED_REFERRALS,
  when,
  type Actor,
  type CourseRef,
  type JourneySeed,
  type PartnerKey,
  type StudentKey,
  type When,
} from "./seed-data.ts"

nextEnv.loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error })

type Tx = Prisma.TransactionClient
type NotificationRow = Prisma.NotificationCreateManyInput

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const IST_OFFSET = 330 * 60 * 1000

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD?.trim() || null
if (DEMO_PASSWORD && (DEMO_PASSWORD.length < 10 || DEMO_PASSWORD.length > 128)) {
  throw new Error("SEED_DEMO_PASSWORD must be 10 to 128 characters (the sign-in rule).")
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Deterministic byte source (mulberry32), so codes are the same on every run. */
function seededBytes(seed: number): RandomBytes {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (t ^ (t >>> 14)) >>> 0
  }
  return (length) => Uint8Array.from({ length }, () => next() & 0xff)
}

/**
 * The same id on every run for rows that public pages cache (classes, courses). The
 * catalog is cached for up to an hour and is only refreshed by admin edits, so after a
 * re-seed with fresh ids a cached class page would offer coupons for courses that no
 * longer exist. Formatted as an RFC 9562 version 8 ("custom") UUID.
 */
function stableId(kind: "class" | "course", key: string): string {
  const h = createHash("sha256").update(`classrefer-seed:${kind}:${key}`).digest("hex")
  const variant = ((Number.parseInt(h.charAt(16), 16) & 0x3) | 0x8).toString(16)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** Turns `when(daysAgo, "HH:MM")` (IST wall clock) into an instant before `now`. */
function makeClock(now: Date) {
  const istToday = new Date(now.getTime() + IST_OFFSET)
  return (w: When): Date => {
    const [hours = 0, minutes = 0] = w.time.split(":").map(Number)
    const istMidnightUtc = Date.UTC(
      istToday.getUTCFullYear(),
      istToday.getUTCMonth(),
      istToday.getUTCDate() - w.daysAgo,
    )
    const instant = istMidnightUtc + (hours * 60 + minutes) * 60_000 - IST_OFFSET
    return new Date(Math.min(instant, now.getTime() - HOUR))
  }
}

const firstName = (name: string) => name.replace(/^Dr\.\s+/, "").split(" ")[0] ?? name

const studentEmail = (name: string) =>
  `${name
    .toLowerCase()
    .replace(/[^a-z ]/g, "")
    .trim()
    .split(/\s+/)
    .join(".")}@example.com`

function adminEmail(): string {
  const first = process.env.ADMIN_EMAILS?.split(",")[0]?.trim().toLowerCase()
  return first || "admin@classrefer.example"
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

async function seed(tx: Tx, now: Date) {
  const at = makeClock(now)
  const random = seededBytes(20261124)
  const notifications: NotificationRow[] = []

  const notify = (row: Omit<NotificationRow, "readAt">) => {
    const created = row.createdAt instanceof Date ? row.createdAt : new Date(String(row.createdAt))
    // Older notifications have been read; the last three days are unread.
    const readAt =
      now.getTime() - created.getTime() > 3 * DAY ? new Date(created.getTime() + 2 * HOUR) : null
    notifications.push({ ...row, readAt })
  }

  // Activity log entries (sign-ups, sign-ins, requests, rewards...), written to the hash
  // chain in time order near the end, before the automatic fraud checks add theirs.
  const activity: (ActivityEntry & { at: Date })[] = []
  const logActivity = (entry: ActivityEntry & { at: Date }) => activity.push(entry)

  // The admin's own changes, written to the hash-chained audit log in time order at the end.
  type AdminEvent = {
    at: Date
    action: AdminActionType
    target: { type: AdminTarget; id: string }
    partnerId?: string | null
    reason?: string | null
    before?: Prisma.InputJsonObject
    after?: Prisma.InputJsonObject
  }
  const adminEvents: AdminEvent[] = []
  const audit = (event: AdminEvent) => adminEvents.push(event)

  // Database rules accept backdated event times only inside this transaction.
  await tx.$queryRaw`SELECT set_config('classrefer.allow_backdating', 'on', true)`
  await tx.$executeRaw`
    TRUNCATE TABLE admin_actions, activity_log, fraud_flags, notification_deliveries,
      notification_preferences, notifications, disputes, receipt_files, wallet_transactions,
      referrals, status_history, coupons, enrollments, courses, student_profiles,
      device_sightings, sessions, accounts, two_factors, verifications, rate_limits, users,
      class_partners
    RESTART IDENTITY CASCADE`

  // Optional shared password for the fictional seed accounts (never the admin).
  const demoPasswordHash = DEMO_PASSWORD ? await hashPassword(DEMO_PASSWORD) : null
  const withDemoPassword = (userId: string) =>
    demoPasswordHash
      ? tx.account.create({
          data: { userId, providerId: "credential", accountId: userId, password: demoPasswordHash },
        })
      : null

  // Admin ---------------------------------------------------------------------
  const adminCreated = at(when(170, "10:00"))
  const admin = await tx.user.create({
    data: {
      name: "ClassRefer Admin",
      email: adminEmail(),
      emailVerified: true,
      role: "ADMIN",
      createdAt: adminCreated,
      updatedAt: adminCreated,
    },
  })

  // Classes and courses --------------------------------------------------------
  const partners = new Map<PartnerKey, { id: string; name: string }>()
  for (const p of PARTNERS) {
    const created = at(p.joined)
    const row = await tx.classPartner.create({
      data: {
        id: stableId("class", p.slug),
        slug: p.slug,
        name: p.name,
        tagline: p.tagline,
        description: p.description,
        status: p.status,
        discountBps: p.discountBps,
        commissionBps: p.commissionBps,
        couponValidityDays: p.couponValidityDays,
        addressLine: p.addressLine,
        locality: p.locality,
        pincode: p.pincode,
        phone: p.phone,
        email: p.email,
        website: p.website,
        establishedYear: p.establishedYear,
        verifiedAt: p.verified ? at(p.verified) : null,
        createdAt: created,
        updatedAt: created,
      },
    })
    partners.set(p.key, { id: row.id, name: row.name })
    audit({
      at: created,
      action: "CLASS_CREATED",
      target: { type: "CLASS", id: row.id },
      partnerId: row.id,
      after: {
        name: p.name,
        slug: p.slug,
        status: "PENDING",
        discountBps: p.discountBps,
        commissionBps: p.commissionBps,
        couponValidityDays: p.couponValidityDays,
      },
    })
    if (p.verified) {
      audit({
        at: at(p.verified),
        action: "CLASS_APPROVED",
        target: { type: "CLASS", id: row.id },
        partnerId: row.id,
        before: { status: "PENDING" },
        after: { status: "ACTIVE" },
      })
    }
  }
  const partner = (key: PartnerKey) => {
    const found = partners.get(key)
    if (!found) throw new Error(`Unknown partner ${key}`)
    return found
  }

  const courses = new Map<CourseRef, { id: string; partnerId: string; title: string }>()
  for (const c of COURSES) {
    const p = PARTNERS.find((x) => x.key === c.partner)
    const created = at(p?.joined ?? when(150, "12:00"))
    const row = await tx.course.create({
      data: {
        id: stableId("course", `${c.partner}/${c.slug}`),
        partnerId: partner(c.partner).id,
        slug: c.slug,
        title: c.title,
        description: c.description,
        examTrack: c.examTrack,
        mode: c.mode,
        durationMonths: c.durationMonths,
        baseFeePaise: c.feeRupees * 100,
        batchStartsOn: c.batchStartsOn ? new Date(`${c.batchStartsOn}T00:00:00Z`) : null,
        createdAt: created,
        updatedAt: created,
      },
    })
    courses.set(`${c.partner}/${c.slug}`, {
      id: row.id,
      partnerId: row.partnerId,
      title: row.title,
    })
    audit({
      at: new Date(created.getTime() + 20 * 60_000),
      action: "COURSE_CREATED",
      target: { type: "COURSE", id: row.id },
      partnerId: row.partnerId,
      after: { title: c.title, slug: c.slug, baseFeePaise: c.feeRupees * 100, isActive: true },
    })
  }
  const course = (ref: CourseRef) => {
    const found = courses.get(ref)
    if (!found) throw new Error(`Unknown course ${ref}`)
    return found
  }

  // Class staff ----------------------------------------------------------------
  const staff = new Map<string, { id: string; partnerId: string }>()
  for (const s of STAFF) {
    const p = PARTNERS.find((x) => x.key === s.partner)
    const created = at(p?.joined ?? when(150, "12:00"))
    const row = await tx.user.create({
      data: {
        name: s.name,
        email: s.email,
        emailVerified: true,
        role: "CLASS",
        partnerId: partner(s.partner).id,
        partnerRole: s.role,
        createdAt: created,
        updatedAt: created,
      },
    })
    await withDemoPassword(row.id)
    staff.set(s.key, { id: row.id, partnerId: row.partnerId! })
    audit({
      at: new Date(created.getTime() + 40 * 60_000),
      action: "CLASS_ACCOUNT_CREATED",
      target: { type: "USER", id: row.id },
      partnerId: row.partnerId,
      after: { name: s.name, email: s.email, partnerRole: s.role },
    })
    audit({
      at: new Date(created.getTime() + 40 * 60_000),
      action: "CLASS_INVITE_SENT",
      target: { type: "USER", id: row.id },
      partnerId: row.partnerId,
    })
  }

  // Students -------------------------------------------------------------------
  type StudentRow = { userId: string; profileId: string; name: string; email: string }
  const students = new Map<StudentKey, StudentRow>()
  for (const s of STUDENTS) {
    const signedUp = at(s.signedUp)
    const email = studentEmail(s.name)
    const user = await tx.user.create({
      data: {
        name: s.name,
        email,
        emailVerified: true,
        role: "STUDENT",
        createdAt: signedUp,
        updatedAt: signedUp,
        studentProfile: {
          create: {
            phone: s.phone,
            dateOfBirth: new Date(`${s.dateOfBirth}T00:00:00Z`),
            locality: s.locality,
            currentStudy: s.currentStudy,
            targetExam: s.targetExam,
            referralCode: generateReferralCode(firstName(s.name), random),
            leaderboardOptIn: s.leaderboardOptIn ?? false,
            onboardedAt: new Date(signedUp.getTime() + 12 * 60_000),
            createdAt: signedUp,
            updatedAt: signedUp,
          },
        },
      },
      include: { studentProfile: true },
    })
    await withDemoPassword(user.id)
    students.set(s.key, {
      userId: user.id,
      profileId: user.studentProfile!.id,
      name: s.name,
      email,
    })
  }
  const student = (key: StudentKey) => {
    const found = students.get(key)
    if (!found) throw new Error(`Unknown student ${key}`)
    return found
  }

  // Referral sign-ups ------------------------------------------------------------
  const referralsByReferee = new Map<StudentKey, { id: string; referrer: StudentKey }>()
  for (const s of STUDENTS) {
    if (!s.referredBy) continue
    const signedUp = at(s.signedUp)
    const row = await tx.referral.create({
      data: {
        referrerId: student(s.referredBy).profileId,
        refereeId: student(s.key).profileId,
        createdAt: signedUp,
        updatedAt: signedUp,
      },
    })
    referralsByReferee.set(s.key, { id: row.id, referrer: s.referredBy })
    notify({
      userId: student(s.referredBy).userId,
      type: "REFERRAL_JOINED",
      title: `${firstName(s.name)} joined with your code`,
      body: `You'll earn ${formatINR(REFERRAL_REWARD_PAISE)} when ${firstName(s.name)} pays their fee at a partner class.`,
      href: "/student/referrals",
      dedupeKey: `referral-joined:${row.id}`,
      createdAt: signedUp,
    })
  }

  // Device sightings (fixed fake hashes; the app stores keyed hashes of the cookie) ------
  const seedHash = (label: string) =>
    createHash("sha256").update(`classrefer-seed:${label}`).digest("hex")
  const devices: Prisma.DeviceSightingCreateManyInput[] = STUDENTS.map((s, index) => {
    const firstSeenAt = at(s.signedUp)
    const lastSeenAt = at(when(index % 9, "19:30"))
    return {
      userId: student(s.key).userId,
      deviceHash: seedHash(`device:${s.key}`),
      traitsHash: seedHash(`traits:${s.key}`),
      ipAddress: `198.51.100.${10 + index}`,
      signIns: 2 + (index % 6),
      firstSeenAt,
      lastSeenAt: lastSeenAt > firstSeenAt ? lastSeenAt : firstSeenAt,
    }
  })
  for (const shared of SHARED_DEVICES) {
    const seenAt = at(shared.at)
    devices.push({
      userId: student(shared.student).userId,
      deviceHash: seedHash(`device:${shared.usesDeviceOf}`),
      traitsHash: seedHash(`traits:${shared.usesDeviceOf}`),
      ipAddress: `198.51.100.${10 + STUDENTS.findIndex((s) => s.key === shared.student)}`,
      signIns: 1,
      firstSeenAt: seenAt,
      lastSeenAt: seenAt,
    })
  }
  await tx.deviceSighting.createMany({ data: devices })

  // Account activity: sign-ups, confirmed emails, phones, the latest sign-in (from the
  // device sightings above), leaderboard opt-ins, and class invites accepted.
  const BROWSERS = [
    "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  ]
  STUDENTS.forEach((s, index) => {
    const row = student(s.key)
    const actor = { role: "STUDENT" as const, userId: row.userId }
    const signedUp = at(s.signedUp)
    const device = devices[index]!
    const request = { ip: device.ipAddress ?? null, userAgent: BROWSERS[index % BROWSERS.length]! }
    logActivity({
      action: "SIGNED_UP",
      actor,
      details: { method: "email", referralCode: null },
      ...request,
      at: signedUp,
    })
    logActivity({
      action: "EMAIL_VERIFIED",
      actor,
      ...request,
      at: new Date(signedUp.getTime() + 5 * 60_000),
    })
    logActivity({
      action: "PHONE_ADDED",
      actor,
      details: { phone: `${s.phone.slice(0, 5)}*****${s.phone.slice(-2)}` },
      ...request,
      at: new Date(signedUp.getTime() + 12 * 60_000),
    })
    if (s.leaderboardOptIn) {
      logActivity({
        action: "LEADERBOARD_CHANGED",
        actor,
        details: { shown: true },
        ...request,
        at: new Date(signedUp.getTime() + 2 * DAY),
      })
    }
    const lastSeen = device.lastSeenAt as Date
    if (lastSeen.getTime() > signedUp.getTime() + HOUR) {
      logActivity({
        action: "SIGNED_IN",
        actor,
        details: { method: "password" },
        ...request,
        at: lastSeen,
      })
    }
  })
  for (const shared of SHARED_DEVICES) {
    const index = STUDENTS.findIndex((s) => s.key === shared.usesDeviceOf)
    logActivity({
      action: "SIGNED_IN",
      actor: { role: "STUDENT", userId: student(shared.student).userId },
      details: { method: "password" },
      ip: `198.51.100.${10 + STUDENTS.findIndex((s) => s.key === shared.student)}`,
      userAgent: BROWSERS[index % BROWSERS.length]!,
      at: at(shared.at),
    })
  }
  // Someone tried Kabir's account with a wrong password, twice.
  for (const minutes of [0, 1]) {
    logActivity({
      action: "SIGN_IN_FAILED",
      actor: { role: "ANONYMOUS" },
      userId: student("kabir").userId,
      details: {
        reason: "INVALID_EMAIL_OR_PASSWORD",
        email: "ka***@example.com",
        knownAccount: true,
      },
      ip: "203.0.113.77",
      userAgent: BROWSERS[2]!,
      at: new Date(at(when(2, "23:40")).getTime() + minutes * 60_000),
    })
  }
  STAFF.forEach((s, index) => {
    const member = staff.get(s.key)!
    const p = PARTNERS.find((x) => x.key === s.partner)
    const invited = at(p?.joined ?? when(150, "12:00"))
    const actor = { role: "CLASS" as const, userId: member.id }
    const request = { ip: `192.0.2.${20 + index}`, userAgent: BROWSERS[2]! }
    logActivity({
      action: "CLASS_INVITE_ACCEPTED",
      actor,
      partnerId: member.partnerId,
      details: { otherSessionsSignedOut: true },
      ...request,
      at: new Date(invited.getTime() + 3 * HOUR),
    })
    logActivity({
      action: "SIGNED_IN",
      actor,
      partnerId: member.partnerId,
      details: { method: "password" },
      ...request,
      at: at(when(index % 4, "09:15")),
    })
  })

  // Coupon journeys, with price changes applied in time order ---------------------
  const priceChanges = PRICE_CHANGES.map((change) => ({ change, time: at(change.at) })).sort(
    (a, b) => a.time.getTime() - b.time.getTime(),
  )
  const applyPriceChangesUntil = async (limit: number) => {
    while (priceChanges.length > 0 && priceChanges[0]!.time.getTime() <= limit) {
      const { change, time } = priceChanges.shift()!
      if ("course" in change) {
        const target = course(change.course)
        const before = await tx.course.findUniqueOrThrow({
          where: { id: target.id },
          select: { baseFeePaise: true },
        })
        await tx.course.update({
          where: { id: target.id },
          data: { baseFeePaise: change.feeRupees * 100, updatedAt: time },
        })
        audit({
          at: time,
          action: "COURSE_CHANGED",
          target: { type: "COURSE", id: target.id },
          partnerId: target.partnerId,
          reason: change.reason,
          before: { baseFeePaise: before.baseFeePaise },
          after: { baseFeePaise: change.feeRupees * 100 },
        })
      } else {
        const target = partner(change.partner)
        const before = await tx.classPartner.findUniqueOrThrow({
          where: { id: target.id },
          select: { discountBps: true },
        })
        await tx.classPartner.update({
          where: { id: target.id },
          data: { discountBps: change.discountBps, updatedAt: time },
        })
        audit({
          at: time,
          action: "CLASS_TERMS_CHANGED",
          target: { type: "CLASS", id: target.id },
          partnerId: target.id,
          reason: change.reason,
          before: { discountBps: before.discountBps },
          after: { discountBps: change.discountBps },
        })
      }
    }
  }

  const resolveActor = (by: Actor, owner: StudentRow) => {
    if (by === "student") return { actorRole: "STUDENT" as const, actorId: owner.userId }
    if (by === "admin") return { actorRole: "ADMIN" as const, actorId: admin.id }
    const member = staff.get(by)
    if (!member) throw new Error(`Unknown staff member ${by}`)
    return { actorRole: "CLASS" as const, actorId: member.id }
  }

  type FeePaid = { enrollmentId: string; at: Date; partnerName: string }
  const firstFeePaid = new Map<StudentKey, FeePaid>()
  /** Latest enrollment per "student|course", for the problem reports below. */
  const journeyEnrollments = new Map<string, string>()

  const journeys = [...JOURNEYS].sort((a, b) => at(a.issued).getTime() - at(b.issued).getTime())
  for (const journey of journeys) {
    await runJourney(journey)
  }
  await applyPriceChangesUntil(now.getTime())

  // Problem reports, through the same database rules as the app ----------------------
  for (const d of DISPUTES) {
    const enrollmentId = journeyEnrollments.get(`${d.student}|${d.course}`)
    if (!enrollmentId) throw new Error(`No journey for dispute ${d.student} ${d.course}`)
    const owner = student(d.student)
    const target = course(d.course)
    const className = partners.get(d.course.split("/")[0] as PartnerKey)!.name
    const reportedAt = at(d.reported)
    const dispute = await tx.dispute.create({
      data: {
        enrollmentId,
        studentId: owner.profileId,
        category: d.category,
        message: d.message,
        createdAt: reportedAt,
      },
    })
    logActivity({
      action: "DISPUTE_OPENED",
      actor: { role: "STUDENT", userId: owner.userId },
      target: { type: "DISPUTE", id: dispute.id },
      partnerId: target.partnerId,
      details: { category: d.category, enrollmentId },
      at: reportedAt,
    })
    notify({
      userId: admin.id,
      type: "DISPUTE_OPENED",
      title: `${owner.name} reported a problem`,
      body: `${DISPUTE_CATEGORY_META[d.category].label}. ${className}, ${target.title}.`,
      href: `/admin/disputes/${dispute.id}`,
      dedupeKey: `dispute:${dispute.id}:opened`,
      createdAt: reportedAt,
    })
    if (d.closed) {
      const closedAt = at(d.closed.at)
      await tx.dispute.update({
        where: { id: dispute.id },
        data: {
          status: d.closed.outcome,
          resolution: d.closed.reply,
          closedById: admin.id,
          closedAt,
        },
      })
      audit({
        at: closedAt,
        action: "DISPUTE_CLOSED",
        target: { type: "DISPUTE", id: dispute.id },
        partnerId: target.partnerId,
        reason: d.closed.reply,
        before: { status: "OPEN" },
        after: { status: d.closed.outcome },
      })
      notify({
        userId: owner.userId,
        type: "DISPUTE_CLOSED",
        title:
          d.closed.outcome === "RESOLVED"
            ? `We’ve resolved your report about ${className}`
            : `We’ve closed your report about ${className}`,
        body: d.closed.reply,
        href: `/student/coupons/${enrollmentId}#problem-reports`,
        dedupeKey: `dispute:${dispute.id}:closed`,
        createdAt: closedAt,
      })
    }
  }

  async function runJourney(journey: JourneySeed) {
    const owner = student(journey.student)
    const target = course(journey.course)
    const className = partners.get(journey.course.split("/")[0] as PartnerKey)!.name
    const issuedAt = at(journey.issued)
    await applyPriceChangesUntil(issuedAt.getTime())

    const enrollment = await tx.enrollment.create({
      data: {
        studentId: owner.profileId,
        courseId: target.id,
        partnerId: target.partnerId,
        createdAt: issuedAt,
        updatedAt: issuedAt,
        coupon: { create: { code: generateCouponCode(random), issuedAt } },
        history: {
          create: {
            toStatus: "COUPON_ISSUED",
            actorRole: "STUDENT",
            actorId: owner.userId,
            createdAt: issuedAt,
          },
        },
      },
      include: { coupon: true },
    })
    const coupon = enrollment.coupon!
    const href = `/student/coupons/${enrollment.id}`
    journeyEnrollments.set(`${journey.student}|${journey.course}`, enrollment.id)

    notify({
      userId: owner.userId,
      type: "COUPON_ISSUED",
      title: `Your coupon for ${className} is ready`,
      body: `Show ${coupon.code} at the front desk before ${formatDate(coupon.expiresAt)}. You pay ${formatINR(coupon.finalFeePaise)} instead of ${formatINR(coupon.baseFeePaise)}.`,
      href,
      dedupeKey: `coupon:${enrollment.id}:1`,
      createdAt: issuedAt,
    })

    let status:
      "COUPON_ISSUED" | "APPLIED" | "ADMITTED" | "FEE_PAID" | "REJECTED" | "EXPIRED" | "CANCELLED" =
      "COUPON_ISSUED"
    let seq = 1
    for (const step of journey.steps) {
      seq += 1
      const eventAt =
        step.to === "EXPIRED" ? new Date(coupon.expiresAt.getTime() + 3 * HOUR) : at(step.at)
      const actor =
        step.to === "EXPIRED"
          ? { actorRole: "SYSTEM" as const, actorId: null }
          : resolveActor(step.by, owner)
      const amount =
        step.to === "FEE_PAID"
          ? step.amountRupees
            ? step.amountRupees * 100
            : coupon.finalFeePaise
          : null

      await tx.statusHistory.create({
        data: {
          enrollmentId: enrollment.id,
          fromStatus: status,
          toStatus: step.to,
          ...actor,
          note: "note" in step ? (step.note ?? null) : null,
          amountCollectedPaise: amount,
          receiptNumber: step.to === "FEE_PAID" ? step.receipt : null,
          createdAt: eventAt,
        },
      })
      if (actor.actorRole === "ADMIN") {
        audit({
          at: eventAt,
          action: "ENROLLMENT_STATUS_CHANGED",
          target: { type: "ENROLLMENT", id: enrollment.id },
          partnerId: target.partnerId,
          reason: "note" in step ? (step.note ?? null) : null,
          before: { status },
          after: { status: step.to, seq },
        })
      }
      status = step.to

      const message = {
        APPLIED: {
          title: `Coupon verified at ${className}`,
          body: `${className} verified your coupon for ${target.title}. They'll confirm your admission next.`,
        },
        ADMITTED: {
          title: "Admission confirmed",
          body: `${className} confirmed your admission to ${target.title}. Pay ${formatINR(coupon.finalFeePaise)} at the class to complete it.`,
        },
        FEE_PAID: {
          title: "Fee payment recorded",
          body: `${className} recorded your payment of ${formatINR(amount ?? coupon.finalFeePaise)}${step.to === "FEE_PAID" ? ` (receipt ${step.receipt})` : ""}. Your admission is complete.`,
        },
        REJECTED: {
          title: "Application not accepted",
          body: `${className}: ${"note" in step ? step.note : ""}`,
        },
        EXPIRED: {
          title: "Coupon expired",
          body: `Your coupon for ${target.title} at ${className} expired unused. You can generate a new one.`,
        },
        CANCELLED: {
          title: "Coupon cancelled",
          body:
            "by" in step && step.by === "student"
              ? `You cancelled your coupon for ${target.title}.`
              : `${"note" in step ? step.note : ""}`,
        },
      }[step.to]

      notify({
        userId: owner.userId,
        type: "COUPON_STATUS_CHANGED",
        ...message,
        href,
        dedupeKey: `coupon:${enrollment.id}:${seq}`,
        createdAt: eventAt,
      })

      if (step.to === "FEE_PAID" && !firstFeePaid.has(journey.student)) {
        firstFeePaid.set(journey.student, {
          enrollmentId: enrollment.id,
          at: eventAt,
          partnerName: className,
        })
      }
      if (
        step.to === "APPLIED" &&
        journey.steps.length === 1 &&
        now.getTime() - eventAt.getTime() > 7 * DAY
      ) {
        // Still waiting on the class after a week: remind the class.
        const classOwner = STAFF.find(
          (s) => s.partner === journey.course.split("/")[0] && s.role === "OWNER",
        )
        if (classOwner) {
          notify({
            userId: staff.get(classOwner.key)!.id,
            type: "ADMISSION_ACTION_NEEDED",
            title: `${owner.name} is waiting for an admission decision`,
            body: `Applied ${Math.floor((now.getTime() - eventAt.getTime()) / DAY)} days ago for ${target.title}. Mark them admitted or rejected.`,
            href: `/class/admissions/${enrollment.id}`,
            dedupeKey: `reminder:${enrollment.id}:applied-7d`,
            createdAt: new Date(eventAt.getTime() + 7 * DAY),
          })
        }
      }
    }

    if (status === "COUPON_ISSUED" && coupon.expiresAt.getTime() - now.getTime() < 2 * DAY) {
      notify({
        userId: owner.userId,
        type: "COUPON_EXPIRING",
        title: "Your coupon expires soon",
        body: `Use ${coupon.code} at ${className} before ${formatDate(coupon.expiresAt)} to keep your discount.`,
        href,
        dedupeKey: `expiring:${enrollment.id}`,
        createdAt: new Date(Math.min(coupon.expiresAt.getTime() - 2 * DAY, now.getTime() - HOUR)),
      })
    }
  }

  // Referral qualification (in payment order, which sets reward slot order) -----------
  const qualified = [...referralsByReferee.entries()]
    .map(([referee, referral]) => ({ referee, referral, paid: firstFeePaid.get(referee) }))
    .filter((r): r is typeof r & { paid: FeePaid } => r.paid !== undefined)
    .sort((a, b) => a.paid.at.getTime() - b.paid.at.getTime())

  type LedgerEvent = { time: Date; run: () => Promise<void> }
  const ledger: LedgerEvent[] = []
  const qualifiedCount = new Map<StudentKey, number>()

  for (const { referee, referral, paid } of qualified) {
    await tx.referral.update({
      where: { id: referral.id },
      data: {
        status: "QUALIFIED",
        qualifyingEnrollmentId: paid.enrollmentId,
        qualifiedAt: paid.at,
        updatedAt: paid.at,
      },
    })
    const referrer = student(referral.referrer)
    const availableAt = new Date(paid.at.getTime() + REWARD_HOLD_DAYS * DAY)
    ledger.push({
      time: paid.at,
      run: async () => {
        await tx.walletTransaction.create({
          data: {
            studentId: referrer.profileId,
            type: "REFERRAL_REWARD",
            amountPaise: REFERRAL_REWARD_PAISE,
            referralId: referral.id,
            availableAt,
            createdAt: paid.at,
          },
        })
      },
    })
    notify({
      userId: referrer.userId,
      type: "REFERRAL_QUALIFIED",
      title: `You earned ${formatINR(REFERRAL_REWARD_PAISE)}`,
      body: `${firstName(student(referee).name)} paid their fee at ${paid.partnerName}. You can withdraw the reward from ${formatDate(availableAt)}.`,
      href: "/student/wallet",
      dedupeKey: `referral-qualified:${referral.id}`,
      createdAt: paid.at,
    })
    logActivity({
      action: "REWARD_CREDITED",
      actor: { role: "SYSTEM" },
      userId: referrer.userId,
      target: { type: "REFERRAL", id: referral.id },
      details: {
        amountPaise: REFERRAL_REWARD_PAISE,
        friend: student(referee).name,
        enrollmentId: paid.enrollmentId,
        availableAt,
      },
      at: paid.at,
    })

    // Reaching 3, 5 or 10 paid friends adds the tier bonus, right after the reward
    // (the sort below is stable, so it stays second at the same time).
    const count = (qualifiedCount.get(referral.referrer) ?? 0) + 1
    qualifiedCount.set(referral.referrer, count)
    if (isReferralTier(count)) {
      const tier = count
      const bonus = REFERRAL_TIER_BONUS_PAISE[tier]
      const next = nextReferralTier(tier)
      ledger.push({
        time: paid.at,
        run: async () => {
          await tx.walletTransaction.create({
            data: {
              studentId: referrer.profileId,
              type: "TIER_BONUS",
              amountPaise: bonus,
              bonusTier: tier,
              referralId: referral.id,
              availableAt,
              createdAt: paid.at,
            },
          })
        },
      })
      notify({
        userId: referrer.userId,
        type: "REFERRAL_TIER_UNLOCKED",
        title: `${REFERRAL_TIER_BADGE[tier]} badge: ${formatINR(bonus)} bonus`,
        body: `${tier} friends have joined and paid, so you earned a ${formatINR(bonus)} bonus on top of your rewards. You can withdraw it from ${formatDate(availableAt)}.${next ? ` ${REFERRAL_TIER_BADGE[next]} unlocks at ${next} friends.` : ""}`,
        href: "/student/referrals",
        dedupeKey: `tier:${referrer.profileId}:${tier}:${referral.id}`,
        createdAt: paid.at,
      })
      logActivity({
        action: "TIER_BONUS_CREDITED",
        actor: { role: "SYSTEM" },
        userId: referrer.userId,
        target: { type: "REFERRAL", id: referral.id },
        details: { tier, badge: REFERRAL_TIER_BADGE[tier], amountPaise: bonus, availableAt },
        at: paid.at,
      })
    }
  }

  for (const v of VOIDED_REFERRALS) {
    const referral = referralsByReferee.get(v.referee)
    if (!referral) throw new Error(`No referral for ${v.referee}`)
    const voidedAt = at(v.at)
    const voided = await tx.referral.update({
      where: { id: referral.id },
      data: { status: "VOID", voidedAt, voidReason: v.reason, updatedAt: voidedAt },
      select: { id: true },
    })
    audit({
      at: voidedAt,
      action: "REFERRAL_VOIDED",
      target: { type: "REFERRAL", id: voided.id },
      reason: v.reason,
      before: { status: "PENDING" },
      after: { status: "VOID", reversedPaise: 0, notRecoveredPaise: 0 },
    })
  }

  // Payouts --------------------------------------------------------------------------
  for (const p of PAYOUTS) {
    const owner = student(p.student)
    const requestedAt = at(p.requested)
    const amountPaise = p.amountRupees * 100
    let payoutId = ""
    ledger.push({
      time: requestedAt,
      run: async () => {
        const row = await tx.walletTransaction.create({
          data: {
            studentId: owner.profileId,
            type: "PAYOUT",
            amountPaise: -amountPaise,
            payoutStatus: "REQUESTED",
            payoutUpiId: p.upiId,
            createdAt: requestedAt,
          },
        })
        payoutId = row.id
        logActivity({
          action: "PAYOUT_REQUESTED",
          actor: { role: "STUDENT", userId: owner.userId },
          target: { type: "PAYOUT", id: row.id },
          details: { amountPaise, upiId: p.upiId },
          at: requestedAt,
        })
        if (!p.review) {
          notify({
            userId: admin.id,
            type: "PAYOUT_REQUESTED",
            title: `Payout request from ${owner.name}`,
            body: `${formatINR(amountPaise)} to ${p.upiId} is waiting for review.`,
            href: "/admin/payouts",
            dedupeKey: `payout:${row.id}:requested`,
            createdAt: requestedAt,
          })
        }
      },
    })
    const review = p.review
    if (!review) continue
    const reviewedAt = at(review.at)
    ledger.push({
      time: reviewedAt,
      run: async () => {
        if (review.status === "PAID") {
          await tx.walletTransaction.update({
            where: { id: payoutId },
            data: {
              payoutStatus: "PAID",
              payoutReference: review.reference,
              processedById: admin.id,
              processedAt: reviewedAt,
            },
          })
          audit({
            at: reviewedAt,
            action: "PAYOUT_PAID",
            target: { type: "PAYOUT", id: payoutId },
            before: { status: "REQUESTED" },
            after: {
              status: "PAID",
              amountPaise,
              upiId: p.upiId,
              reference: review.reference,
            },
          })
          notify({
            userId: owner.userId,
            type: "PAYOUT_PAID",
            title: "Payout sent",
            body: `${formatINR(amountPaise)} was sent to ${p.upiId}. Bank reference ${review.reference}.`,
            href: "/student/wallet",
            dedupeKey: `payout:${payoutId}:paid`,
            createdAt: reviewedAt,
          })
        } else {
          await tx.walletTransaction.update({
            where: { id: payoutId },
            data: {
              payoutStatus: "REJECTED",
              processedById: admin.id,
              processedAt: reviewedAt,
              note: review.note,
            },
          })
          await tx.walletTransaction.create({
            data: {
              studentId: owner.profileId,
              type: "PAYOUT_REVERSAL",
              amountPaise,
              reversesId: payoutId,
              note: "Rejected payout returned to wallet",
              createdAt: reviewedAt,
            },
          })
          audit({
            at: reviewedAt,
            action: "PAYOUT_REJECTED",
            target: { type: "PAYOUT", id: payoutId },
            reason: review.note,
            before: { status: "REQUESTED" },
            after: { status: "REJECTED", amountPaise, upiId: p.upiId },
          })
          notify({
            userId: owner.userId,
            type: "PAYOUT_REJECTED",
            title: "Payout not sent",
            body: `${review.note} The ${formatINR(amountPaise)} is back in your wallet.`,
            href: "/student/wallet",
            dedupeKey: `payout:${payoutId}:rejected`,
            createdAt: reviewedAt,
          })
        }
      },
    })
  }

  // The ledger trigger checks holds against each entry's time, so replay in order.
  ledger.sort((a, b) => a.time.getTime() - b.time.getTime())
  for (const event of ledger) await event.run()

  // Email settings students changed.
  const optedOut = new Map<string, { category: string; since: Date }[]>()
  for (const o of EMAIL_OPT_OUTS) {
    const userId = student(o.student).userId
    const changedAt = at(o.at)
    await tx.notificationPreference.create({
      data: { userId, channel: "EMAIL", category: o.category, enabled: false },
    })
    optedOut.set(userId, [
      ...(optedOut.get(userId) ?? []),
      { category: o.category, since: changedAt },
    ])
    logActivity({
      action: "EMAIL_SETTINGS_CHANGED",
      actor: { role: "STUDENT", userId },
      details: { channel: "EMAIL", before: { [o.category]: true }, after: { [o.category]: false } },
      at: changedAt,
    })
  }

  // The notifications, and an email delivery for each kind that's emailed. They're
  // history, to fictional addresses, so they count as sent, except one the provider kept
  // refusing (to try Retry on) and those a student had turned off.
  const created = await tx.notification.createManyAndReturn({
    data: notifications,
    select: { id: true, userId: true, type: true, createdAt: true },
  })
  const emailOf = new Map<string, string>([
    [admin.id, admin.email],
    ...[...students.values()].map((row) => [row.userId, row.email] as [string, string]),
    ...STAFF.map((s) => [staff.get(s.key)!.id, s.email] as [string, string]),
  ])
  const failedUser = student(FAILED_EMAIL_STUDENT).userId
  const failedNotification = created
    .filter((row) => row.userId === failedUser && NOTIFICATION_CATEGORY[row.type])
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]
  await tx.notificationDelivery.createMany({
    data: created.flatMap((row): Prisma.NotificationDeliveryCreateManyInput[] => {
      const category = NOTIFICATION_CATEGORY[row.type]
      if (!category) return []
      const recipient = emailOf.get(row.userId) ?? null
      // Queued with the notification, so the Emails page shows when it really happened.
      const base = {
        notificationId: row.id,
        channel: "EMAIL" as const,
        recipient,
        nextAttemptAt: row.createdAt,
        createdAt: row.createdAt,
        updatedAt: row.createdAt,
      }
      const off = optedOut
        .get(row.userId)
        ?.some((choice) => choice.category === category && choice.since <= row.createdAt)
      if (off) return [{ ...base, status: "SKIPPED", skipReason: "OPTED_OUT", attempts: 1 }]
      if (row.id === failedNotification?.id) {
        return [
          {
            ...base,
            status: "FAILED",
            attempts: 8,
            lastError:
              "rate_limit_exceeded: Too many requests. You can only make 2 requests per second.",
          },
        ]
      }
      const sentAt = new Date(row.createdAt.getTime() + 20_000)
      return [{ ...base, status: "SENT", attempts: 1, sentAt, updatedAt: sentAt }]
    }),
  })

  // Fraud queue: a flag raised by hand, then the same automatic checks the daily job runs.
  for (const f of MANUAL_FLAGS) {
    const raisedAt = at(f.raised)
    const flag = await tx.fraudFlag.create({
      data: {
        signal: "MANUAL",
        summary: f.summary,
        partnerId: partner(f.partner).id,
        raisedById: admin.id,
        createdAt: raisedAt,
      },
      select: { id: true },
    })
    audit({
      at: raisedAt,
      action: "FRAUD_FLAG_RAISED",
      target: { type: "FRAUD_FLAG", id: flag.id },
      partnerId: partner(f.partner).id,
      reason: f.summary,
      after: { subject: "CLASS", subjectId: partner(f.partner).id },
    })
  }

  // The audit log is one hash chain, so it is written in time order.
  adminEvents.sort((a, b) => a.at.getTime() - b.at.getTime())
  for (const event of adminEvents) {
    await tx.adminAction.create({
      data: {
        actorId: admin.id,
        action: event.action,
        targetType: event.target.type,
        targetId: event.target.id,
        partnerId: event.partnerId ?? null,
        reason: event.reason ?? null,
        before: event.before,
        after: event.after,
        createdAt: event.at,
      },
      select: { id: true },
    })
  }

  // Yesterday's daily job.
  logActivity({
    action: "DAILY_JOB_RAN",
    actor: { role: "SYSTEM" },
    details: {
      expired: 0,
      skipped: 0,
      failed: 0,
      reminded: 1,
      complete: true,
      fraudRaised: 0,
      emailsSent: 1,
      emailsFailed: 0,
      emailsRetrying: 0,
      durationMs: 3_412,
    },
    at: at(when(1, "06:00")),
  })

  // The activity log is one hash chain too, so it is written in time order. The
  // automatic fraud checks below add their own entries after these.
  activity.sort((a, b) => a.at.getTime() - b.at.getTime())
  await recordActivity(tx, activity)

  await detectFraudSignals(tx, now)
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed with NODE_ENV=production.")
  }
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("DATABASE_URL is not set. Add it to .env.local.")

  const prisma = new PrismaClient({ adapter: new PrismaPg(pgPoolConfig(url)) })
  console.log(`Seeding ${describeDatabase(url)}`)
  const started = Date.now()

  try {
    const seedEmails = [
      adminEmail(),
      ...STAFF.map((s) => s.email),
      ...STUDENTS.map((s) => studentEmail(s.name)),
    ]
    const foreignUsers = await prisma.user.count({ where: { email: { notIn: seedEmails } } })
    if (foreignUsers > 0 && process.env.SEED_ALLOW_WIPE !== "1") {
      throw new Error(
        `This database has ${foreignUsers} user(s) the seed did not create (sign-ups, or an admin ` +
          "from an earlier ADMIN_EMAILS value). Refusing to wipe it. If this is a development " +
          "database and they can go, run the seed again with SEED_ALLOW_WIPE=1.",
      )
    }
    if (foreignUsers > 0)
      console.warn(`SEED_ALLOW_WIPE=1: wiping ${foreignUsers} user(s) the seed did not create.`)

    const [{ now }] = await prisma.$queryRaw<[{ now: Date }]>`SELECT now() AS now`
    await prisma.$transaction((tx) => seed(tx, now), { maxWait: 30_000, timeout: 600_000 })
    await printSummary(prisma)
    console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)}s.`)
  } finally {
    await prisma.$disconnect()
  }
}

async function printSummary(prisma: PrismaClient) {
  const [
    users,
    partners,
    courseCount,
    enrollments,
    history,
    referrals,
    wallet,
    notifications,
    broken,
    disputes,
    adminActions,
    adminChain,
    flags,
    deviceCount,
    optIns,
    deliveries,
    activityCount,
    activityChain,
  ] = await Promise.all([
    prisma.user.groupBy({ by: ["role"], _count: true, orderBy: { role: "asc" } }),
    prisma.classPartner.groupBy({ by: ["status"], _count: true, orderBy: { status: "asc" } }),
    prisma.course.count(),
    prisma.enrollment.groupBy({ by: ["status"], _count: true, orderBy: { status: "asc" } }),
    prisma.statusHistory.count(),
    prisma.referral.groupBy({ by: ["status"], _count: true, orderBy: { status: "asc" } }),
    prisma.walletTransaction.groupBy({ by: ["type"], _count: true, orderBy: { type: "asc" } }),
    prisma.notification.count(),
    prisma.$queryRaw<[{ count: bigint }]>`
        SELECT count(*) AS count FROM enrollments WHERE cr_verify_status_history(id) IS NOT NULL`,
    prisma.dispute.groupBy({ by: ["status"], _count: true, orderBy: { status: "asc" } }),
    prisma.adminAction.count(),
    prisma.$queryRaw<[{ bad: number | null }]>`SELECT cr_verify_admin_actions() AS bad`,
    prisma.fraudFlag.groupBy({ by: ["signal"], _count: true, orderBy: { signal: "asc" } }),
    prisma.deviceSighting.count(),
    prisma.studentProfile.count({ where: { leaderboardOptIn: true } }),
    prisma.notificationDelivery.groupBy({
      by: ["status"],
      _count: true,
      orderBy: { status: "asc" },
    }),
    prisma.activityEvent.count(),
    prisma.$queryRaw<[{ bad: number | null }]>`SELECT cr_verify_activity_log() AS bad`,
  ])
  const list = (rows: { _count: number }[], key: string) =>
    rows.map((r) => `${String((r as Record<string, unknown>)[key])} ${r._count}`).join(", ")

  console.log(`  users          ${list(users, "role")}`)
  console.log(`  classes        ${list(partners, "status")}`)
  console.log(`  courses        ${courseCount}`)
  console.log(`  enrollments    ${list(enrollments, "status")}`)
  console.log(`  status events  ${history} (hash chains failing verification: ${broken[0].count})`)
  console.log(`  referrals      ${list(referrals, "status")}`)
  console.log(`  wallet entries ${list(wallet, "type")}`)
  console.log(`  leaderboard    ${optIns} student(s) opted in`)
  console.log(`  devices        ${deviceCount} sightings`)
  console.log(`  disputes       ${list(disputes, "status")}`)
  console.log(
    `  admin actions  ${adminActions} (chain ${adminChain[0].bad === null ? "intact" : `broken at ${adminChain[0].bad}`})`,
  )
  console.log(`  fraud queue    ${list(flags, "signal") || "empty"}`)
  console.log(`  notifications  ${notifications}`)
  console.log(`  emails         ${list(deliveries, "status")}`)
  console.log(
    `  activity       ${activityCount} (chain ${activityChain[0].bad === null ? "intact" : `broken at ${activityChain[0].bad}`})`,
  )
  console.log(`  admin          ${adminEmail()} (set its password with "Forgot password")`)
  console.log(
    DEMO_PASSWORD
      ? "  demo logins    every student and class account uses SEED_DEMO_PASSWORD"
      : "  demo logins    none (set SEED_DEMO_PASSWORD to enable)",
  )
}

main().catch((error: unknown) => {
  console.error("\nSeed failed. Nothing was written.\n")
  console.error(error)
  process.exitCode = 1
})
