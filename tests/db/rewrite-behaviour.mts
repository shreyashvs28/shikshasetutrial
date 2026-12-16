/**
 * The queries rewritten as joins (coupon issue, referral qualify, referral void, closing
 * a problem report) must produce the same results: notifications and their email data,
 * the wallet and the audit log. Needs the database only. Run on freshly seeded data.
 */
import { check, db, finish } from "../support.mts"

const { issueCoupon } = await import("../../src/server/coupons/issue.ts")
const { transitionEnrollment } = await import("../../src/server/coupons/state-machine.ts")
const { voidReferral } = await import("../../src/server/referrals/rewards.ts")
const { openDispute, closeDispute } = await import("../../src/server/disputes/disputes.ts")
const { formatINR } = await import("../../src/lib/format.ts")
const { computeCouponPricing } = await import("../../src/lib/pricing.ts")
const { REFERRAL_REWARD_PAISE } = await import("../../src/lib/referrals.ts")

// --- Issuing a coupon ------------------------------------------------------
const student = await db.user.findFirstOrThrow({
  where: { email: "aarav.kulkarni@example.com" },
  select: { id: true, studentProfile: { select: { id: true } } },
})
const course = await db.course.findFirstOrThrow({
  where: {
    isActive: true,
    partner: { status: "ACTIVE" },
    enrollments: { none: { studentId: student.studentProfile!.id } },
  },
  select: {
    id: true,
    title: true,
    baseFeePaise: true,
    partner: {
      select: { name: true, addressLine: true, locality: true, phone: true, discountBps: true },
    },
  },
})
// The pricing rule itself (the discount rounds to whole rupees), not a re-derivation of it.
const expectedFinal = computeCouponPricing({
  baseFeePaise: course.baseFeePaise,
  discountBps: course.partner.discountBps,
  commissionBps: 0,
}).finalFeePaise
const issued = await issueCoupon({
  actor: { role: "STUDENT", userId: student.id, studentId: student.studentProfile!.id },
  courseId: course.id,
  shown: {
    baseFeePaise: course.baseFeePaise,
    discountBps: course.partner.discountBps,
    finalFeePaise: expectedFinal,
  },
})
check("a coupon is issued", issued.ok, issued)
if (issued.ok) {
  const row = await db.enrollment.findUniqueOrThrow({
    where: { id: issued.enrollmentId },
    select: {
      status: true,
      coupon: { select: { code: true, finalFeePaise: true, expiresAt: true } },
    },
  })
  check(
    "…with the right status and price",
    row.status === "COUPON_ISSUED" && row.coupon?.finalFeePaise === expectedFinal,
    row,
  )
  const notification = await db.notification.findFirstOrThrow({
    where: {
      userId: student.id,
      type: "COUPON_ISSUED",
      dedupeKey: `coupon:${issued.enrollmentId}:1`,
    },
    select: { title: true, body: true, href: true, data: true },
  })
  const data = notification.data as Record<string, unknown>
  check(
    "…and a notification naming the class, code and fee",
    notification.title === `Your coupon for ${course.partner.name} is ready` &&
      notification.body.includes(row.coupon!.code) &&
      notification.body.includes(formatINR(expectedFinal)) &&
      notification.href === `/student/coupons/${issued.enrollmentId}`,
    notification,
  )
  check(
    "…whose email details are complete (class, course, address, phone, expiry)",
    data.className === course.partner.name &&
      data.courseTitle === course.title &&
      data.code === row.coupon!.code &&
      data.baseFeePaise === course.baseFeePaise &&
      data.finalFeePaise === expectedFinal &&
      data.classAddress === `${course.partner.addressLine}, ${course.partner.locality}` &&
      data.classPhone === course.partner.phone &&
      data.expiresAt === row.coupon!.expiresAt.toISOString(),
    data,
  )
}

// --- A referred friend pays their fee --------------------------------------
const pending = await db.enrollment.findFirst({
  where: {
    status: { in: ["COUPON_ISSUED", "APPLIED", "ADMITTED"] },
    student: { referredBy: { status: "PENDING" } },
  },
  select: {
    id: true,
    status: true,
    partnerId: true,
    partner: { select: { name: true } },
    student: {
      select: {
        id: true,
        user: { select: { name: true } },
        referredBy: { select: { id: true, referrerId: true } },
      },
    },
  },
})
if (!pending) {
  console.log("SKIP referral qualification (no referred student is mid-journey)")
} else {
  const referral = pending.student.referredBy!
  const referrer = await db.studentProfile.findUniqueOrThrow({
    where: { id: referral.referrerId },
    select: { walletBalancePaise: true, userId: true, user: { select: { name: true } } },
  })
  const staff = await db.user.findFirstOrThrow({
    where: { role: "CLASS", partnerId: pending.partnerId },
    select: { id: true, partnerId: true, partnerRole: true },
  })
  const classActor = {
    role: "CLASS" as const,
    userId: staff.id,
    partnerId: staff.partnerId!,
    isOwner: staff.partnerRole === "OWNER",
  }
  const path = ["COUPON_ISSUED", "APPLIED", "ADMITTED", "FEE_PAID"] as const
  let from = pending.status as (typeof path)[number]
  for (const to of path.slice(path.indexOf(from) + 1)) {
    const result = await transitionEnrollment({
      enrollmentId: pending.id,
      from,
      to,
      actor: classActor,
      note: to === "APPLIED" ? null : "Behaviour check.",
      fee:
        to === "FEE_PAID"
          ? { amountCollectedPaise: 10_000, receiptNumber: `BEHAVIOUR-${Date.now()}` }
          : undefined,
    })
    check(`class marks it ${to.toLowerCase().replace("_", " ")}`, result.ok, result)
    from = to
  }
  const qualified = await db.referral.findUniqueOrThrow({
    where: { id: referral.id },
    select: { status: true, qualifyingEnrollmentId: true },
  })
  check(
    "the referral qualifies",
    qualified.status === "QUALIFIED" && qualified.qualifyingEnrollmentId === pending.id,
    qualified,
  )
  const reward = await db.walletTransaction.findFirst({
    where: { referralId: referral.id, type: "REFERRAL_REWARD" },
    select: { amountPaise: true, availableAt: true },
  })
  check(
    "the reward is credited and held",
    reward?.amountPaise === REFERRAL_REWARD_PAISE && reward.availableAt !== null,
    reward,
  )
  const after = await db.studentProfile.findUniqueOrThrow({
    where: { id: referral.referrerId },
    select: { walletBalancePaise: true },
  })
  check(
    "the referrer's balance goes up by the reward",
    after.walletBalancePaise === referrer.walletBalancePaise + REFERRAL_REWARD_PAISE,
    {
      before: referrer.walletBalancePaise,
      after: after.walletBalancePaise,
    },
  )
  const friendName = pending.student.user.name
  const toReferrer = await db.notification.findFirst({
    where: { userId: referrer.userId, dedupeKey: `referral-qualified:${referral.id}` },
    select: { title: true, body: true, data: true },
  })
  check(
    "the referrer is told, with the friend's name and the class",
    toReferrer?.title === `You earned ${formatINR(REFERRAL_REWARD_PAISE)}` &&
      toReferrer.body.includes(friendName.split(" ")[0]!) &&
      toReferrer.body.includes(pending.partner.name) &&
      (toReferrer.data as Record<string, unknown>).friendName === friendName,
    toReferrer,
  )
  const toFriend = await db.notification.findFirst({
    where: { dedupeKey: `referral-qualified:${referral.id}:referee` },
    select: { title: true },
  })
  check(
    "the friend gets the thank-you, naming the referrer",
    toFriend?.title?.includes(referrer.user.name.split(" ")[0]!) === true,
    toFriend,
  )
  const credited = await db.activityEvent.findFirst({
    where: {
      action: "REWARD_CREDITED",
      userId: referrer.userId,
      targetType: "REFERRAL",
      targetId: referral.id,
    },
    select: { details: true },
  })
  check(
    "the credit is in the activity log with the friend's name",
    (credited?.details as Record<string, unknown>)?.friend === friendName,
    credited,
  )

  // --- Voiding it again ----------------------------------------------------
  const admin = await db.user.findFirstOrThrow({ where: { role: "ADMIN" } })
  const result = await db.$transaction((tx) =>
    voidReferral(tx, {
      referralId: referral.id,
      adminId: admin.id,
      reason: "Behaviour check: void.",
    }),
  )
  check(
    "voiding reverses exactly the reward",
    result.outcome === "VOIDED" &&
      result.reversedPaise === REFERRAL_REWARD_PAISE &&
      result.notRecoveredPaise === 0,
    result,
  )
  const back = await db.studentProfile.findUniqueOrThrow({
    where: { id: referral.referrerId },
    select: { walletBalancePaise: true },
  })
  check(
    "the balance returns to what it was",
    back.walletBalancePaise === referrer.walletBalancePaise,
    {
      expected: referrer.walletBalancePaise,
      actual: back.walletBalancePaise,
    },
  )
  const reversal = await db.notification.findFirst({
    where: { userId: referrer.userId, dedupeKey: `referral-reversed:${referral.id}` },
    select: { title: true, body: true, data: true },
  })
  check(
    "the referrer is told it was taken back, naming the friend",
    reversal?.title === `Your ${formatINR(REFERRAL_REWARD_PAISE)} referral reward was reversed` &&
      reversal.body.includes(friendName.split(" ")[0]!) &&
      (reversal.data as Record<string, unknown>).friendName === friendName,
    reversal,
  )
  const logged = await db.adminAction.findFirst({
    where: { action: "REFERRAL_VOIDED", targetId: referral.id },
    orderBy: { seq: "desc" },
    select: { reason: true, after: true },
  })
  check(
    "the void is in the admin log with the amount reversed",
    logged?.reason === "Behaviour check: void." &&
      (logged.after as Record<string, unknown>)?.reversedPaise === REFERRAL_REWARD_PAISE,
    logged,
  )
  const voided = await db.referral.findUniqueOrThrow({
    where: { id: referral.id },
    select: { status: true, voidReason: true },
  })
  check(
    "the referral is void with its reason",
    voided.status === "VOID" && voided.voidReason === "Behaviour check: void.",
    voided,
  )
  const again = await db.$transaction((tx) =>
    voidReferral(tx, {
      referralId: referral.id,
      adminId: admin.id,
      reason: "Behaviour check: again.",
    }),
  )
  check("voiding an already void referral does nothing", again.outcome === "NONE", again)
}

// --- Closing a problem report ------------------------------------------------
{
  const admin = await db.user.findFirstOrThrow({ where: { role: "ADMIN" } })
  const enrollments = await db.enrollment.findMany({
    where: { disputes: { none: {} }, coupon: { isNot: null } },
    orderBy: { createdAt: "asc" },
    take: 2,
    select: {
      id: true,
      partnerId: true,
      partner: { select: { name: true } },
      course: { select: { title: true } },
      coupon: { select: { code: true } },
      student: { select: { id: true, userId: true, user: { select: { name: true } } } },
    },
  })
  check("seed has two enrollments without a report", enrollments.length === 2, enrollments.length)

  const cases = [
    { outcome: "RESOLVED" as const, reply: "Behaviour check: we spoke to the class." },
    // Long enough to be cut in the notification (280) and in the admin log (1,000).
    { outcome: "DISMISSED" as const, reply: `Behaviour check: ${"long reply ".repeat(110)}end.` },
  ]
  for (const [index, enrollment] of enrollments.entries()) {
    const { outcome, reply } = cases[index]!
    const opened = await openDispute({
      student: {
        userId: enrollment.student.userId,
        studentId: enrollment.student.id,
        name: enrollment.student.user.name,
      },
      enrollmentId: enrollment.id,
      category: "OTHER",
      message: "Behaviour check: a problem to close.",
    })
    check(`${outcome}: a report is opened`, opened.ok, opened)
    if (!opened.ok) continue

    const closed = await closeDispute({
      admin: { userId: admin.id },
      disputeId: opened.disputeId,
      outcome,
      reply,
    })
    check(
      `${outcome}: closing it succeeds and returns the enrollment`,
      closed.ok && closed.enrollmentId === enrollment.id,
      closed,
    )

    const row = await db.dispute.findUniqueOrThrow({
      where: { id: opened.disputeId },
      select: { status: true, resolution: true, closedById: true },
    })
    check(
      `${outcome}: the report is closed with the reply and the admin`,
      row.status === outcome && row.resolution === reply && row.closedById === admin.id,
      row,
    )

    const logged = await db.adminAction.findFirst({
      where: { action: "DISPUTE_CLOSED", targetId: opened.disputeId },
      select: { partnerId: true, reason: true, before: true, after: true, targetType: true },
    })
    const expectedReason = reply.length > 1000 ? `${reply.slice(0, 999)}…` : reply
    check(
      `${outcome}: the admin log has the class, the reply and the status change`,
      logged?.targetType === "DISPUTE" &&
        logged.partnerId === enrollment.partnerId &&
        logged.reason === expectedReason &&
        (logged.before as Record<string, unknown>)?.status === "OPEN" &&
        (logged.after as Record<string, unknown>)?.status === outcome,
      logged,
    )

    const told = await db.notification.findFirst({
      where: { dedupeKey: `dispute:${opened.disputeId}:closed` },
      select: { userId: true, type: true, title: true, body: true, href: true, data: true },
    })
    const className = enrollment.partner.name
    const data = (told?.data ?? {}) as Record<string, unknown>
    check(
      `${outcome}: the student is told, naming the class`,
      told?.userId === enrollment.student.userId &&
        told.type === "DISPUTE_CLOSED" &&
        told.title ===
          (outcome === "RESOLVED"
            ? `We’ve resolved your report about ${className}`
            : `We’ve closed your report about ${className}`) &&
        told.body === (reply.length > 280 ? `${reply.slice(0, 277).trimEnd()}…` : reply) &&
        told.href === `/student/coupons/${enrollment.id}#problem-reports`,
      told,
    )
    check(
      `${outcome}: the email details are complete (class, course, code, reply)`,
      data.outcome === outcome &&
        data.className === className &&
        data.courseTitle === enrollment.course.title &&
        data.code === enrollment.coupon?.code &&
        data.reply === reply,
      data,
    )

    const twice = await closeDispute({
      admin: { userId: admin.id },
      disputeId: opened.disputeId,
      outcome,
      reply: "Behaviour check: again.",
    })
    check(
      `${outcome}: closing it again is refused as already closed`,
      !twice.ok && twice.reason === "ALREADY_CLOSED",
      twice,
    )
  }

  const missing = await closeDispute({
    admin: { userId: admin.id },
    disputeId: "01a2789f-0000-7000-8000-000000000000",
    outcome: "RESOLVED",
    reply: "Behaviour check: missing.",
  })
  check("an unknown report is not found", !missing.ok && missing.reason === "NOT_FOUND", missing)
  const empty = await closeDispute({
    admin: { userId: admin.id },
    disputeId: "01a2789f-0000-7000-8000-000000000000",
    outcome: "RESOLVED",
    reply: "   ",
  })
  check("an empty reply is invalid", !empty.ok && empty.reason === "INVALID", empty)
}

finish()
