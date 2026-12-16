/**
 * No query may be sent on a connection that is still busy (pg 9 will refuse it). Walks
 * every transaction path in the app and asserts there are none. Needs the database only.
 * Run on freshly seeded data. Paths that credit money run before those that take it back.
 */
import { driverWarnings, overlaps, setLabel } from "./overlap-detector.mts"

const { db } = await import("../support.mts")
const { reviewFlag, availableFixes, raiseManualFlag, scanFraudSignals } =
  await import("../../src/server/fraud/review.ts")
const { checkReferralSignals } = await import("../../src/server/fraud/signals.ts")
const { voidReferral } = await import("../../src/server/referrals/rewards.ts")
const { changeClassStatus, changeClassTerms } = await import("../../src/server/admin/classes.ts")
const { applyTransition, transitionEnrollment } =
  await import("../../src/server/coupons/state-machine.ts")
const { issueCoupon } = await import("../../src/server/coupons/issue.ts")
const { requestPayout, markPayoutPaid, rejectPayout } =
  await import("../../src/server/wallet/payouts.ts")
const { openDispute, closeDispute } = await import("../../src/server/disputes/disputes.ts")
const { applyUnsubscribe } = await import("../../src/server/notifications/opt-out.ts")
const { runDailyJob } = await import("../../src/server/jobs/daily.ts")

const admin = await db.user.findFirstOrThrow({ where: { role: "ADMIN" } })
const actor = { role: "ADMIN" as const, userId: admin.id }
let failures = 0
let skipped = 0
const lines: string[] = []

async function step(name: string, run: () => Promise<unknown>) {
  setLabel(name)
  const before = overlaps.length
  let outcome = "ok"
  try {
    await run()
  } catch (error) {
    outcome = `threw: ${(error as Error).message.slice(0, 100)}`
  }
  setLabel("-")
  const found = overlaps.length - before
  // A step that throws didn't exercise its path, so it fails too.
  const bad = found > 0 || outcome !== "ok"
  if (bad) failures++
  lines.push(`${bad ? "FAIL" : "PASS"} ${name} (${outcome}, overlaps ${found})`)
}
function skip(name: string, why: string) {
  skipped++
  lines.push(`SKIP ${name} (${why})`)
}

// --- Coupons ---------------------------------------------------------------
const student = await db.user.findFirstOrThrow({
  where: { role: "STUDENT", studentProfile: { isNot: null } },
  select: { id: true, studentProfile: { select: { id: true } } },
})
const course = await db.course.findFirstOrThrow({
  where: {
    isActive: true,
    partner: { status: "ACTIVE" },
    enrollments: { none: { studentId: student.studentProfile!.id } },
  },
  select: { id: true, baseFeePaise: true, partner: { select: { discountBps: true } } },
})
await step("issue a coupon", async () => {
  const result = await issueCoupon({
    actor: { role: "STUDENT", userId: student.id, studentId: student.studentProfile!.id },
    courseId: course.id,
    shown: {
      baseFeePaise: course.baseFeePaise,
      discountBps: course.partner.discountBps,
      finalFeePaise:
        course.baseFeePaise -
        Math.round((course.baseFeePaise * course.partner.discountBps) / 10_000),
    },
  })
  if (!result.ok) throw new Error(result.reason)
})

const referredPending = await db.enrollment.findFirst({
  where: {
    status: { in: ["COUPON_ISSUED", "APPLIED", "ADMITTED"] },
    student: { referredBy: { status: "PENDING" } },
  },
  select: { id: true, status: true, partnerId: true },
})
if (!referredPending)
  skip("class marks a referred student's fee paid", "no referred student is mid-journey")
else {
  const staff = await db.user.findFirstOrThrow({
    where: { role: "CLASS", partnerId: referredPending.partnerId },
    select: { id: true, partnerId: true, partnerRole: true },
  })
  const classActor = {
    role: "CLASS" as const,
    userId: staff.id,
    partnerId: staff.partnerId!,
    isOwner: staff.partnerRole === "OWNER",
  }
  const path = ["COUPON_ISSUED", "APPLIED", "ADMITTED", "FEE_PAID"] as const
  let from = referredPending.status as (typeof path)[number]
  for (const to of path.slice(path.indexOf(from) + 1)) {
    const current = from
    await step(`class marks ${current} -> ${to}`, async () => {
      const result = await transitionEnrollment({
        enrollmentId: referredPending.id,
        from: current,
        to,
        actor: classActor,
        note: to === "APPLIED" ? null : "Overlap check.",
        fee:
          to === "FEE_PAID"
            ? { amountCollectedPaise: 10_000, receiptNumber: `OVERLAP-${Date.now()}` }
            : undefined,
      })
      if (!result.ok) throw new Error(result.message)
    })
    from = to
  }
}

// --- Wallet ----------------------------------------------------------------
const richStudent = await db.studentProfile.findFirst({
  where: { walletBalancePaise: { gte: 10_000 } },
  orderBy: { walletBalancePaise: "desc" },
  select: { id: true, userId: true, user: { select: { name: true } } },
})
if (!richStudent) skip("payouts", "no student has ₹100 to withdraw")
else {
  let payoutId = ""
  await step("student requests a payout", async () => {
    const result = await requestPayout({
      student: {
        userId: richStudent.userId,
        studentId: richStudent.id,
        name: richStudent.user.name,
      },
      amountPaise: 10_000,
      upiId: "overlap@okaxis",
    })
    if (!result.ok) throw new Error(result.reason)
    payoutId = (
      await db.walletTransaction.findFirstOrThrow({
        where: { studentId: richStudent.id, type: "PAYOUT", payoutStatus: "REQUESTED" },
        select: { id: true },
      })
    ).id
  })
  await step("admin rejects a payout", () =>
    rejectPayout({ adminId: admin.id, payoutId, note: "Overlap check: rejected." }),
  )
}
const waiting = await db.walletTransaction.findFirst({
  where: { type: "PAYOUT", payoutStatus: "REQUESTED" },
  select: { id: true },
})
if (!waiting) skip("admin marks a payout paid", "no payout is waiting")
else
  await step("admin marks a payout paid", () =>
    markPayoutPaid({ adminId: admin.id, payoutId: waiting.id, reference: `OVERLAP${Date.now()}` }),
  )

// --- Disputes, email settings -------------------------------------------------
const ownEnrollment = await db.enrollment.findFirstOrThrow({
  where: { studentId: student.studentProfile!.id, disputes: { none: { status: "OPEN" } } },
  select: { id: true },
})
let disputeId = ""
await step("student reports a problem", async () => {
  const result = await openDispute({
    student: { userId: student.id, studentId: student.studentProfile!.id, name: "Overlap" },
    enrollmentId: ownEnrollment.id,
    category: "OTHER",
    message: "Raised by the overlap check.",
  })
  if (!result.ok) throw new Error(result.reason)
  disputeId = result.disputeId
})
await step("admin closes a problem report", () =>
  closeDispute({
    admin: { userId: admin.id },
    disputeId,
    outcome: "RESOLVED",
    reply: "Closed by the overlap check.",
  }),
)
await step("unsubscribe from emails", () =>
  applyUnsubscribe(
    { userId: student.id, channel: "EMAIL", category: "REWARDS" },
    { all: true, via: "page" },
  ),
)

// --- Fraud queue (reverses money, so it runs last) ---------------------------
const flags = await db.fraudFlag.findMany({
  where: { status: "OPEN" },
  select: { id: true, signal: true, enrollmentId: true, referralId: true, partnerId: true },
})
for (const flag of flags) await step(`availableFixes ${flag.signal}`, () => availableFixes(flag))
await step("fraud scan", () => scanFraudSignals())
await step("referral checks in a transaction", async () => {
  const ids = (await db.referral.findMany({ take: 5, select: { id: true } })).map((row) => row.id)
  await db.$transaction((tx) => checkReferralSignals(tx, ids))
})
const feePaidWithReferral = () =>
  db.enrollment.findFirst({
    where: { status: "FEE_PAID", referral: { status: "QUALIFIED" }, partner: { status: "ACTIVE" } },
    select: { id: true, partnerId: true, referral: { select: { id: true } } },
  })
const forCancel = await feePaidWithReferral()
if (!forCancel) skip("cancel a fee-paid admission", "none left with a qualified referral")
else {
  await step("cancel a fee-paid admission (reverses the reward)", () =>
    db.$transaction((tx) =>
      applyTransition(tx, {
        enrollmentId: forCancel.id,
        from: "FEE_PAID",
        to: "CANCELLED",
        actor,
        note: "Overlap check: cancel.",
      }),
    ),
  )
}
const forVoid = await feePaidWithReferral()
if (!forVoid) skip("void a referral", "none left with a qualified referral")
else {
  await step("void a referral", () =>
    db.$transaction((tx) =>
      voidReferral(tx, {
        referralId: forVoid.referral!.id,
        adminId: admin.id,
        reason: "Overlap check: void.",
        enrollmentId: forVoid.id,
      }),
    ),
  )
}
const manualTarget = await feePaidWithReferral()
if (!manualTarget)
  skip("confirm a flag with all three fixes", "none left with a qualified referral")
else {
  let manualFlagId = ""
  await step("raise a flag by hand", async () => {
    manualFlagId = (
      await raiseManualFlag({
        adminId: admin.id,
        subject: { type: "ENROLLMENT", id: manualTarget.id },
        summary: "Overlap check.",
      })
    ).id
  })
  await step("confirm a flag with all three fixes", () =>
    reviewFlag({
      admin: actor,
      flagId: manualFlagId,
      outcome: "CONFIRMED",
      note: "Confirmed in the overlap check.",
      fixes: { cancelAdmission: true, voidReferral: true, suspendClass: true },
    }),
  )
}
const openFlag = flags.find((flag) => flag.signal === "SAME_DEVICE_REFERRAL")
if (openFlag) {
  await step("dismiss a flag", () =>
    reviewFlag({
      admin: actor,
      flagId: openFlag.id,
      outcome: "DISMISSED",
      note: "Checked: siblings.",
      fixes: {},
    }),
  )
}

// --- Classes and the daily job ----------------------------------------------
const activeClass = await db.classPartner.findFirstOrThrow({
  where: { status: "ACTIVE" },
  select: { id: true, discountBps: true, commissionBps: true, couponValidityDays: true },
})
await step("admin changes a class's terms", () =>
  db.$transaction((tx) =>
    changeClassTerms(tx, admin.id, {
      partnerId: activeClass.id,
      expected: {
        discountBps: activeClass.discountBps,
        commissionBps: activeClass.commissionBps,
        couponValidityDays: activeClass.couponValidityDays,
      },
      next: {
        discountBps: activeClass.discountBps,
        commissionBps: activeClass.commissionBps,
        couponValidityDays: activeClass.couponValidityDays + 1,
      },
      reason: "Overlap check: terms.",
    }),
  ),
)
await step("admin suspends a class", () =>
  db.$transaction((tx) =>
    changeClassStatus(tx, admin.id, {
      partnerId: activeClass.id,
      change: "SUSPEND",
      reason: "Overlap check: suspend.",
    }),
  ),
)
await step("the daily job", () => runDailyJob({ couponBudgetMs: 20_000, emailBudgetMs: 1 }))

console.log(lines.join("\n"))
const seen = new Set<string>()
for (const overlap of overlaps) {
  const key = `${overlap.label}|${overlap.sent}`
  if (seen.has(key)) continue
  seen.add(key)
  console.log(
    `--- [${overlap.label}]\n  busy: ${overlap.busyWith.join(" || ")}\n  sent: ${overlap.sent}`,
  )
}
await new Promise((resolve) => setTimeout(resolve, 300))
const passedCount = lines.length - failures - skipped
console.log(
  `\n${passedCount} passed, ${failures} failed (${skipped} skipped; ${overlaps.length} overlapping queries; ${driverWarnings.length} driver warnings)`,
)
process.exit(overlaps.length > 0 || driverWarnings.length > 0 || failures > 0 ? 1 : 0)
