/**
 * The main flows against the real database (its triggers and constraints included):
 * a referred student gets a coupon, the class takes it to fee paid, the referrer is
 * rewarded and can't withdraw it yet, an admin reverses it; payouts; the admin guards.
 * Needs freshly seeded data (`npm run db:seed`), no server.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest"

import { computeCouponPricing } from "@/lib/pricing"
import {
  REFERRAL_REWARD_PAISE,
  REFERRAL_TIER_BONUS_PAISE,
  REWARD_HOLD_DAYS,
  isReferralTier,
} from "@/lib/referrals"

const { db } = await import("@/server/db")
const { issueCoupon } = await import("@/server/coupons/issue")
const { transitionEnrollment } = await import("@/server/coupons/state-machine")
const { attributeReferral, ensureStudentProfile } = await import("@/server/auth/student-profile")
const { walletHolds } = await import("@/server/wallet/holds")
const { markPayoutPaid, rejectPayout, requestPayout } = await import("@/server/wallet/payouts")
const { changeClassTerms, createCourse } = await import("@/server/admin/classes")

const DAY_MS = 86_400_000
const stamp = Date.now()

async function newStudent(name: string, email: string, referralCode?: string) {
  const user = await db.user.create({
    data: { name, email, role: "STUDENT", emailVerified: true },
    select: { id: true, name: true },
  })
  const profile = await ensureStudentProfile(user)
  if (referralCode) await attributeReferral(profile.id, referralCode)
  return { userId: user.id, studentId: profile.id, referralCode: profile.referralCode }
}

const vidya = await db.classPartner.findFirstOrThrow({
  where: { slug: "vidya-academy" },
  select: { id: true, discountBps: true, commissionBps: true, couponValidityDays: true },
})
const course = await db.course.findFirstOrThrow({
  where: { partnerId: vidya.id, isActive: true },
  orderBy: { baseFeePaise: "asc" },
  select: { id: true, title: true, baseFeePaise: true },
})
const staff = await db.user.findFirstOrThrow({
  where: { email: "frontdesk@vidya-academy.example" },
  select: { id: true },
})
const otherStaff = await db.user.findFirstOrThrow({
  where: { email: "desk@prayas-science.example" },
  select: { id: true, partnerId: true },
})
const admin = await db.user.findFirstOrThrow({ where: { role: "ADMIN" }, select: { id: true } })
const pricing = computeCouponPricing({
  baseFeePaise: course.baseFeePaise,
  discountBps: vidya.discountBps,
  commissionBps: vidya.commissionBps,
})
const shown = {
  baseFeePaise: pricing.baseFeePaise,
  discountBps: pricing.discountBps,
  finalFeePaise: pricing.finalFeePaise,
}
const classActor = { role: "CLASS", userId: staff.id, partnerId: vidya.id } as const

afterAll(async () => {
  await db.$disconnect()
})

// ---------------------------------------------------------------------------------------

describe("pricing: the preview and the database agree", () => {
  test("on discount, final fee and commission for a grid of prices", async () => {
    const cases: [number, number, number][] = []
    for (const rupees of [
      1, 3, 99, 100, 101, 999, 1005, 12_345, 38_250, 45_000, 185_000, 999_999,
    ]) {
      for (const discountBps of [1, 50, 999, 1000, 1499, 1500, 2550, 5000, 7500]) {
        for (const commissionBps of [0, 1, 999, 1250, 5000])
          cases.push([rupees * 100, discountBps, commissionBps])
      }
    }
    const values = cases.map(([b, d, c]) => `(${b}, ${d}, ${c})`).join(", ")
    const rows = await db.$queryRawUnsafe<
      { b: number; d: number; c: number; discount: number; commission: number }[]
    >(`
      SELECT b, d, c, cr_discount_paise(b, d) AS discount,
             cr_commission_paise(b - cr_discount_paise(b, d), c) AS commission
      FROM (VALUES ${values}) AS t(b, d, c)`)
    expect(rows).toHaveLength(cases.length)
    const mismatches = rows.filter((row) => {
      const p = computeCouponPricing({
        baseFeePaise: row.b,
        discountBps: row.d,
        commissionBps: row.c,
      })
      return p.discountPaise !== row.discount || p.commissionPaise !== row.commission
    })
    expect(mismatches).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------

describe("a referred student's coupon, from issue to fee paid and reward", () => {
  let referrer: { id: string; userId: string; referralCode: string; walletBalancePaise: number }
  let rewardedBefore = 0
  let friend: Awaited<ReturnType<typeof newStudent>>
  let enrollmentId = ""
  let feePaidAt: Date

  beforeAll(async () => {
    // A referrer who can still earn rewards.
    const candidates = await db.studentProfile.findMany({
      where: { user: { emailVerified: true } },
      select: {
        id: true,
        userId: true,
        referralCode: true,
        walletBalancePaise: true,
        _count: { select: { referralsMade: { where: { status: "QUALIFIED" } } } },
      },
    })
    const chosen = candidates.find((profile) => profile._count.referralsMade < 9)!
    referrer = chosen
    rewardedBefore = chosen._count.referralsMade
    friend = await newStudent(
      "Integration Friend",
      `integration.friend.${stamp}@example.com`,
      referrer.referralCode,
    )
  })

  test("signing up with the code records a pending referral and tells the referrer", async () => {
    const referral = await db.referral.findUniqueOrThrow({
      where: { refereeId: friend.studentId },
      select: { referrerId: true, status: true, id: true },
    })
    expect(referral).toMatchObject({ referrerId: referrer.id, status: "PENDING" })
    const joined = await db.notification.findFirst({
      where: { userId: referrer.userId, dedupeKey: `referral-joined:${referral.id}` },
      select: { title: true },
    })
    expect(joined?.title).toBe("Integration joined with your code")
  })

  test("a coupon at a price that has changed is refused", async () => {
    const result = await issueCoupon({
      actor: { role: "STUDENT", userId: friend.userId, studentId: friend.studentId },
      courseId: course.id,
      shown: { ...shown, finalFeePaise: shown.finalFeePaise - 100 },
    })
    expect(result).toEqual({ ok: false, reason: "PRICE_CHANGED" })
  })

  test("a coupon at a class that isn't accepting coupons is refused", async () => {
    const pending = await db.course.findFirstOrThrow({
      where: { partner: { status: { not: "ACTIVE" } } },
      select: { id: true, baseFeePaise: true, partner: { select: { discountBps: true } } },
    })
    const p = computeCouponPricing({
      baseFeePaise: pending.baseFeePaise,
      discountBps: pending.partner.discountBps,
      commissionBps: 0,
    })
    const result = await issueCoupon({
      actor: { role: "STUDENT", userId: friend.userId, studentId: friend.studentId },
      courseId: pending.id,
      shown: {
        baseFeePaise: p.baseFeePaise,
        discountBps: p.discountBps,
        finalFeePaise: p.finalFeePaise,
      },
    })
    expect(result).toEqual({ ok: false, reason: "UNAVAILABLE" })
  })

  test("the coupon is issued with the price the student saw and the class's validity", async () => {
    const result = await issueCoupon({
      actor: { role: "STUDENT", userId: friend.userId, studentId: friend.studentId },
      courseId: course.id,
      shown,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    enrollmentId = result.enrollmentId
    const row = await db.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: {
        status: true,
        coupon: {
          select: {
            code: true,
            issuedAt: true,
            expiresAt: true,
            baseFeePaise: true,
            discountPaise: true,
            finalFeePaise: true,
            commissionPaise: true,
          },
        },
      },
    })
    expect(row.status).toBe("COUPON_ISSUED")
    expect(row.coupon).toMatchObject({
      baseFeePaise: pricing.baseFeePaise,
      discountPaise: pricing.discountPaise,
      finalFeePaise: pricing.finalFeePaise,
      commissionPaise: pricing.commissionPaise,
    })
    expect(row.coupon!.code).toMatch(/^CR-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/)
    expect(row.coupon!.expiresAt.getTime() - row.coupon!.issuedAt.getTime()).toBe(
      vidya.couponValidityDays * DAY_MS,
    )
  })

  test("a second coupon for the same course points to the first", async () => {
    await expect(
      issueCoupon({
        actor: { role: "STUDENT", userId: friend.userId, studentId: friend.studentId },
        courseId: course.id,
        shown,
      }),
    ).resolves.toEqual({ ok: false, reason: "ACTIVE_EXISTS", enrollmentId })
  })

  test("another class's staff can't see it", async () => {
    const result = await transitionEnrollment({
      enrollmentId,
      from: "COUPON_ISSUED",
      to: "APPLIED",
      actor: { role: "CLASS", userId: otherStaff.id, partnerId: otherStaff.partnerId! },
    })
    expect(result).toMatchObject({ ok: false, reason: "NOT_FOUND" })
  })

  test("the class can't skip a step", async () => {
    const result = await transitionEnrollment({
      enrollmentId,
      from: "COUPON_ISSUED",
      to: "ADMITTED",
      actor: classActor,
    })
    expect(result).toMatchObject({ ok: false, reason: "NOT_ALLOWED" })
  })

  test("the class applies it, then admits the student", async () => {
    await expect(
      transitionEnrollment({
        enrollmentId,
        from: "COUPON_ISSUED",
        to: "APPLIED",
        actor: classActor,
      }),
    ).resolves.toMatchObject({ ok: true, seq: 2 })
    // A second tab replaying the same click is stale.
    await expect(
      transitionEnrollment({
        enrollmentId,
        from: "COUPON_ISSUED",
        to: "APPLIED",
        actor: classActor,
      }),
    ).resolves.toMatchObject({ ok: false, reason: "STALE", current: "APPLIED" })
    await expect(
      transitionEnrollment({ enrollmentId, from: "APPLIED", to: "ADMITTED", actor: classActor }),
    ).resolves.toMatchObject({ ok: true, seq: 3 })
  })

  test("a different amount without a note is refused", async () => {
    const result = await transitionEnrollment({
      enrollmentId,
      from: "ADMITTED",
      to: "FEE_PAID",
      actor: classActor,
      fee: { amountCollectedPaise: pricing.finalFeePaise - 10_000, receiptNumber: "INT-1" },
    })
    expect(result).toMatchObject({ ok: false, reason: "FEE_DETAILS" })
  })

  test("the class records the fee", async () => {
    const result = await transitionEnrollment({
      enrollmentId,
      from: "ADMITTED",
      to: "FEE_PAID",
      actor: classActor,
      fee: { amountCollectedPaise: pricing.finalFeePaise, receiptNumber: `INT-${stamp}` },
    })
    expect(result).toMatchObject({ ok: true, to: "FEE_PAID", seq: 4 })
    if (result.ok) feePaidAt = result.at
    const row = await db.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: { status: true, amountCollectedPaise: true, feeReceiptNumber: true },
    })
    expect(row).toEqual({
      status: "FEE_PAID",
      amountCollectedPaise: pricing.finalFeePaise,
      feeReceiptNumber: `INT-${stamp}`,
    })
    const history = await db.statusHistory.findMany({
      where: { enrollmentId },
      orderBy: { seq: "asc" },
      select: { toStatus: true, actorRole: true },
    })
    expect(history.map((entry) => `${entry.actorRole}:${entry.toStatus}`)).toEqual([
      "STUDENT:COUPON_ISSUED",
      "CLASS:APPLIED",
      "CLASS:ADMITTED",
      "CLASS:FEE_PAID",
    ])
  })

  test("the referral qualifies and the referrer gets ₹1,000, held for 15 days", async () => {
    const referral = await db.referral.findUniqueOrThrow({
      where: { refereeId: friend.studentId },
      select: { id: true, status: true, qualifyingEnrollmentId: true },
    })
    expect(referral).toMatchObject({ status: "QUALIFIED", qualifyingEnrollmentId: enrollmentId })
    const credits = await db.walletTransaction.findMany({
      where: { referralId: referral.id },
      orderBy: { createdAt: "asc" },
      select: { type: true, amountPaise: true, availableAt: true, bonusTier: true },
    })
    const tier = rewardedBefore + 1
    expect(credits).toEqual([
      {
        type: "REFERRAL_REWARD",
        amountPaise: REFERRAL_REWARD_PAISE,
        availableAt: new Date(feePaidAt.getTime() + REWARD_HOLD_DAYS * DAY_MS),
        bonusTier: null,
      },
      ...(isReferralTier(tier)
        ? [
            {
              type: "TIER_BONUS",
              amountPaise: REFERRAL_TIER_BONUS_PAISE[tier],
              availableAt: new Date(feePaidAt.getTime() + REWARD_HOLD_DAYS * DAY_MS),
              bonusTier: tier,
            },
          ]
        : []),
    ])
    const after = await db.studentProfile.findUniqueOrThrow({
      where: { id: referrer.id },
      select: { walletBalancePaise: true },
    })
    const credited = credits.reduce((sum, entry) => sum + entry.amountPaise, 0)
    expect(after.walletBalancePaise).toBe(referrer.walletBalancePaise + credited)
  })

  test("both students are told", async () => {
    const referral = await db.referral.findUniqueOrThrow({
      where: { refereeId: friend.studentId },
      select: { id: true },
    })
    const toReferrer = await db.notification.findFirst({
      where: { userId: referrer.userId, dedupeKey: `referral-qualified:${referral.id}` },
      select: { title: true, href: true },
    })
    expect(toReferrer).toEqual({ title: "You earned ₹1,000", href: "/student/wallet" })
    const toFriend = await db.notification.findMany({
      where: { userId: friend.userId },
      select: { type: true },
    })
    expect(toFriend.map((n) => n.type)).toEqual(
      expect.arrayContaining(["COUPON_ISSUED", "COUPON_STATUS_CHANGED", "REFERRAL_QUALIFIED"]),
    )
  })

  test("the new reward is on hold, so it can't be withdrawn yet", async () => {
    const holds = await walletHolds(referrer.id, new Date())
    expect(holds.heldPaise).toBeGreaterThanOrEqual(REFERRAL_REWARD_PAISE)
    const balance = (
      await db.studentProfile.findUniqueOrThrow({
        where: { id: referrer.id },
        select: { walletBalancePaise: true },
      })
    ).walletBalancePaise
    const available = balance - holds.heldPaise
    const user = await db.user.findUniqueOrThrow({
      where: { id: referrer.userId },
      select: { name: true },
    })
    const result = await requestPayout({
      student: { userId: referrer.userId, studentId: referrer.id, name: user.name },
      amountPaise: Math.floor(available / 100) * 100 + REFERRAL_REWARD_PAISE,
      upiId: "integration@okaxis",
    })
    expect(result).toMatchObject({ ok: false })
    if (!result.ok) expect(["NOT_ENOUGH", "ALREADY_OPEN"]).toContain(result.reason)
  })

  test("an admin cancelling the paid admission takes the reward back", async () => {
    const before = (
      await db.studentProfile.findUniqueOrThrow({
        where: { id: referrer.id },
        select: { walletBalancePaise: true },
      })
    ).walletBalancePaise
    const result = await transitionEnrollment({
      enrollmentId,
      from: "FEE_PAID",
      to: "CANCELLED",
      actor: { role: "ADMIN", userId: admin.id },
      note: "Integration test: refunded.",
    })
    expect(result).toMatchObject({ ok: true, to: "CANCELLED" })
    const referral = await db.referral.findUniqueOrThrow({
      where: { refereeId: friend.studentId },
      select: { status: true, voidReason: true },
    })
    expect(referral.status).toBe("VOID")
    expect(referral.voidReason).toContain("Integration test: refunded.")
    const after = (
      await db.studentProfile.findUniqueOrThrow({
        where: { id: referrer.id },
        select: { walletBalancePaise: true },
      })
    ).walletBalancePaise
    expect(after).toBe(referrer.walletBalancePaise)
    expect(before - after).toBeGreaterThanOrEqual(REFERRAL_REWARD_PAISE)
  })
})

// ---------------------------------------------------------------------------------------

describe("self-referral", () => {
  test("another address of the referrer's own mailbox doesn't count", async () => {
    const owner = await db.studentProfile.findFirstOrThrow({
      where: { user: { email: { endsWith: "@example.com" } } },
      select: { referralCode: true, user: { select: { email: true } } },
    })
    const [local, domain] = owner.user.email.split("@")
    const twin = await newStudent(
      "Twin Account",
      `${local}+second.${stamp}@${domain}`,
      owner.referralCode,
    )
    expect(await db.referral.findUnique({ where: { refereeId: twin.studentId } })).toBeNull()
  })
})

// ---------------------------------------------------------------------------------------

describe("payouts", () => {
  test("request, reject (money back), request again, mark paid", async () => {
    const profiles = await db.studentProfile.findMany({
      where: { user: { emailVerified: true }, walletBalancePaise: { gte: 100_000 } },
      select: {
        id: true,
        userId: true,
        walletBalancePaise: true,
        user: { select: { name: true } },
      },
    })
    let student: (typeof profiles)[number] | undefined
    let available = 0
    for (const profile of profiles) {
      const open = await db.walletTransaction.count({
        where: { studentId: profile.id, type: "PAYOUT", payoutStatus: "REQUESTED" },
      })
      const held = (await walletHolds(profile.id, new Date())).heldPaise
      if (open === 0 && profile.walletBalancePaise - held >= 10_000) {
        student = profile
        available = profile.walletBalancePaise - held
        break
      }
    }
    expect(student, "a seeded student with money to withdraw").toBeDefined()
    if (!student) return
    const who = { userId: student.userId, studentId: student.id, name: student.user.name }

    expect(
      await requestPayout({ student: who, amountPaise: 9_900, upiId: "int@okaxis" }),
    ).toMatchObject({ ok: false, reason: "TOO_SMALL" })
    expect(
      await requestPayout({ student: who, amountPaise: 10_050, upiId: "int@okaxis" }),
    ).toMatchObject({ ok: false, reason: "TOO_SMALL" })
    expect(
      await requestPayout({
        student: who,
        amountPaise: Math.floor(available / 100) * 100 + 100,
        upiId: "int@okaxis",
      }),
    ).toMatchObject({ ok: false, reason: "NOT_ENOUGH" })

    const first = await requestPayout({ student: who, amountPaise: 10_000, upiId: "int@okaxis" })
    expect(first.ok).toBe(true)
    const balanceAfterRequest = (
      await db.studentProfile.findUniqueOrThrow({
        where: { id: student.id },
        select: { walletBalancePaise: true },
      })
    ).walletBalancePaise
    expect(balanceAfterRequest).toBe(student.walletBalancePaise - 10_000)
    expect(
      await requestPayout({ student: who, amountPaise: 10_000, upiId: "int@okaxis" }),
    ).toMatchObject({ ok: false, reason: "ALREADY_OPEN" })

    if (!first.ok) return
    await rejectPayout({
      adminId: admin.id,
      payoutId: first.payoutId,
      note: "Integration test: wrong UPI ID.",
    })
    const refunded = (
      await db.studentProfile.findUniqueOrThrow({
        where: { id: student.id },
        select: { walletBalancePaise: true },
      })
    ).walletBalancePaise
    expect(refunded).toBe(student.walletBalancePaise)

    const second = await requestPayout({ student: who, amountPaise: 10_000, upiId: "int2@okaxis" })
    expect(second.ok).toBe(true)
    if (!second.ok) return
    await markPayoutPaid({
      adminId: admin.id,
      payoutId: second.payoutId,
      reference: `INT${stamp}`.slice(0, 30),
    })
    const paid = await db.walletTransaction.findUniqueOrThrow({
      where: { id: second.payoutId },
      select: { payoutStatus: true, payoutReference: true },
    })
    expect(paid).toEqual({ payoutStatus: "PAID", payoutReference: `INT${stamp}`.slice(0, 30) })
  })
})

// ---------------------------------------------------------------------------------------

describe("admin guards on prices (bug found by the pricing tests)", () => {
  const baseCourse = {
    partnerId: vidya.id,
    isActive: true,
    description: null,
    examTrack: "JEE",
    mode: "CLASSROOM",
    durationMonths: 1,
    batchStartsOn: null,
  } as const

  const terms = {
    discountBps: vidya.discountBps,
    commissionBps: vidya.commissionBps,
    couponValidityDays: vidya.couponValidityDays,
  }
  const setTerms = (from: typeof terms, discountBps: number) =>
    db.$transaction((tx) =>
      changeClassTerms(tx, admin.id, {
        partnerId: vidya.id,
        expected: from,
        next: { ...from, discountBps },
        reason: "Integration test",
      }),
    )

  test("a discount that would make an existing course free can't be set", async () => {
    // ₹2 at 15% leaves ₹2 to pay; at 75% the ₹1.50 discount rounds up to ₹2: nothing.
    await db.$transaction((tx) =>
      createCourse(tx, admin.id, {
        ...baseCourse,
        title: `Int two rupees ${stamp}`,
        baseFeePaise: 200,
        isActive: false,
      }),
    )
    await expect(setTerms(terms, 7500)).rejects.toMatchObject({
      name: "ClassChangeError",
      field: "discountBps",
    })
    const unchanged = await db.classPartner.findUniqueOrThrow({
      where: { id: vidya.id },
      select: { discountBps: true },
    })
    expect(unchanged.discountBps).toBe(vidya.discountBps)
  })

  test("a course that would cost the student ₹0 can't be created", async () => {
    // At 50% (₹2 still leaves ₹1), a ₹1 course rounds to a ₹1 discount: nothing to pay.
    await setTerms(terms, 5000)
    try {
      await expect(
        db.$transaction((tx) =>
          createCourse(tx, admin.id, {
            ...baseCourse,
            title: `Int one rupee ${stamp}`,
            baseFeePaise: 100,
            isActive: false,
          }),
        ),
      ).rejects.toMatchObject({ name: "ClassChangeError", field: "baseFeePaise" })
      expect(await db.course.count({ where: { title: `Int one rupee ${stamp}` } })).toBe(0)
    } finally {
      await setTerms({ ...terms, discountBps: 5000 }, terms.discountBps)
    }
  })

  test("a course with something left to pay is fine", async () => {
    const created = await db.$transaction((tx) =>
      createCourse(tx, admin.id, {
        ...baseCourse,
        title: `Int ten rupees ${stamp}`,
        baseFeePaise: 1_000,
        isActive: false,
      }),
    )
    expect(created.id).toBeTruthy()
  })
})
