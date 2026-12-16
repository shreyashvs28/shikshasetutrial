import { describe, expect, test, vi } from "vitest"

import { parseRupees, rupeesInput } from "@/lib/class-leads"
import {
  COUPON_CODE_PATTERN,
  CROCKFORD_ALPHABET,
  generateCouponCode,
  normalizeCouponCode,
} from "@/lib/codes"
import { isLapsed, journeyPosition } from "@/lib/coupon-status"
import { computeCouponPricing } from "@/lib/pricing"
import type * as StateMachineModule from "@/server/coupons/state-machine"

type StateMachine = typeof StateMachineModule

vi.mock("@/server/db", () => ({
  db: {
    course: { findUnique: vi.fn() },
    enrollment: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}))
vi.mock("@/server/coupons/state-machine", async () => {
  // The real TransitionError and SYSTEM_ACTOR; the database steps are faked.
  const actual = await vi.importActual<StateMachine>("@/server/coupons/state-machine")
  return { ...actual, applyTransition: vi.fn(), openEnrollment: vi.fn() }
})
vi.mock("@/server/notifications/notify", () => ({ notify: vi.fn() }))
vi.mock("@/server/fraud/signals", () => ({
  raiseAutomaticFlags: vi.fn(),
  overchargedFlag: vi.fn(),
}))
vi.mock("@/server/referrals/rewards", () => ({}))

const { db } = await import("@/server/db")
const machine = await import("@/server/coupons/state-machine")
const { issueCoupon } = await import("@/server/coupons/issue")

// ---------------------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------------------

describe("computeCouponPricing", () => {
  test("a typical coupon: 15% off ₹45,000 with 10% commission", () => {
    expect(
      computeCouponPricing({ baseFeePaise: 4_500_000, discountBps: 1500, commissionBps: 1000 }),
    ).toEqual({
      baseFeePaise: 4_500_000,
      discountBps: 1500,
      discountPaise: 675_000,
      finalFeePaise: 3_825_000,
      commissionBps: 1000,
      commissionPaise: 382_500,
    })
  })

  test("the discount rounds half up to whole rupees", () => {
    // ₹1,005 × 10% = ₹100.50 -> ₹101; ₹1,004 × 10% = ₹100.40 -> ₹100
    expect(
      computeCouponPricing({ baseFeePaise: 100_500, discountBps: 1000, commissionBps: 0 }),
    ).toMatchObject({ discountPaise: 10_100, finalFeePaise: 90_400 })
    expect(
      computeCouponPricing({ baseFeePaise: 100_400, discountBps: 1000, commissionBps: 0 }),
    ).toMatchObject({ discountPaise: 10_000, finalFeePaise: 90_400 })
  })

  test("the commission rounds half up to the paisa", () => {
    // ₹1 final fee × 0.5% = 0.5 paise -> 1 paisa
    expect(
      computeCouponPricing({ baseFeePaise: 100, discountBps: 1, commissionBps: 50 }),
    ).toMatchObject({ discountPaise: 0, finalFeePaise: 100, commissionPaise: 1 })
  })

  test("a tiny fee with a big discount prices to ₹0 (the admin forms refuse such courses)", () => {
    // ₹1 at 50% rounds the discount up to ₹1; ₹2 at 75% rounds ₹1.50 up to ₹2.
    expect(
      computeCouponPricing({ baseFeePaise: 100, discountBps: 5000, commissionBps: 0 })
        .finalFeePaise,
    ).toBe(0)
    expect(
      computeCouponPricing({ baseFeePaise: 200, discountBps: 7500, commissionBps: 0 })
        .finalFeePaise,
    ).toBe(0)
    expect(
      computeCouponPricing({ baseFeePaise: 300, discountBps: 7500, commissionBps: 0 })
        .finalFeePaise,
    ).toBe(100)
  })

  test("a discount below half a rupee is nothing", () => {
    expect(
      computeCouponPricing({ baseFeePaise: 100, discountBps: 4999, commissionBps: 0 })
        .discountPaise,
    ).toBe(0)
  })

  test("stays exact at the largest fee", () => {
    const pricing = computeCouponPricing({
      baseFeePaise: 2_147_483_600,
      discountBps: 7500,
      commissionBps: 5000,
    })
    expect(pricing.discountPaise).toBe(1_610_612_700)
    expect(pricing.finalFeePaise).toBe(536_870_900)
    expect(pricing.commissionPaise).toBe(268_435_450)
  })

  test("holds its rules across many prices", () => {
    for (let rupees = 1; rupees <= 200_000; rupees += 997) {
      for (const discountBps of [1, 250, 1000, 1499, 1500, 3333, 7500]) {
        const p = computeCouponPricing({
          baseFeePaise: rupees * 100,
          discountBps,
          commissionBps: 1250,
        })
        expect(p.discountPaise % 100).toBe(0) // whole rupees
        expect(p.finalFeePaise).toBe(p.baseFeePaise - p.discountPaise)
        expect(p.finalFeePaise).toBeGreaterThanOrEqual(0)
        // Never more than half a rupee away from the exact discount.
        expect(
          Math.abs(p.discountPaise - (p.baseFeePaise * discountBps) / 10_000),
        ).toBeLessThanOrEqual(50)
      }
    }
  })

  test.each([
    ["a fee in paise", { baseFeePaise: 4_500_050, discountBps: 1500, commissionBps: 1000 }],
    ["a fee under ₹1", { baseFeePaise: 0, discountBps: 1500, commissionBps: 1000 }],
    ["a fee too large", { baseFeePaise: 2_147_483_700, discountBps: 1500, commissionBps: 1000 }],
    ["no discount", { baseFeePaise: 4_500_000, discountBps: 0, commissionBps: 1000 }],
    ["a discount over 75%", { baseFeePaise: 4_500_000, discountBps: 7501, commissionBps: 1000 }],
    ["a commission over 50%", { baseFeePaise: 4_500_000, discountBps: 1500, commissionBps: 5001 }],
    ["a fractional discount", { baseFeePaise: 4_500_000, discountBps: 12.5, commissionBps: 1000 }],
  ])("refuses %s", (_label, input) => {
    expect(() => computeCouponPricing(input)).toThrow(RangeError)
  })
})

// ---------------------------------------------------------------------------------------
// Codes
// ---------------------------------------------------------------------------------------

describe("coupon codes", () => {
  test("look like CR-XXXXX-XXXXX in Crockford Base32", () => {
    for (let i = 0; i < 500; i++) expect(generateCouponCode()).toMatch(COUPON_CODE_PATTERN)
  })

  test("use every character of the alphabet with equal chance", () => {
    const bytes = Uint8Array.from({ length: 10 }, (_, i) => i * 31)
    const code = generateCouponCode(() => bytes)
    expect(code).toBe(
      `CR-${[0, 1, 2, 3, 4].map((i) => CROCKFORD_ALPHABET[(i * 31) & 31]).join("")}-${[
        5, 6, 7, 8, 9,
      ]
        .map((i) => CROCKFORD_ALPHABET[(i * 31) & 31])
        .join("")}`,
    )
    expect(CROCKFORD_ALPHABET).toHaveLength(32)
    expect(CROCKFORD_ALPHABET).not.toMatch(/[ILOU]/)
  })

  test.each([
    ["CR-7KQ4M-9XT2B", "CR-7KQ4M-9XT2B"],
    ["cr-7kq4m-9xt2b", "CR-7KQ4M-9XT2B"],
    ["  CR 7KQ4M 9XT2B ", "CR-7KQ4M-9XT2B"],
    ["7KQ4M9XT2B", "CR-7KQ4M-9XT2B"],
    ["CR7KQ4M9XT2B", "CR-7KQ4M-9XT2B"],
    ["7KQ4M-9XT2B", "CR-7KQ4M-9XT2B"],
    // Letters read as digits
    ["CR-7KQ4M-OXT2B", "CR-7KQ4M-0XT2B"],
    ["CR-7KQ4M-IXT2B", "CR-7KQ4M-1XT2B"],
    ["CR-7KQ4M-lXT2B", "CR-7KQ4M-1XT2B"],
    // The verify link, as a QR scanner pastes it
    ["https://classrefer.in/class/verify?code=CR-7KQ4M-9XT2B", "CR-7KQ4M-9XT2B"],
    ["https://classrefer.in/class/verify?x=1&code=cr%207kq4m%209xt2b#top", "CR-7KQ4M-9XT2B"],
  ])("normalises %j", (input, expected) => {
    expect(normalizeCouponCode(input)).toBe(expected)
  })

  test.each([
    "",
    "CR-7KQ4M-9XT2",
    "CR-7KQ4M-9XT2BX",
    "CR-7KQ4M-9XT2U", // U isn't in the alphabet
    "XX-7KQ4M-9XT2B",
    "https://classrefer.in/class/verify?code=%E0%A4",
    "<script>",
  ])("rejects %j", (input) => {
    expect(normalizeCouponCode(input)).toBeNull()
  })
})

// ---------------------------------------------------------------------------------------
// Expiry and the journey
// ---------------------------------------------------------------------------------------

describe("isLapsed", () => {
  const expiresAt = new Date("2026-12-14T10:00:00Z")
  const now = expiresAt.getTime()

  test("an unused coupon lapses at its expiry time exactly", () => {
    expect(isLapsed({ status: "COUPON_ISSUED", coupon: { expiresAt } }, now - 1)).toBe(false)
    expect(isLapsed({ status: "COUPON_ISSUED", coupon: { expiresAt } }, now)).toBe(true)
  })

  test("a coupon already applied never lapses", () => {
    expect(isLapsed({ status: "APPLIED", coupon: { expiresAt } }, now + 86_400_000)).toBe(false)
  })

  test("an enrollment without a coupon never lapses", () => {
    expect(isLapsed({ status: "COUPON_ISSUED", coupon: null }, now)).toBe(false)
  })
})

describe("journeyPosition", () => {
  test("follows the happy path", () => {
    expect(journeyPosition("COUPON_ISSUED", ["COUPON_ISSUED"])).toEqual({
      current: 1,
      halted: null,
    })
    expect(journeyPosition("FEE_PAID", [])).toEqual({ current: 4, halted: null })
  })

  test("shows where a journey stopped", () => {
    expect(journeyPosition("REJECTED", ["COUPON_ISSUED", "APPLIED", "REJECTED"])).toEqual({
      current: 2,
      halted: "REJECTED",
    })
    expect(journeyPosition("EXPIRED", ["COUPON_ISSUED", "EXPIRED"])).toEqual({
      current: 1,
      halted: "EXPIRED",
    })
  })

  test("keeps a correction after payment on the last step", () => {
    expect(
      journeyPosition("CANCELLED", [
        "COUPON_ISSUED",
        "APPLIED",
        "ADMITTED",
        "FEE_PAID",
        "CANCELLED",
      ]),
    ).toEqual({ current: 3, halted: "CANCELLED" })
  })
})

// ---------------------------------------------------------------------------------------
// The amount a class types
// ---------------------------------------------------------------------------------------

describe("parseRupees", () => {
  test.each([
    ["38250", 3_825_000],
    ["38,250", 3_825_000],
    ["₹ 38,250", 3_825_000],
    ["38250.5", 3_825_050],
    ["38250.50", 3_825_050],
    ["0.01", 1],
    ["21474836.47", 2_147_483_647],
  ])("%j is %d paise", (input, paise) => {
    expect(parseRupees(input)).toBe(paise)
  })

  test.each(["", "0", "0.00", "-500", "38250.505", "3.8e4", "abc", "123456789", "21474836.48"])(
    "rejects %j",
    (input) => {
      expect(parseRupees(input)).toBeNull()
    },
  )

  test("round-trips with rupeesInput", () => {
    for (const paise of [100, 3_825_000, 3_825_050, 1, 99]) {
      expect(parseRupees(rupeesInput(paise))).toBe(paise)
    }
  })
})

// ---------------------------------------------------------------------------------------
// issueCoupon, with the database faked
// ---------------------------------------------------------------------------------------

const actor = { role: "STUDENT", userId: "user-1", studentId: "student-1" } as const
const shown = { baseFeePaise: 4_500_000, discountBps: 1500, finalFeePaise: 3_825_000 }
const course = {
  id: "course-1",
  partnerId: "partner-1",
  isActive: true,
  partner: { status: "ACTIVE" },
}
const dbError = (code: string, constraint?: string) => ({
  meta: {
    driverAdapterError: { cause: { originalCode: code, constraint: { index: constraint } } },
  },
})

function setUp(options: { course?: unknown; existing?: unknown[] } = {}) {
  vi.mocked(db.course.findUnique).mockResolvedValue(
    (options.course === undefined ? course : options.course) as never,
  )
  const existing = [...(options.existing ?? [null])]
  vi.mocked(db.enrollment.findFirst).mockImplementation((async () =>
    existing.length > 1 ? existing.shift() : existing[0]) as never)
  vi.mocked(db.$transaction).mockImplementation((async (run: (tx: unknown) => unknown) =>
    run({})) as never)
}

describe("issueCoupon", () => {
  test("issues a coupon with a fresh code", async () => {
    setUp()
    vi.mocked(machine.openEnrollment).mockResolvedValue({
      enrollmentId: "enrollment-1",
      code: "CR-7KQ4M-9XT2B",
      expiresAt: new Date(),
    })
    await expect(issueCoupon({ actor, courseId: "course-1", shown })).resolves.toEqual({
      ok: true,
      enrollmentId: "enrollment-1",
    })
    const request = vi.mocked(machine.openEnrollment).mock.calls[0]![1]
    expect(request).toMatchObject({
      actor,
      course: { id: "course-1", partnerId: "partner-1" },
      shown,
    })
    expect(request.code).toMatch(COUPON_CODE_PATTERN)
  })

  test.each([
    ["a missing course", null],
    ["an inactive course", { ...course, isActive: false }],
    ["a class that isn't accepting coupons", { ...course, partner: { status: "PENDING" } }],
  ])("refuses %s", async (_label, value) => {
    setUp({ course: value })
    await expect(issueCoupon({ actor, courseId: "course-1", shown })).resolves.toEqual({
      ok: false,
      reason: "UNAVAILABLE",
    })
    expect(machine.openEnrollment).not.toHaveBeenCalled()
  })

  test("points to the open coupon the student already has", async () => {
    setUp({
      existing: [
        {
          id: "enrollment-0",
          status: "APPLIED",
          coupon: { expiresAt: new Date(Date.now() - 1000) },
        },
      ],
    })
    await expect(issueCoupon({ actor, courseId: "course-1", shown })).resolves.toEqual({
      ok: false,
      reason: "ACTIVE_EXISTS",
      enrollmentId: "enrollment-0",
    })
  })

  test("expires a lapsed coupon first, in the same transaction, then issues", async () => {
    setUp({
      existing: [
        {
          id: "enrollment-0",
          status: "COUPON_ISSUED",
          coupon: { expiresAt: new Date(Date.now() - 1000) },
        },
      ],
    })
    vi.mocked(machine.openEnrollment).mockResolvedValue({
      enrollmentId: "enrollment-1",
      code: "CR-7KQ4M-9XT2B",
      expiresAt: new Date(),
    })
    await expect(issueCoupon({ actor, courseId: "course-1", shown })).resolves.toEqual({
      ok: true,
      enrollmentId: "enrollment-1",
    })
    expect(machine.applyTransition).toHaveBeenCalledWith(expect.anything(), {
      enrollmentId: "enrollment-0",
      from: "COUPON_ISSUED",
      to: "EXPIRED",
      actor: { role: "SYSTEM" },
    })
  })

  test("keeps the old coupon when the database says it hasn't expired yet", async () => {
    setUp({
      existing: [
        {
          id: "enrollment-0",
          status: "COUPON_ISSUED",
          coupon: { expiresAt: new Date(Date.now() - 1000) },
        },
      ],
    })
    vi.mocked(machine.applyTransition).mockRejectedValue(
      new machine.TransitionError("NOT_YET_EXPIRED", "valid until…"),
    )
    await expect(issueCoupon({ actor, courseId: "course-1", shown })).resolves.toEqual({
      ok: false,
      reason: "ACTIVE_EXISTS",
      enrollmentId: "enrollment-0",
    })
  })

  test("issues again when the expiry job got to the lapsed coupon first", async () => {
    const lapsed = {
      id: "enrollment-0",
      status: "COUPON_ISSUED",
      coupon: { expiresAt: new Date(Date.now() - 1000) },
    }
    // Seen lapsed, then gone (expired by the job), then nothing open on the retry.
    setUp({ existing: [lapsed, null] })
    vi.mocked(machine.applyTransition).mockRejectedValueOnce(
      new machine.TransitionError("STALE", "just updated"),
    )
    vi.mocked(machine.openEnrollment).mockResolvedValue({
      enrollmentId: "enrollment-1",
      code: "CR-7KQ4M-9XT2B",
      expiresAt: new Date(),
    })
    await expect(issueCoupon({ actor, courseId: "course-1", shown })).resolves.toEqual({
      ok: true,
      enrollmentId: "enrollment-1",
    })
  })

  test("retries with a new code when the code is already taken", async () => {
    setUp()
    vi.mocked(machine.openEnrollment)
      .mockRejectedValueOnce(dbError("23505", "coupons_code_key"))
      .mockRejectedValueOnce(dbError("23505", "coupons_code_key"))
      .mockResolvedValueOnce({
        enrollmentId: "enrollment-1",
        code: "CR-7KQ4M-9XT2B",
        expiresAt: new Date(),
      })
    await expect(issueCoupon({ actor, courseId: "course-1", shown })).resolves.toMatchObject({
      ok: true,
    })
    const codes = vi.mocked(machine.openEnrollment).mock.calls.map(([, request]) => request.code)
    expect(codes).toHaveLength(3)
  })

  test("gives up after four code clashes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    setUp()
    vi.mocked(machine.openEnrollment).mockRejectedValue(dbError("23505", "coupons_code_key"))
    await expect(issueCoupon({ actor, courseId: "course-1", shown })).resolves.toEqual({
      ok: false,
      reason: "FAILED",
    })
    expect(machine.openEnrollment).toHaveBeenCalledTimes(4)
  })

  test("a double click finds the coupon the first click issued", async () => {
    setUp({ existing: [null, { id: "enrollment-9", status: "COUPON_ISSUED", coupon: null }] })
    vi.mocked(machine.openEnrollment).mockRejectedValue(
      dbError("23505", "enrollments_one_active_coupon_per_student_course"),
    )
    await expect(issueCoupon({ actor, courseId: "course-1", shown })).resolves.toEqual({
      ok: false,
      reason: "ACTIVE_EXISTS",
      enrollmentId: "enrollment-9",
    })
  })

  test.each([
    ["CR008", "PRICE_CHANGED"],
    ["CR009", "UNAVAILABLE"],
  ])("the database's %s becomes %s", async (code, reason) => {
    setUp()
    vi.mocked(machine.openEnrollment).mockRejectedValue(dbError(code))
    await expect(issueCoupon({ actor, courseId: "course-1", shown })).resolves.toEqual({
      ok: false,
      reason,
    })
  })
})
