import { beforeEach, describe, expect, test, vi } from "vitest"

import { generateReferralCode, REFERRAL_CODE_PATTERN } from "@/lib/codes"
import { mailbox } from "@/lib/mailbox"
import {
  isReferralTier,
  nextReferralTier,
  REFERRAL_MAX_EARNINGS_PAISE,
  REFERRAL_REWARD_LIMIT,
  REFERRAL_REWARD_PAISE,
  REFERRAL_TIERS,
  referralLink,
  referralMessage,
  referralTierFor,
  REWARD_HOLD_DAYS,
  shortName,
} from "@/lib/referrals"
import { normalizeReferralCode } from "@/lib/validation/auth"

vi.mock("@/server/notifications/notify", () => ({ notify: vi.fn() }))
vi.mock("@/server/activity/log", () => ({
  recordActivity: vi.fn(),
  SYSTEM_ACTIVITY_ACTOR: { role: "SYSTEM" },
}))
vi.mock("@/server/admin/audit", () => ({ recordAdminAction: vi.fn() }))
vi.mock("@/server/fraud/signals", () => ({
  checkReferralSignals: vi.fn(),
  raiseAutomaticFlags: vi.fn(),
}))

const { notify } = await import("@/server/notifications/notify")
const { recordActivity } = await import("@/server/activity/log")
const { recordAdminAction } = await import("@/server/admin/audit")
const { checkReferralSignals, raiseAutomaticFlags } = await import("@/server/fraud/signals")
const { qualifyReferralOnFeePaid, voidReferral } = await import("@/server/referrals/rewards")

type Sent = {
  userId: string
  type: string
  title: string
  body: string
  href?: string
  send?: boolean
}
/** The notifications passed to the first notify() call. */
const sent = () => vi.mocked(notify).mock.calls[0]![1] as unknown as Sent[]

// ---------------------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------------------

describe("programme rules", () => {
  test("₹1,000 a friend, for up to 10 friends, held 15 days", () => {
    expect(REFERRAL_REWARD_PAISE).toBe(100_000)
    expect(REFERRAL_REWARD_LIMIT).toBe(10)
    expect(REWARD_HOLD_DAYS).toBe(15)
  })

  test("tiers at 3, 5 and 10 friends with their bonuses and badges", () => {
    expect(REFERRAL_TIERS).toEqual([
      { tier: 3, badge: "Bronze", bonusPaise: 30_000 },
      { tier: 5, badge: "Silver", bonusPaise: 50_000 },
      { tier: 10, badge: "Gold", bonusPaise: 100_000 },
    ])
    expect(REFERRAL_MAX_EARNINGS_PAISE).toBe(1_180_000)
  })

  test.each([
    [0, null, 3],
    [2, null, 3],
    [3, 3, 5],
    [4, 3, 5],
    [5, 5, 10],
    [9, 5, 10],
    [10, 10, null],
    [25, 10, null],
  ])("%d friends: tier %s, next %s", (count, tier, next) => {
    expect(referralTierFor(count)).toBe(tier)
    expect(nextReferralTier(count)).toBe(next)
    expect(isReferralTier(count)).toBe(count === 3 || count === 5 || count === 10)
  })

  test("the share link and message", () => {
    expect(referralLink("https://classrefer.in//", "AARAV7K2Q")).toBe(
      "https://classrefer.in/r/AARAV7K2Q",
    )
    expect(referralMessage({ code: "AARAV7K2Q", link: "https://x/r/AARAV7K2Q" })).toContain(
      "AARAV7K2Q",
    )
  })

  test.each([
    ["Aarav Kulkarni", "Aarav K."],
    ["Dr. Meera Iyer", "Meera I."],
    ["Kabir", "Kabir"],
    ["  Riya  Sharma  Patil ", "Riya P."],
    ["ananya rao", "ananya R."],
  ])("other students see %j as %j", (name, short) => {
    expect(shortName(name)).toBe(short)
  })
})

describe("referral codes", () => {
  test("start with the first name and end with 4 random characters", () => {
    expect(generateReferralCode("Aarav", () => new Uint8Array([7, 18, 2, 23]))).toBe("AARAV7J2Q")
    for (const name of ["Aarav", "Śrī", "Ñandu", "Kabir-Ali", "Bartholomew", "李", "X"]) {
      expect(generateReferralCode(name)).toMatch(REFERRAL_CODE_PATTERN)
    }
    expect(generateReferralCode("Bartholomew").slice(0, 8)).toBe("BARTHOLO")
    expect(generateReferralCode("李").slice(0, 2)).toBe("CR")
  })

  test.each([
    ["AARAV7K2Q", "AARAV7K2Q"],
    [" aarav7k2q ", "AARAV7K2Q"],
    ["aarav-7k2q", "AARAV7K2Q"],
    ["AARAV 7K2Q", "AARAV7K2Q"],
  ])("accepts %j", (input, code) => {
    expect(normalizeReferralCode(input)).toBe(code)
  })

  // Letters first (2-8), then exactly 4 Crockford characters, so at least 6 characters.
  test.each(["", "AB7K2", "A7K2Q", "AARAV7K2QU", "123456", null, 42, "AARAVBERTH7K2Q"])(
    "rejects %j",
    (input) => {
      expect(normalizeReferralCode(input)).toBeNull()
    },
  )
})

describe("mailbox (self-referral check)", () => {
  test.each([
    ["Aarav.K+2@GMAIL.com", "aaravk@gmail.com"],
    ["a.a.r.a.v@googlemail.com", "aarav@gmail.com"],
    ["aarav+classes@example.com", "aarav@example.com"],
    ["Aarav.K@example.com", "aarav.k@example.com"],
  ])("%s delivers to %s", (email, box) => {
    expect(mailbox(email)).toBe(box)
  })
})

// ---------------------------------------------------------------------------------------
// qualifyReferralOnFeePaid with a fake transaction
// ---------------------------------------------------------------------------------------

type Referral = {
  id: string
  status: string
  referrer_id: string
  referrer_user_id: string
  referrer_name: string
  referee_user_id: string
  referee_name: string
}

const referralRow: Referral = {
  id: "referral-1",
  status: "PENDING",
  referrer_id: "referrer-1",
  referrer_user_id: "user-referrer",
  referrer_name: "Aarav Kulkarni",
  referee_user_id: "user-friend",
  referee_name: "Riya Patil",
}
const at = new Date("2026-12-01T10:00:00Z")
const input = {
  enrollmentId: "enrollment-1",
  studentId: "friend-1",
  className: "Vidya Academy",
  at,
}

function qualifyTx(options: {
  referral?: Referral | null
  rewarded?: number
  updated?: number
  heldTiers?: number[]
}) {
  const created: { type: string; amountPaise: number; bonusTier?: number; availableAt?: Date }[] =
    []
  const tx = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) =>
      strings.join("").includes("FOR UPDATE")
        ? [{ wallet_balance_paise: 0 }]
        : options.referral === null
          ? []
          : [options.referral ?? referralRow],
    ),
    referral: {
      count: vi.fn(async () => options.rewarded ?? 0),
      updateMany: vi.fn(async () => ({ count: options.updated ?? 1 })),
    },
    walletTransaction: {
      create: vi.fn(async ({ data }: { data: (typeof created)[number] }) => {
        created.push(data)
        return { id: `tx-${created.length}` }
      }),
      findMany: vi.fn(async () =>
        (options.heldTiers ?? []).map((tier) => ({
          id: `bonus-${tier}`,
          bonusTier: tier,
          amountPaise: 0,
          referralId: "r",
        })),
      ),
    },
  }
  return { tx: tx as never, created, raw: tx }
}

describe("qualifyReferralOnFeePaid", () => {
  test("does nothing for a student nobody referred", async () => {
    const { tx, created } = qualifyTx({ referral: null })
    await expect(qualifyReferralOnFeePaid(tx, input)).resolves.toEqual({ outcome: "NONE" })
    expect(created).toEqual([])
    expect(notify).not.toHaveBeenCalled()
  })

  test.each(["QUALIFIED", "CAP_REACHED", "VOID"])(
    "does nothing for a referral already %s (only the first fee counts)",
    async (status) => {
      const { tx, created } = qualifyTx({ referral: { ...referralRow, status } })
      await expect(qualifyReferralOnFeePaid(tx, input)).resolves.toEqual({ outcome: "NONE" })
      expect(created).toEqual([])
    },
  )

  test("credits ₹1,000, held for 15 days from the fee", async () => {
    const { tx, created, raw } = qualifyTx({ rewarded: 0 })
    await expect(qualifyReferralOnFeePaid(tx, input)).resolves.toEqual({
      outcome: "QUALIFIED",
      tierReached: undefined,
    })
    expect(created).toEqual([
      expect.objectContaining({
        type: "REFERRAL_REWARD",
        amountPaise: 100_000,
        availableAt: new Date("2026-12-16T10:00:00Z"),
      }),
    ])
    expect(raw.referral.updateMany).toHaveBeenCalledWith({
      where: { id: "referral-1", status: "PENDING" },
      data: { status: "QUALIFIED", qualifyingEnrollmentId: "enrollment-1", qualifiedAt: at },
    })
    expect(checkReferralSignals).toHaveBeenCalledWith(tx, ["referral-1"])
  })

  test("tells the referrer and thanks the friend", async () => {
    const { tx } = qualifyTx({ rewarded: 0 })
    await qualifyReferralOnFeePaid(tx, input)
    const messages = sent()
    expect(messages).toHaveLength(2)
    expect(messages[0]).toMatchObject({
      userId: "user-referrer",
      type: "REFERRAL_QUALIFIED",
      title: "You earned ₹1,000",
      href: "/student/wallet",
      dedupeKey: "referral-qualified:referral-1",
    })
    expect(messages[0]!.body).toContain("Riya paid their fee at Vidya Academy")
    expect(messages[1]).toMatchObject({
      userId: "user-friend",
      title: "Thanks for joining with Aarav's code",
      send: false,
    })
    expect(recordActivity).toHaveBeenCalledWith(tx, [
      expect.objectContaining({ action: "REWARD_CREDITED", userId: "user-referrer" }),
    ])
  })

  test.each([
    [2, 3, 30_000, "Bronze"],
    [4, 5, 50_000, "Silver"],
    [9, 10, 100_000, "Gold"],
  ])("the friend after %d unlocks tier %d (+%d paise, %s)", async (before, tier, bonus, badge) => {
    const { tx, created } = qualifyTx({ rewarded: before })
    await expect(qualifyReferralOnFeePaid(tx, input)).resolves.toEqual({
      outcome: "QUALIFIED",
      tierReached: tier,
    })
    expect(created).toEqual([
      expect.objectContaining({ type: "REFERRAL_REWARD", amountPaise: 100_000 }),
      expect.objectContaining({ type: "TIER_BONUS", amountPaise: bonus, bonusTier: tier }),
    ])
    expect(sent().find((n) => n.type === "REFERRAL_TIER_UNLOCKED")?.title).toContain(
      `${badge} badge`,
    )
  })

  test.each([1, 3, 5, 7, 8])("no bonus for the friend after %d (not a tier)", async (before) => {
    const { tx, created } = qualifyTx({ rewarded: before })
    await qualifyReferralOnFeePaid(tx, input)
    expect(created.map((entry) => entry.type)).toEqual(["REFERRAL_REWARD"])
  })

  test("no second bonus for a tier whose bonus is still held", async () => {
    const { tx, created } = qualifyTx({ rewarded: 2, heldTiers: [3] })
    await expect(qualifyReferralOnFeePaid(tx, input)).resolves.toEqual({
      outcome: "QUALIFIED",
      tierReached: undefined,
    })
    expect(created.map((entry) => entry.type)).toEqual(["REFERRAL_REWARD"])
  })

  test("after 10 rewarded friends the referral is capped: no money, no email", async () => {
    const { tx, created, raw } = qualifyTx({ rewarded: 10 })
    await expect(qualifyReferralOnFeePaid(tx, input)).resolves.toEqual({
      outcome: "CAP_REACHED",
      tierReached: undefined,
    })
    expect(created).toEqual([])
    expect(raw.referral.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "CAP_REACHED" }) }),
    )
    expect(sent()).toEqual([expect.objectContaining({ title: "Riya paid their fee", send: false })])
  })

  test("a second fee at the same moment finds the referral taken and does nothing", async () => {
    const { tx, created } = qualifyTx({ rewarded: 0, updated: 0 })
    await expect(qualifyReferralOnFeePaid(tx, input)).resolves.toEqual({ outcome: "NONE" })
    expect(created).toEqual([])
    expect(notify).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------------------
// voidReferral with a fake transaction
// ---------------------------------------------------------------------------------------

function voidTx(options: {
  status?: string
  balance: number
  reward?: { id: string; amountPaise: number } | null
  remaining: number
  held?: { tier: number; amountPaise: number }[]
}) {
  const created: { type: string; amountPaise: number; reversesId?: string }[] = []
  const tx = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) =>
      strings.join("").includes("FOR UPDATE")
        ? [{ wallet_balance_paise: options.balance }]
        : [
            {
              id: "referral-1",
              status: options.status ?? "QUALIFIED",
              referrer_id: "referrer-1",
              qualifying_enrollment_id: "enrollment-1",
              referrer_user_id: "user-referrer",
              referrer_name: "Aarav Kulkarni",
              referee_name: "Riya Patil",
            },
          ],
    ),
    referral: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      count: vi.fn(async () => options.remaining),
    },
    walletTransaction: {
      findFirst: vi.fn(async () =>
        options.reward === undefined ? { id: "reward-1", amountPaise: 100_000 } : options.reward,
      ),
      findMany: vi.fn(async () =>
        (options.held ?? []).map(({ tier, amountPaise }) => ({
          id: `bonus-${tier}`,
          bonusTier: tier,
          amountPaise,
          referralId: `referral-at-${tier}`,
        })),
      ),
      create: vi.fn(async ({ data }: { data: (typeof created)[number] }) => {
        created.push(data)
        return { id: `tx-${created.length}` }
      }),
    },
  }
  return { tx: tx as never, created }
}

const voidInput = { referralId: "referral-1", adminId: "admin-1", reason: "Refund" }

describe("voidReferral", () => {
  beforeEach(() => {
    vi.mocked(raiseAutomaticFlags).mockResolvedValue(undefined as never)
  })

  test("does nothing for a referral already void", async () => {
    const { tx, created } = voidTx({ status: "VOID", balance: 500_000, remaining: 0 })
    await expect(voidReferral(tx, voidInput)).resolves.toEqual({ outcome: "NONE" })
    expect(created).toEqual([])
    expect(recordAdminAction).not.toHaveBeenCalled()
  })

  test("takes the reward back when the wallet covers it", async () => {
    const { tx, created } = voidTx({ balance: 250_000, remaining: 1 })
    await expect(voidReferral(tx, voidInput)).resolves.toEqual({
      outcome: "VOIDED",
      reversedPaise: 100_000,
      notRecoveredPaise: 0,
      bonusesReversed: [],
    })
    expect(created).toEqual([
      expect.objectContaining({
        type: "REWARD_REVERSAL",
        amountPaise: -100_000,
        reversesId: "reward-1",
      }),
    ])
    expect(raiseAutomaticFlags).not.toHaveBeenCalled()
    expect(recordAdminAction).toHaveBeenCalledWith(
      tx,
      "admin-1",
      expect.objectContaining({ action: "REFERRAL_VOIDED" }),
    )
  })

  test("money already withdrawn goes to the fraud queue instead", async () => {
    const { tx, created } = voidTx({ balance: 40_000, remaining: 0 })
    await expect(voidReferral(tx, voidInput)).resolves.toMatchObject({
      reversedPaise: 0,
      notRecoveredPaise: 100_000,
    })
    expect(created).toEqual([])
    expect(raiseAutomaticFlags).toHaveBeenCalledWith(tx, [
      expect.objectContaining({
        signal: "REWARD_NOT_RECOVERED",
        evidence: expect.objectContaining({
          notRecoveredPaise: 100_000,
          walletBalancePaise: 40_000,
        }),
        enrollmentId: "enrollment-1",
      }),
    ])
  })

  test("takes back tier bonuses the referrer no longer reaches, highest first", async () => {
    // Was at 5 (Bronze and Silver held); after the void, 2 remain.
    const { tx, created } = voidTx({
      balance: 1_000_000,
      remaining: 2,
      held: [
        { tier: 3, amountPaise: 30_000 },
        { tier: 5, amountPaise: 50_000 },
      ],
    })
    await expect(voidReferral(tx, voidInput)).resolves.toEqual({
      outcome: "VOIDED",
      reversedPaise: 180_000,
      notRecoveredPaise: 0,
      bonusesReversed: [5, 3],
    })
    expect(created.map((entry) => [entry.type, entry.amountPaise])).toEqual([
      ["REWARD_REVERSAL", -100_000],
      ["TIER_BONUS_REVERSAL", -50_000],
      ["TIER_BONUS_REVERSAL", -30_000],
    ])
  })

  test("keeps a tier bonus the referrer still reaches", async () => {
    const { tx, created } = voidTx({
      balance: 1_000_000,
      remaining: 4,
      held: [
        { tier: 3, amountPaise: 30_000 },
        { tier: 5, amountPaise: 50_000 },
      ],
    })
    await expect(voidReferral(tx, voidInput)).resolves.toMatchObject({ bonusesReversed: [5] })
    expect(created.map((entry) => entry.type)).toEqual(["REWARD_REVERSAL", "TIER_BONUS_REVERSAL"])
  })

  test("reverses what the wallet allows and flags the rest", async () => {
    // ₹1,300 left: the reward (₹1,000) fits, the Silver bonus (₹500) doesn't, Bronze (₹300) does.
    const { tx } = voidTx({
      balance: 130_000,
      remaining: 2,
      held: [
        { tier: 3, amountPaise: 30_000 },
        { tier: 5, amountPaise: 50_000 },
      ],
    })
    await expect(voidReferral(tx, voidInput)).resolves.toEqual({
      outcome: "VOIDED",
      reversedPaise: 130_000,
      notRecoveredPaise: 50_000,
      bonusesReversed: [3],
    })
    expect(raiseAutomaticFlags).toHaveBeenCalledTimes(1)
  })

  test("a referral that never paid (pending or capped) has no reward to reverse", async () => {
    const { tx, created } = voidTx({ status: "PENDING", balance: 0, reward: null, remaining: 0 })
    await expect(voidReferral(tx, voidInput)).resolves.toEqual({
      outcome: "VOIDED",
      reversedPaise: 0,
      notRecoveredPaise: 0,
      bonusesReversed: [],
    })
    expect(created).toEqual([])
  })
})
