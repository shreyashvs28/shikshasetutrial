/**
 * The payout flow against the real database, whose triggers enforce the money rules:
 * requests, the 15-day hold, a reward under fraud review, paying with a UTR, rejecting
 * (money back) and protection against double submits. Freshly seeded data, no server.
 *
 * Aarav (seeded) has ₹2,300: ₹1,300 still on hold and two rewards past their hold. The
 * tests below run in order and recompute what he can withdraw each time.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest"

import { normalizePayoutReference, PAYOUT_MIN_PAISE } from "@/lib/payouts"
import { computeCouponPricing } from "@/lib/pricing"
import { REFERRAL_REWARD_PAISE, REWARD_HOLD_DAYS } from "@/lib/referrals"

const { db } = await import("@/server/db")
const {
  listPayouts,
  markPayoutPaid,
  PayoutReviewError,
  recentPayouts,
  rejectPayout,
  requestPayout,
} = await import("@/server/wallet/payouts")
const { availableFrom, walletHolds } = await import("@/server/wallet/holds")
const { raiseManualFlag, reviewFlag } = await import("@/server/fraud/review")
const { issueCoupon } = await import("@/server/coupons/issue")
const { transitionEnrollment } = await import("@/server/coupons/state-machine")
const { attributeReferral, ensureStudentProfile } = await import("@/server/auth/student-profile")

const DAY_MS = 86_400_000
const stamp = Date.now()
let utrCount = 0
/** A bank reference no other test has used. */
const utr = () => `UTR${stamp}${++utrCount}`.slice(0, 30)

const admin = await db.user.findFirstOrThrow({ where: { role: "ADMIN" }, select: { id: true } })
const aaravRow = await db.studentProfile.findFirstOrThrow({
  where: { user: { email: "aarav.kulkarni@example.com" } },
  select: { id: true, userId: true, user: { select: { name: true } } },
})
const aarav = { userId: aaravRow.userId, studentId: aaravRow.id, name: aaravRow.user.name }

async function balance(studentId: string) {
  const row = await db.studentProfile.findUniqueOrThrow({
    where: { id: studentId },
    select: { walletBalancePaise: true },
  })
  return row.walletBalancePaise
}
/** What the database says can be withdrawn right now. */
async function available(studentId: string) {
  return availableFrom(await balance(studentId), await walletHolds(studentId, new Date()))
}
/** The largest whole-rupee amount that can be withdrawn right now. */
async function withdrawable(studentId: string) {
  return Math.floor((await available(studentId)) / 100) * 100
}
async function payout(id: string) {
  return db.walletTransaction.findUniqueOrThrow({
    where: { id },
    select: {
      amountPaise: true,
      payoutStatus: true,
      payoutReference: true,
      payoutUpiId: true,
      processedById: true,
      processedAt: true,
      note: true,
    },
  })
}
async function request(amountPaise: number, upiId = "aarav@okaxis") {
  return requestPayout({ student: aarav, amountPaise, upiId })
}
async function settle(result: Awaited<ReturnType<typeof requestPayout>>) {
  if (result.ok)
    await markPayoutPaid({ adminId: admin.id, payoutId: result.payoutId, reference: utr() })
}

/** Money the tests can withdraw: an admin adjustment, which is free at once. */
const FLOAT_PAISE = 500_000

beforeAll(async () => {
  // Nothing waiting from the seed, so each test starts with no open request.
  expect(
    await db.walletTransaction.count({
      where: { studentId: aarav.studentId, payoutStatus: "REQUESTED" },
    }),
  ).toBe(0)
  // The database allows a wallet adjustment only by an admin (cr_wallet_transactions_insert).
  await db.walletTransaction.create({
    data: {
      studentId: aarav.studentId,
      type: "ADJUSTMENT",
      amountPaise: FLOAT_PAISE,
      processedById: admin.id,
      note: "Payout tests: money to withdraw",
    },
  })
})

afterAll(async () => {
  await db.$disconnect()
})

// ---------------------------------------------------------------------------------------

describe("requesting a payout", () => {
  test("whole rupees, at least ₹100", async () => {
    expect(await request(PAYOUT_MIN_PAISE - 100)).toEqual({ ok: false, reason: "TOO_SMALL" })
    expect(await request(10_050)).toEqual({ ok: false, reason: "TOO_SMALL" })
    expect(await request(0)).toEqual({ ok: false, reason: "TOO_SMALL" })
  })

  test("a student with nothing available can't withdraw", async () => {
    const user = await db.user.create({
      data: {
        name: "Empty Wallet",
        email: `payout.empty.${stamp}@example.com`,
        emailVerified: true,
      },
      select: { id: true, name: true },
    })
    const profile = await ensureStudentProfile(user)
    expect(
      await requestPayout({
        student: { userId: user.id, studentId: profile.id, name: user.name },
        amountPaise: PAYOUT_MIN_PAISE,
        upiId: "empty@okaxis",
      }),
    ).toEqual({ ok: false, reason: "NOT_ENOUGH", availablePaise: 0 })
  })

  test("takes the money out of the wallet at once and tells the admins", async () => {
    const before = await balance(aarav.studentId)
    const result = await request(PAYOUT_MIN_PAISE)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(await balance(aarav.studentId)).toBe(before - PAYOUT_MIN_PAISE)
    expect(await payout(result.payoutId)).toMatchObject({
      amountPaise: -PAYOUT_MIN_PAISE,
      payoutStatus: "REQUESTED",
      payoutUpiId: "aarav@okaxis",
      payoutReference: null,
      processedById: null,
    })
    const told = await db.notification.findMany({
      where: { dedupeKey: `payout:${result.payoutId}:requested` },
      select: { userId: true, type: true, title: true, body: true },
    })
    expect(told.length).toBeGreaterThan(0)
    expect(told.map((n) => n.userId)).toContain(admin.id)
    expect(told[0]).toMatchObject({
      type: "PAYOUT_REQUESTED",
      title: `Payout request from ${aarav.name}`,
    })
    expect(told[0]!.body).toContain("₹100 to aarav@okaxis")
    const logged = await db.activityEvent.findFirst({
      where: { action: "PAYOUT_REQUESTED", targetId: result.payoutId },
      select: { userId: true },
    })
    expect(logged?.userId).toBe(aarav.userId)
  })

  test("only one request can wait at a time", async () => {
    expect(await request(PAYOUT_MIN_PAISE)).toEqual({ ok: false, reason: "ALREADY_OPEN" })
    // Clear it for the next tests.
    const open = await db.walletTransaction.findFirstOrThrow({
      where: { studentId: aarav.studentId, payoutStatus: "REQUESTED" },
      select: { id: true },
    })
    await markPayoutPaid({ adminId: admin.id, payoutId: open.id, reference: utr() })
  })
})

// ---------------------------------------------------------------------------------------

describe("the hold period", () => {
  test("money on hold can't be withdrawn; the rest can, to the rupee", async () => {
    const holds = await walletHolds(aarav.studentId, new Date())
    expect(holds.timeHeldPaise).toBeGreaterThan(0)
    const free = await withdrawable(aarav.studentId)
    const over = await request(free + 100)
    expect(over).toMatchObject({ ok: false, reason: "NOT_ENOUGH" })
    if (!over.ok) expect(over.availablePaise).toBe(await available(aarav.studentId))
    const exact = await request(free)
    expect(exact.ok).toBe(true)
    expect(await available(aarav.studentId)).toBeLessThan(100)
    // Give it back, so the later tests have money to withdraw.
    if (exact.ok) {
      await rejectPayout({
        adminId: admin.id,
        payoutId: exact.payoutId,
        note: "Payout test: returned.",
      })
    }
    expect(await withdrawable(aarav.studentId)).toBe(free)
  })

  test("a new reward is held for 15 days from the fee, then frees up", async () => {
    // A fresh referrer whose only money is one new reward.
    const referrerUser = await db.user.create({
      data: {
        name: "Hold Referrer",
        email: `payout.hold.${stamp}@example.com`,
        emailVerified: true,
      },
      select: { id: true, name: true },
    })
    const referrer = await ensureStudentProfile(referrerUser)
    const friendUser = await db.user.create({
      data: {
        name: "Hold Friend",
        email: `payout.friend.${stamp}@example.com`,
        emailVerified: true,
      },
      select: { id: true, name: true },
    })
    const friend = await ensureStudentProfile(friendUser)
    await attributeReferral(friend.id, referrer.referralCode)

    const course = await db.course.findFirstOrThrow({
      where: { isActive: true, partner: { slug: "vidya-academy" } },
      select: {
        id: true,
        baseFeePaise: true,
        partner: { select: { id: true, discountBps: true } },
      },
    })
    const price = computeCouponPricing({
      baseFeePaise: course.baseFeePaise,
      discountBps: course.partner.discountBps,
      commissionBps: 0,
    })
    const issued = await issueCoupon({
      actor: { role: "STUDENT", userId: friendUser.id, studentId: friend.id },
      courseId: course.id,
      shown: {
        baseFeePaise: price.baseFeePaise,
        discountBps: price.discountBps,
        finalFeePaise: price.finalFeePaise,
      },
    })
    if (!issued.ok) throw new Error(`coupon: ${issued.reason}`)
    const staff = await db.user.findFirstOrThrow({
      where: { partnerId: course.partner.id },
      select: { id: true },
    })
    const actor = { role: "CLASS", userId: staff.id, partnerId: course.partner.id } as const
    const steps = [
      ["COUPON_ISSUED", "APPLIED"],
      ["APPLIED", "ADMITTED"],
      ["ADMITTED", "FEE_PAID"],
    ] as const
    let paidAt = new Date()
    for (const [from, to] of steps) {
      const result = await transitionEnrollment({
        enrollmentId: issued.enrollmentId,
        from,
        to,
        actor,
        fee:
          to === "FEE_PAID"
            ? { amountCollectedPaise: price.finalFeePaise, receiptNumber: `HOLD-${stamp}` }
            : undefined,
      })
      if (!result.ok) throw new Error(`${to}: ${result.reason}`)
      paidAt = result.at
    }

    const releaseAt = new Date(paidAt.getTime() + REWARD_HOLD_DAYS * DAY_MS)
    expect(await balance(referrer.id)).toBe(REFERRAL_REWARD_PAISE)
    const holds = await walletHolds(referrer.id, new Date())
    expect(holds).toMatchObject({
      heldPaise: REFERRAL_REWARD_PAISE,
      timeHeldPaise: REFERRAL_REWARD_PAISE,
      reviewPaise: 0,
      nextRelease: { availableAt: releaseAt, amountPaise: REFERRAL_REWARD_PAISE },
    })
    expect(
      await requestPayout({
        student: { userId: referrerUser.id, studentId: referrer.id, name: referrerUser.name },
        amountPaise: PAYOUT_MIN_PAISE,
        upiId: "hold@okaxis",
      }),
    ).toEqual({ ok: false, reason: "NOT_ENOUGH", availablePaise: 0 })

    // The database's rule, checked at the edges of the hold: held until the release
    // moment, free from it.
    const heldAt = async (at: Date) =>
      (
        await db.$queryRaw<
          { held: number }[]
        >`SELECT cr_wallet_held_paise(${referrer.id}, ${at}) AS held`
      )[0]!.held
    expect(await heldAt(new Date(releaseAt.getTime() - 1))).toBe(REFERRAL_REWARD_PAISE)
    expect(await heldAt(releaseAt)).toBe(0)
    expect((await walletHolds(referrer.id, releaseAt)).heldPaise).toBe(0)
  })
})

// ---------------------------------------------------------------------------------------

describe("a reward under fraud review", () => {
  test("can't be withdrawn while the flag is open, and frees up when it's dismissed", async () => {
    // One of Aarav's rewards that is past its hold, so only the flag can hold it.
    const [free] = await db.$queryRaw<{ referral_id: string; amount_paise: number }[]>`
      SELECT w.referral_id, h.amount_paise
      FROM cr_wallet_credit_holds(${aarav.studentId}, now()) h
      JOIN wallet_transactions w ON w.id = h.transaction_id
      WHERE w.type = 'REFERRAL_REWARD' AND NOT h.time_held AND NOT h.under_review
      LIMIT 1`
    expect(free, "a reward past its hold").toBeDefined()
    const before = await available(aarav.studentId)

    const flag = await raiseManualFlag({
      adminId: admin.id,
      subject: { type: "REFERRAL", id: free!.referral_id },
      summary: "Payout test: checking this referral.",
    })
    const holds = await walletHolds(aarav.studentId, new Date())
    expect(holds.reviewPaise).toBeGreaterThan(0)
    expect(holds.byTransaction.size).toBeGreaterThan(0)
    // The flagged reward (and every tier bonus, while any referral is under review) is held.
    const whileOpen = await available(aarav.studentId)
    expect(before - whileOpen).toBeGreaterThanOrEqual(free!.amount_paise)
    // What was free a moment ago can't be withdrawn now.
    const blocked = await request(Math.floor(before / 100) * 100)
    expect(blocked).toMatchObject({ ok: false, reason: "NOT_ENOUGH", availablePaise: whileOpen })

    await reviewFlag({
      admin: { role: "ADMIN", userId: admin.id },
      flagId: flag.id,
      outcome: "DISMISSED",
      note: "Payout test: looked fine.",
      fixes: {},
    })
    expect((await walletHolds(aarav.studentId, new Date())).reviewPaise).toBe(0)
    expect(await available(aarav.studentId)).toBe(before)
  })
})

// ---------------------------------------------------------------------------------------

describe("paying out with a bank reference (UTR)", () => {
  let payoutId = ""
  const reference = utr()

  beforeAll(async () => {
    // Free up money: reject-and-return isn't the point here, so pay from what's available.
    const result = await request(PAYOUT_MIN_PAISE, "aarav.k@okhdfcbank")
    if (!result.ok)
      throw new Error(`request: ${result.reason} (available ${await available(aarav.studentId)})`)
    payoutId = result.payoutId
  })

  test("the UTR is stored as letters and digits only", () => {
    expect(normalizePayoutReference(" utr 4521-8890 ")).toBe("UTR45218890")
    expect(normalizePayoutReference("12345")).toBeNull()
    expect(normalizePayoutReference("UTR/4521/8890")).toBeNull()
    expect(normalizePayoutReference("A".repeat(31))).toBeNull()
  })

  test("marks it paid with the reference, the admin and the time; the money stays out", async () => {
    const before = await balance(aarav.studentId)
    await markPayoutPaid({ adminId: admin.id, payoutId, reference })
    const row = await payout(payoutId)
    expect(row).toMatchObject({
      payoutStatus: "PAID",
      payoutReference: reference,
      processedById: admin.id,
    })
    expect(row.processedAt).toBeInstanceOf(Date)
    expect(await balance(aarav.studentId)).toBe(before)
  })

  test("tells the student, with the amount, the UPI ID and the reference", async () => {
    const told = await db.notification.findFirstOrThrow({
      where: { dedupeKey: `payout:${payoutId}:paid` },
      select: { userId: true, title: true, body: true, data: true },
    })
    expect(told).toMatchObject({ userId: aarav.userId, title: "Payout sent" })
    expect(told.body).toBe(`₹100 was sent to aarav.k@okhdfcbank. Bank reference ${reference}.`)
    expect(told.data).toMatchObject({
      amountPaise: PAYOUT_MIN_PAISE,
      upiId: "aarav.k@okhdfcbank",
      reference,
    })
  })

  test("is in the admin log", async () => {
    const logged = await db.adminAction.findFirstOrThrow({
      where: { action: "PAYOUT_PAID", targetId: payoutId },
      select: { actorId: true, before: true, after: true },
    })
    expect(logged.actorId).toBe(admin.id)
    expect(logged.before).toEqual({ status: "REQUESTED" })
    expect(logged.after).toMatchObject({ status: "PAID", amountPaise: PAYOUT_MIN_PAISE, reference })
  })

  test("the same UTR can't be recorded on another payout", async () => {
    const second = await request(PAYOUT_MIN_PAISE)
    if (!second.ok) throw new Error(`request: ${second.reason}`)
    await expect(
      markPayoutPaid({ adminId: admin.id, payoutId: second.payoutId, reference }),
    ).rejects.toMatchObject({
      name: "PayoutReviewError",
      field: "reference",
    })
    expect((await payout(second.payoutId)).payoutStatus).toBe("REQUESTED")
    await settle(second)
  })

  test("a payout that doesn't exist can't be paid", async () => {
    await expect(
      markPayoutPaid({
        adminId: admin.id,
        payoutId: "01a2789f-0000-7000-8000-000000000000",
        reference: utr(),
      }),
    ).rejects.toThrow("That payout no longer exists.")
  })
})

// ---------------------------------------------------------------------------------------

describe("rejecting a payout", () => {
  test("puts the money back in the wallet, with a ledger entry, and says why", async () => {
    const before = await balance(aarav.studentId)
    const result = await request(PAYOUT_MIN_PAISE, "wrong@okaxis")
    if (!result.ok) throw new Error(`request: ${result.reason}`)
    expect(await balance(aarav.studentId)).toBe(before - PAYOUT_MIN_PAISE)

    await rejectPayout({
      adminId: admin.id,
      payoutId: result.payoutId,
      note: "The UPI ID didn't match your name.",
    })
    expect(await balance(aarav.studentId)).toBe(before)
    expect(await payout(result.payoutId)).toMatchObject({
      payoutStatus: "REJECTED",
      note: "The UPI ID didn't match your name.",
      processedById: admin.id,
      payoutReference: null,
    })
    const returned = await db.walletTransaction.findFirstOrThrow({
      where: { reversesId: result.payoutId },
      select: { type: true, amountPaise: true },
    })
    expect(returned).toEqual({ type: "PAYOUT_REVERSAL", amountPaise: PAYOUT_MIN_PAISE })
    const told = await db.notification.findFirstOrThrow({
      where: { dedupeKey: `payout:${result.payoutId}:rejected` },
      select: { userId: true, title: true, body: true },
    })
    expect(told).toEqual({
      userId: aarav.userId,
      title: "Payout not sent",
      body: "The UPI ID didn't match your name. The ₹100 is back in your wallet.",
    })
    const logged = await db.adminAction.findFirstOrThrow({
      where: { action: "PAYOUT_REJECTED", targetId: result.payoutId },
      select: { reason: true },
    })
    expect(logged.reason).toBe("The UPI ID didn't match your name.")
  })

  test("the student can ask again straight after", async () => {
    const again = await request(PAYOUT_MIN_PAISE, "right@okaxis")
    expect(again.ok).toBe(true)
    await settle(again)
  })
})

// ---------------------------------------------------------------------------------------

describe("double submits", () => {
  test("two requests at the same moment make one payout", async () => {
    const before = await balance(aarav.studentId)
    const results = await Promise.all([request(PAYOUT_MIN_PAISE), request(PAYOUT_MIN_PAISE)])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: "ALREADY_OPEN" }])
    expect(
      await db.walletTransaction.count({
        where: { studentId: aarav.studentId, payoutStatus: "REQUESTED" },
      }),
    ).toBe(1)
    expect(await balance(aarav.studentId)).toBe(before - PAYOUT_MIN_PAISE)
    await settle(results.find((r) => r.ok)!)
  })

  test("two admins paying the same payout at once: one wins, the other is told", async () => {
    const result = await request(PAYOUT_MIN_PAISE)
    if (!result.ok) throw new Error(`request: ${result.reason}`)
    const [first, second] = [utr(), utr()]
    const outcomes = await Promise.allSettled([
      markPayoutPaid({ adminId: admin.id, payoutId: result.payoutId, reference: first }),
      markPayoutPaid({ adminId: admin.id, payoutId: result.payoutId, reference: second }),
    ])
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1)
    const refused = outcomes.find((o) => o.status === "rejected") as PromiseRejectedResult
    expect(refused.reason).toBeInstanceOf(PayoutReviewError)
    expect(refused.reason.message).toBe("Another admin has already reviewed this payout.")
    const row = await payout(result.payoutId)
    expect(row.payoutStatus).toBe("PAID")
    expect([first, second]).toContain(row.payoutReference)
  })

  test("paying and rejecting at once: one happens, and the money adds up", async () => {
    const before = await balance(aarav.studentId)
    const result = await request(PAYOUT_MIN_PAISE)
    if (!result.ok) throw new Error(`request: ${result.reason}`)
    const outcomes = await Promise.allSettled([
      markPayoutPaid({ adminId: admin.id, payoutId: result.payoutId, reference: utr() }),
      rejectPayout({ adminId: admin.id, payoutId: result.payoutId, note: "Payout test: race." }),
    ])
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1)
    const row = await payout(result.payoutId)
    const reversals = await db.walletTransaction.count({ where: { reversesId: result.payoutId } })
    if (row.payoutStatus === "PAID") {
      expect(reversals).toBe(0)
      expect(await balance(aarav.studentId)).toBe(before - PAYOUT_MIN_PAISE)
    } else {
      expect(row.payoutStatus).toBe("REJECTED")
      expect(reversals).toBe(1)
      expect(await balance(aarav.studentId)).toBe(before)
    }
  })

  test("a payout already reviewed can't be reviewed again", async () => {
    const result = await request(PAYOUT_MIN_PAISE)
    if (!result.ok) throw new Error(`request: ${result.reason}`)
    await rejectPayout({
      adminId: admin.id,
      payoutId: result.payoutId,
      note: "Payout test: first.",
    })
    const before = await balance(aarav.studentId)
    await expect(
      rejectPayout({ adminId: admin.id, payoutId: result.payoutId, note: "Payout test: again." }),
    ).rejects.toThrow("Another admin has already reviewed this payout.")
    await expect(
      markPayoutPaid({ adminId: admin.id, payoutId: result.payoutId, reference: utr() }),
    ).rejects.toThrow("Another admin has already reviewed this payout.")
    // The money came back once, not twice.
    expect(await balance(aarav.studentId)).toBe(before)
    expect(await db.walletTransaction.count({ where: { reversesId: result.payoutId } })).toBe(1)
  })

  test("a payout that doesn't exist can't be rejected", async () => {
    await expect(
      rejectPayout({
        adminId: admin.id,
        payoutId: "01a2789f-0000-7000-8000-000000000000",
        note: "Payout test.",
      }),
    ).rejects.toThrow("That payout no longer exists.")
  })
})

// ---------------------------------------------------------------------------------------

describe("the payout lists", () => {
  test("each tab shows its payouts, amounts as positive, with counts and totals", async () => {
    const open = await request(PAYOUT_MIN_PAISE, "listed@okaxis")
    if (!open.ok) throw new Error(`request: ${open.reason}`)
    const flag = await raiseManualFlag({
      adminId: admin.id,
      subject: { type: "PAYOUT", id: open.payoutId },
      summary: "Payout test: flagged payout.",
    })

    const waiting = await listPayouts("requested", 1)
    const row = waiting.items.find((item) => item.id === open.payoutId)
    expect(row).toMatchObject({
      amountPaise: PAYOUT_MIN_PAISE,
      payoutUpiId: "listed@okaxis",
      payoutStatus: "REQUESTED",
    })
    expect(row!.flags.map((f) => f.id)).toContain(flag.id)
    expect(waiting.counts.requested.count).toBe(waiting.total)

    const paid = await listPayouts("paid", 1)
    expect(paid.items.length).toBeGreaterThan(0)
    expect(
      paid.items.every(
        (item) => item.payoutStatus === "PAID" && item.amountPaise > 0 && item.payoutReference,
      ),
    ).toBe(true)
    // Newest first in the history tabs.
    const times = paid.items.map((item) => item.processedAt!.getTime())
    expect(times).toEqual([...times].sort((a, b) => b - a))
    expect(paid.counts.paid).toEqual({ count: paid.total, paise: expect.any(Number) })

    const rejected = await listPayouts("rejected", 1)
    expect(rejected.items.every((item) => item.payoutStatus === "REJECTED")).toBe(true)
    expect(rejected.pages).toBe(Math.max(1, Math.ceil(rejected.total / 25)))

    // Past the last page: no rows and no flag lookup.
    const beyond = await listPayouts("paid", 10_000)
    expect(beyond.items).toEqual([])

    await reviewFlag({
      admin: { role: "ADMIN", userId: admin.id },
      flagId: flag.id,
      outcome: "DISMISSED",
      note: "Payout test.",
      fixes: {},
    })
    await settle(open)
  })

  test("the wallet shows the student's three latest payouts, newest first", async () => {
    const recent = await recentPayouts(aarav.studentId)
    expect(recent).toHaveLength(3)
    const times = recent.map((item) => item.createdAt.getTime())
    expect(times).toEqual([...times].sort((a, b) => b - a))
  })
})
