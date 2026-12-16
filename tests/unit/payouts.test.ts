import { beforeEach, describe, expect, test, vi } from "vitest"

/*
 * The payout functions' handling of database refusals that only happen in races (a
 * second tab, a reward releasing between the check and the insert, a trigger refusing a
 * review), and the list's fallbacks. The behaviour with the real database and its
 * triggers is in tests/integration/payouts.test.ts.
 */

const tx = {
  walletTransaction: { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  $queryRaw: vi.fn(),
}
vi.mock("@/env/server", () => ({ env: { ADMIN_EMAILS: ["admin@classrefer.example"] } }))
vi.mock("@/server/db", () => ({
  db: {
    user: { findMany: vi.fn() },
    walletTransaction: { findMany: vi.fn(), count: vi.fn(), groupBy: vi.fn() },
    fraudFlag: { findMany: vi.fn() },
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
  },
}))
vi.mock("@/server/notifications/notify", () => ({ notify: vi.fn() }))
vi.mock("@/server/activity", () => ({ logActivity: vi.fn() }))
vi.mock("@/server/admin/audit", () => ({ recordAdminAction: vi.fn() }))

const { db } = await import("@/server/db")
const { notify } = await import("@/server/notifications/notify")
const { listPayouts, markPayoutPaid, PayoutReviewError, rejectPayout, requestPayout } =
  await import("@/server/wallet/payouts")

const student = { userId: "user-1", studentId: "student-1", name: "Aarav Kulkarni" }
const dbError = (code: string, constraint?: string) => ({
  meta: {
    driverAdapterError: { cause: { originalCode: code, constraint: { index: constraint } } },
  },
})
const requested = {
  id: "payout-1",
  amountPaise: -50_000,
  payoutStatus: "REQUESTED",
  payoutUpiId: null as string | null,
  studentId: "student-1",
  student: { userId: "user-1" },
}

beforeEach(() => {
  vi.mocked(db.user.findMany).mockResolvedValue([{ id: "admin-1" }] as never)
  tx.walletTransaction.findFirst.mockResolvedValue(null)
  tx.$queryRaw.mockResolvedValue([{ balance: 100_000, held: 0 }])
  tx.walletTransaction.create.mockResolvedValue({ id: "payout-1" })
  tx.walletTransaction.updateMany.mockResolvedValue({ count: 1 })
})

describe("requestPayout", () => {
  test("a student profile that has gone has nothing to withdraw", async () => {
    tx.$queryRaw.mockResolvedValue([])
    await expect(
      requestPayout({ student, amountPaise: 10_000, upiId: "a@okaxis" }),
    ).resolves.toEqual({
      ok: false,
      reason: "NOT_ENOUGH",
      availablePaise: 0,
    })
  })

  test("held money is never shown as a negative amount available", async () => {
    tx.$queryRaw.mockResolvedValue([{ balance: 10_000, held: 30_000 }])
    await expect(
      requestPayout({ student, amountPaise: 10_000, upiId: "a@okaxis" }),
    ).resolves.toEqual({
      ok: false,
      reason: "NOT_ENOUGH",
      availablePaise: 0,
    })
  })

  test("notifies every allowlisted admin", async () => {
    vi.mocked(db.user.findMany).mockResolvedValue([{ id: "admin-1" }, { id: "admin-2" }] as never)
    await expect(
      requestPayout({ student, amountPaise: 10_000, upiId: "a@okaxis" }),
    ).resolves.toEqual({
      ok: true,
      payoutId: "payout-1",
    })
    const sent = vi.mocked(notify).mock.calls[0]![1] as unknown as { userId: string }[]
    expect(sent.map((n) => n.userId)).toEqual(["admin-1", "admin-2"])
  })

  test("a second tab that wins the race at the unique index: already open", async () => {
    tx.walletTransaction.create.mockRejectedValue(
      dbError("23505", "wallet_transactions_one_open_payout_per_student"),
    )
    await expect(
      requestPayout({ student, amountPaise: 10_000, upiId: "a@okaxis" }),
    ).resolves.toEqual({
      ok: false,
      reason: "ALREADY_OPEN",
    })
  })

  test("the database refusing the amount (a hold it counts differently): not enough", async () => {
    tx.walletTransaction.create.mockRejectedValue(dbError("CR013"))
    await expect(
      requestPayout({ student, amountPaise: 10_000, upiId: "a@okaxis" }),
    ).resolves.toEqual({
      ok: false,
      reason: "NOT_ENOUGH",
    })
  })

  test("anything else fails without leaking the error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    tx.walletTransaction.create.mockRejectedValue(dbError("23505", "some_other_index"))
    await expect(
      requestPayout({ student, amountPaise: 10_000, upiId: "a@okaxis" }),
    ).resolves.toEqual({
      ok: false,
      reason: "FAILED",
    })
    vi.mocked(db.user.findMany).mockRejectedValue(new Error("connection reset"))
    await expect(
      requestPayout({ student, amountPaise: 10_000, upiId: "a@okaxis" }),
    ).resolves.toEqual({
      ok: false,
      reason: "FAILED",
    })
  })
})

describe("markPayoutPaid", () => {
  test("a payout without a UPI ID on record still notifies with an empty one", async () => {
    tx.walletTransaction.findFirst.mockResolvedValue(requested)
    await markPayoutPaid({ adminId: "admin-1", payoutId: "payout-1", reference: "UTR12345678" })
    expect(notify).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        data: expect.objectContaining({ upiId: "", amountPaise: 50_000 }),
      }),
    )
  })

  test("the trigger refusing a second review: already reviewed", async () => {
    tx.walletTransaction.findFirst.mockResolvedValue(requested)
    tx.walletTransaction.updateMany.mockRejectedValue(dbError("CR013"))
    const error = await markPayoutPaid({
      adminId: "admin-1",
      payoutId: "payout-1",
      reference: "UTR12345678",
    }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(PayoutReviewError)
    expect((error as Error).message).toBe("Another admin has already reviewed this payout.")
  })

  test("a duplicate UTR points at the reference field", async () => {
    tx.walletTransaction.findFirst.mockResolvedValue(requested)
    tx.walletTransaction.updateMany.mockRejectedValue(
      dbError("23505", "wallet_transactions_payout_reference_key"),
    )
    await expect(
      markPayoutPaid({ adminId: "admin-1", payoutId: "payout-1", reference: "UTR12345678" }),
    ).rejects.toMatchObject({ field: "reference" })
  })

  test("an unexpected error is passed on", async () => {
    tx.walletTransaction.findFirst.mockResolvedValue(requested)
    const boom = new Error("connection reset")
    tx.walletTransaction.updateMany.mockRejectedValue(boom)
    await expect(
      markPayoutPaid({ adminId: "admin-1", payoutId: "payout-1", reference: "UTR12345678" }),
    ).rejects.toBe(boom)
  })
})

describe("rejectPayout", () => {
  test("a payout without a UPI ID on record still notifies with an empty one", async () => {
    tx.walletTransaction.findFirst.mockResolvedValue(requested)
    await rejectPayout({ adminId: "admin-1", payoutId: "payout-1", note: "Wrong UPI ID." })
    expect(tx.walletTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: "PAYOUT_REVERSAL", amountPaise: 50_000 }),
      }),
    )
    expect(notify).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ data: expect.objectContaining({ upiId: "" }) }),
    )
  })

  test("the trigger refusing a second review: already reviewed", async () => {
    tx.walletTransaction.findFirst.mockResolvedValue(requested)
    tx.walletTransaction.create.mockRejectedValue(dbError("CR013"))
    await expect(
      rejectPayout({ adminId: "admin-1", payoutId: "payout-1", note: "No." }),
    ).rejects.toThrow("Another admin has already reviewed this payout.")
  })

  test("an unexpected error is passed on", async () => {
    tx.walletTransaction.findFirst.mockResolvedValue(requested)
    const boom = new Error("connection reset")
    tx.walletTransaction.updateMany.mockRejectedValue(boom)
    await expect(
      rejectPayout({ adminId: "admin-1", payoutId: "payout-1", note: "No." }),
    ).rejects.toBe(boom)
  })
})

describe("listPayouts", () => {
  test("an empty queue: zero counts for every tab and no flag lookup", async () => {
    vi.mocked(db.walletTransaction.findMany).mockResolvedValue([])
    vi.mocked(db.walletTransaction.count).mockResolvedValue(0)
    vi.mocked(db.walletTransaction.groupBy).mockResolvedValue([] as never)
    await expect(listPayouts("requested", 1)).resolves.toEqual({
      items: [],
      total: 0,
      pages: 1,
      counts: {
        requested: { count: 0, paise: 0 },
        paid: { count: 0, paise: 0 },
        rejected: { count: 0, paise: 0 },
      },
    })
    expect(db.fraudFlag.findMany).not.toHaveBeenCalled()
  })

  test("totals are positive and a missing sum counts as zero; the queue is oldest first", async () => {
    vi.mocked(db.walletTransaction.findMany).mockResolvedValue([])
    vi.mocked(db.walletTransaction.count).mockResolvedValue(0)
    vi.mocked(db.walletTransaction.groupBy).mockResolvedValue([
      { payoutStatus: "PAID", _count: { _all: 2 }, _sum: { amountPaise: -30_000 } },
      { payoutStatus: "REJECTED", _count: { _all: 1 }, _sum: { amountPaise: null } },
      { payoutStatus: null, _count: { _all: 9 }, _sum: { amountPaise: 1 } },
    ] as never)
    const { counts } = await listPayouts("requested", 1)
    expect(counts.paid).toEqual({ count: 2, paise: 30_000 })
    expect(counts.rejected).toEqual({ count: 1, paise: 0 })
    expect(vi.mocked(db.walletTransaction.findMany).mock.calls[0]![0]).toMatchObject({
      orderBy: { createdAt: "asc" },
      skip: 0,
    })
  })

  test("a student's other open flags show on their payout, each once", async () => {
    vi.mocked(db.walletTransaction.findMany).mockResolvedValue([
      {
        id: "payout-1",
        amountPaise: -10_000,
        student: { id: "student-1" },
        fraudFlags: [{ id: "flag-1", signal: "MANUAL", summary: "On the payout" }],
      },
      { id: "payout-2", amountPaise: -20_000, student: { id: "student-2" }, fraudFlags: [] },
    ] as never)
    vi.mocked(db.walletTransaction.count).mockResolvedValue(30)
    vi.mocked(db.walletTransaction.groupBy).mockResolvedValue([] as never)
    vi.mocked(db.fraudFlag.findMany).mockResolvedValue([
      { id: "flag-1", signal: "MANUAL", summary: "On the payout", studentId: "student-1" },
      { id: "flag-2", signal: "SHARED_UPI", summary: "Shared UPI", studentId: "student-1" },
    ] as never)
    const { items, pages } = await listPayouts("paid", 2)
    expect(pages).toBe(2)
    expect(items.map((item) => [item.id, item.amountPaise, item.flags.map((f) => f.id)])).toEqual([
      ["payout-1", 10_000, ["flag-1", "flag-2"]],
      ["payout-2", 20_000, []],
    ])
    expect(vi.mocked(db.walletTransaction.findMany).mock.calls[0]![0]).toMatchObject({
      orderBy: { processedAt: "desc" },
      skip: 25,
    })
  })
})
