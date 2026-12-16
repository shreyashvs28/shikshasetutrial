import { beforeEach, describe, expect, test, vi } from "vitest"

import { COUPON_STATUSES, type AuditActor, type CouponStatus } from "@/lib/coupon-status"

// The state machine's collaborators. The database is faked per test (see fakeTx).
vi.mock("@/server/db", () => ({ db: { $transaction: vi.fn() } }))
vi.mock("@/server/notifications/notify", () => ({ notify: vi.fn() }))
vi.mock("@/server/fraud/signals", () => ({
  raiseAutomaticFlags: vi.fn(),
  overchargedFlag: vi.fn((input: unknown) => ({ signal: "OVERCHARGED", input })),
}))
vi.mock("@/server/referrals/rewards", () => ({
  qualifyReferralOnFeePaid: vi.fn(async () => ({ outcome: "NONE" })),
  referralQualifiedBy: vi.fn(async () => null),
  voidReferral: vi.fn(async () => ({ outcome: "NONE" })),
}))

const { db } = await import("@/server/db")
const { notify } = await import("@/server/notifications/notify")
const { raiseAutomaticFlags } = await import("@/server/fraud/signals")
const rewards = await import("@/server/referrals/rewards")
const {
  applyTransition,
  COUPON_TRANSITIONS,
  getTransitionRule,
  nextStatusesFor,
  NOTE_MAX_LENGTH,
  openEnrollment,
  RECEIPT_MAX_LENGTH,
  transitionEnrollment,
  TransitionError,
} = await import("@/server/coupons/state-machine")

const ROLES: AuditActor[] = ["STUDENT", "CLASS", "ADMIN", "SYSTEM"]

/** The rules as the product describes them, written out independently of the code. */
const EXPECTED: Record<string, { actors: AuditActor[]; note: "never" | "admin" | "always" }> = {
  "NONE>COUPON_ISSUED": { actors: ["STUDENT"], note: "never" },
  "COUPON_ISSUED>APPLIED": { actors: ["CLASS", "ADMIN"], note: "admin" },
  "COUPON_ISSUED>EXPIRED": { actors: ["SYSTEM"], note: "never" },
  "COUPON_ISSUED>CANCELLED": { actors: ["STUDENT", "ADMIN"], note: "admin" },
  "APPLIED>ADMITTED": { actors: ["CLASS", "ADMIN"], note: "admin" },
  "APPLIED>REJECTED": { actors: ["CLASS", "ADMIN"], note: "always" },
  "APPLIED>CANCELLED": { actors: ["STUDENT", "ADMIN"], note: "always" },
  "ADMITTED>FEE_PAID": { actors: ["CLASS", "ADMIN"], note: "admin" },
  "ADMITTED>CANCELLED": { actors: ["STUDENT", "CLASS", "ADMIN"], note: "always" },
  "FEE_PAID>CANCELLED": { actors: ["ADMIN"], note: "always" },
}

describe("transition table", () => {
  test("lists exactly the expected changes", () => {
    expect(Object.keys(COUPON_TRANSITIONS).sort()).toEqual(Object.keys(EXPECTED).sort())
  })

  const froms: (CouponStatus | null)[] = [null, ...COUPON_STATUSES]
  for (const from of froms) {
    for (const to of COUPON_STATUSES) {
      const key = `${from ?? "NONE"}>${to}`
      const expected = EXPECTED[key]
      test(`${key}: ${expected ? expected.actors.join(", ") : "never allowed"}`, () => {
        const rule = getTransitionRule(from, to)
        if (!expected) {
          expect(rule).toBeUndefined()
          return
        }
        expect([...rule!.actors].sort()).toEqual([...expected.actors].sort())
        expect(rule!.noteRequired).toBe(expected.note)
      })
    }
  }

  test("terminal statuses lead nowhere, except an admin correcting a paid admission", () => {
    for (const role of ROLES) {
      expect(nextStatusesFor("REJECTED", role)).toEqual([])
      expect(nextStatusesFor("EXPIRED", role)).toEqual([])
      expect(nextStatusesFor("CANCELLED", role)).toEqual([])
    }
    expect(nextStatusesFor("FEE_PAID", "ADMIN")).toEqual(["CANCELLED"])
    expect(nextStatusesFor("FEE_PAID", "CLASS")).toEqual([])
  })

  test("next steps per role come in journey order", () => {
    expect(nextStatusesFor("COUPON_ISSUED", "CLASS")).toEqual(["APPLIED"])
    expect(nextStatusesFor("APPLIED", "CLASS")).toEqual(["ADMITTED", "REJECTED"])
    expect(nextStatusesFor("ADMITTED", "CLASS")).toEqual(["FEE_PAID", "CANCELLED"])
    expect(nextStatusesFor("COUPON_ISSUED", "STUDENT")).toEqual(["CANCELLED"])
    expect(nextStatusesFor("COUPON_ISSUED", "SYSTEM")).toEqual(["EXPIRED"])
    expect(nextStatusesFor("COUPON_ISSUED", "ADMIN")).toEqual(["APPLIED", "CANCELLED"])
  })

  test("nobody can skip a step or move a coupon backwards", () => {
    const order = ["COUPON_ISSUED", "APPLIED", "ADMITTED", "FEE_PAID"] as const
    for (const [i, from] of order.entries()) {
      for (const [j, to] of order.entries()) {
        if (j !== i + 1) expect(getTransitionRule(from, to), `${from}>${to}`).toBeUndefined()
      }
    }
  })
})

// ---------------------------------------------------------------------------------------
// applyTransition with a fake transaction
// ---------------------------------------------------------------------------------------

type Row = {
  id: string
  status: CouponStatus
  student_id: string
  partner_id: string
  student_user_id: string
  student_name: string
  class_name: string
  course_title: string
  code: string | null
  expires_at: Date | null
  final_fee_paise: number | null
  expired: boolean | null
}

const ENROLLMENT = "0190a000-0000-7000-8000-000000000001"
const at = new Date("2026-12-01T10:00:00Z")

function lead(overrides: Partial<Row> = {}): Row {
  return {
    id: ENROLLMENT,
    status: "ADMITTED",
    student_id: "student-1",
    partner_id: "partner-1",
    student_user_id: "user-student-1",
    student_name: "Riya Patil",
    class_name: "Vidya Academy",
    course_title: "JEE Main",
    code: "CR-7KQ4M-9XT2B",
    expires_at: new Date("2026-12-14T10:00:00Z"),
    final_fee_paise: 3_825_000,
    expired: false,
    ...overrides,
  }
}

function fakeTx(row: Row | undefined, options: { insertError?: unknown } = {}) {
  const tx = {
    $queryRaw: vi.fn(async () => (row ? [row] : [])),
    statusHistory: {
      create: vi.fn(async () => {
        if (options.insertError) throw options.insertError
        return { seq: 4, createdAt: at }
      }),
    },
  }
  return tx as typeof tx & Parameters<typeof applyTransition>[0]
}

const classActor = { role: "CLASS", userId: "staff-1", partnerId: "partner-1" } as const
const adminActor = { role: "ADMIN", userId: "admin-1" } as const
const studentActor = { role: "STUDENT", userId: "user-student-1", studentId: "student-1" } as const
const fee = { amountCollectedPaise: 3_825_000, receiptNumber: "R-1001" }

async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  )
  expect(error).toBeInstanceOf(TransitionError)
  return error as InstanceType<typeof TransitionError>
}

describe("applyTransition checks", () => {
  test("a coupon that doesn't exist is not found", async () => {
    const error = await refusal(
      applyTransition(fakeTx(undefined), {
        enrollmentId: ENROLLMENT,
        from: "ADMITTED",
        to: "FEE_PAID",
        actor: classActor,
        fee,
      }),
    )
    expect(error.reason).toBe("NOT_FOUND")
  })

  test("an enrollment without a coupon is not found", async () => {
    const error = await refusal(
      applyTransition(fakeTx(lead({ code: null })), {
        enrollmentId: ENROLLMENT,
        from: "ADMITTED",
        to: "FEE_PAID",
        actor: classActor,
        fee,
      }),
    )
    expect(error.reason).toBe("NOT_FOUND")
  })

  test("another class's coupon is reported as not found, not forbidden", async () => {
    const error = await refusal(
      applyTransition(fakeTx(lead({ partner_id: "partner-2" })), {
        enrollmentId: ENROLLMENT,
        from: "ADMITTED",
        to: "FEE_PAID",
        actor: classActor,
        fee,
      }),
    )
    expect(error.reason).toBe("NOT_FOUND")
  })

  test("another student's coupon is not found", async () => {
    const error = await refusal(
      applyTransition(fakeTx(lead({ student_id: "student-2" })), {
        enrollmentId: ENROLLMENT,
        from: "ADMITTED",
        to: "CANCELLED",
        actor: studentActor,
        note: "Changed my mind",
      }),
    )
    expect(error.reason).toBe("NOT_FOUND")
  })

  test("a change based on an old status is stale and reports the real one", async () => {
    const error = await refusal(
      applyTransition(fakeTx(lead({ status: "FEE_PAID" })), {
        enrollmentId: ENROLLMENT,
        from: "ADMITTED",
        to: "FEE_PAID",
        actor: classActor,
        fee,
      }),
    )
    expect(error.reason).toBe("STALE")
    expect(error.current).toBe("FEE_PAID")
  })

  test("a change that isn't in the table is not allowed", async () => {
    const error = await refusal(
      applyTransition(fakeTx(lead({ status: "COUPON_ISSUED" })), {
        enrollmentId: ENROLLMENT,
        from: "COUPON_ISSUED",
        to: "FEE_PAID",
        actor: classActor,
        fee,
      }),
    )
    expect(error.reason).toBe("NOT_ALLOWED")
    expect(error.message).toContain("can't be marked fee paid")
  })

  test("a role that isn't allowed is refused", async () => {
    const error = await refusal(
      applyTransition(fakeTx(lead({ status: "FEE_PAID" })), {
        enrollmentId: ENROLLMENT,
        from: "FEE_PAID",
        to: "CANCELLED",
        actor: classActor,
        note: "Refund",
      }),
    )
    expect(error.reason).toBe("NOT_ALLOWED")
  })

  test("declining needs a note from anyone", async () => {
    const error = await refusal(
      applyTransition(fakeTx(lead({ status: "APPLIED" })), {
        enrollmentId: ENROLLMENT,
        from: "APPLIED",
        to: "REJECTED",
        actor: classActor,
        note: "   ",
      }),
    )
    expect(error.reason).toBe("NOTE_REQUIRED")
  })

  test("an admin override needs a note; the class doing the same doesn't", async () => {
    const asAdmin = await refusal(
      applyTransition(fakeTx(lead({ status: "APPLIED" })), {
        enrollmentId: ENROLLMENT,
        from: "APPLIED",
        to: "ADMITTED",
        actor: adminActor,
      }),
    )
    expect(asAdmin.reason).toBe("NOTE_REQUIRED")
    await expect(
      applyTransition(fakeTx(lead({ status: "APPLIED" })), {
        enrollmentId: ENROLLMENT,
        from: "APPLIED",
        to: "ADMITTED",
        actor: classActor,
      }),
    ).resolves.toMatchObject({ to: "ADMITTED", seq: 4 })
  })

  test("a note over the limit is invalid", async () => {
    const error = await refusal(
      applyTransition(fakeTx(lead({ status: "APPLIED" })), {
        enrollmentId: ENROLLMENT,
        from: "APPLIED",
        to: "REJECTED",
        actor: classActor,
        note: "x".repeat(NOTE_MAX_LENGTH + 1),
      }),
    )
    expect(error.reason).toBe("INVALID_NOTE")
  })

  test("an expired coupon can't be applied", async () => {
    const error = await refusal(
      applyTransition(fakeTx(lead({ status: "COUPON_ISSUED", expired: true })), {
        enrollmentId: ENROLLMENT,
        from: "COUPON_ISSUED",
        to: "APPLIED",
        actor: classActor,
      }),
    )
    expect(error.reason).toBe("COUPON_EXPIRED")
  })

  test("a valid coupon can't be marked expired", async () => {
    const error = await refusal(
      applyTransition(fakeTx(lead({ status: "COUPON_ISSUED", expired: false })), {
        enrollmentId: ENROLLMENT,
        from: "COUPON_ISSUED",
        to: "EXPIRED",
        actor: { role: "SYSTEM" },
      }),
    )
    expect(error.reason).toBe("NOT_YET_EXPIRED")
  })

  describe("fee details", () => {
    const paid = (overrides: Partial<Parameters<typeof applyTransition>[1]>) =>
      applyTransition(fakeTx(lead()), {
        enrollmentId: ENROLLMENT,
        from: "ADMITTED",
        to: "FEE_PAID",
        actor: classActor,
        fee,
        ...overrides,
      })

    test("are required to mark the fee paid", async () => {
      expect((await refusal(paid({ fee: undefined }))).reason).toBe("FEE_DETAILS")
    })

    for (const amount of [0, -100, 1.5, Number.NaN, 2_147_483_648]) {
      test(`refuse an amount of ${amount}`, async () => {
        const error = await refusal(paid({ fee: { ...fee, amountCollectedPaise: amount } }))
        expect(error.reason).toBe("FEE_DETAILS")
      })
    }

    test("need a receipt number", async () => {
      expect((await refusal(paid({ fee: { ...fee, receiptNumber: "  " } }))).reason).toBe(
        "FEE_DETAILS",
      )
      expect(
        (
          await refusal(
            paid({ fee: { ...fee, receiptNumber: "R".repeat(RECEIPT_MAX_LENGTH + 1) } }),
          )
        ).reason,
      ).toBe("FEE_DETAILS")
    })

    test("a different amount needs a note explaining it", async () => {
      const error = await refusal(paid({ fee: { ...fee, amountCollectedPaise: 3_800_000 } }))
      expect(error.reason).toBe("FEE_DETAILS")
      expect(error.message).toContain("Add a note explaining the different amount")
      await expect(
        paid({ fee: { ...fee, amountCollectedPaise: 3_800_000 }, note: "Paid in two parts" }),
      ).resolves.toMatchObject({ to: "FEE_PAID" })
    })

    test("are refused on any other change", async () => {
      const error = await refusal(
        applyTransition(fakeTx(lead({ status: "APPLIED" })), {
          enrollmentId: ENROLLMENT,
          from: "APPLIED",
          to: "ADMITTED",
          actor: classActor,
          fee,
        }),
      )
      expect(error.reason).toBe("FEE_DETAILS")
    })

    test("are trimmed before they're stored", async () => {
      const tx = fakeTx(lead())
      await applyTransition(tx, {
        enrollmentId: ENROLLMENT,
        from: "ADMITTED",
        to: "FEE_PAID",
        actor: classActor,
        fee: { ...fee, receiptNumber: "  R-1001 " },
        note: "  ",
      })
      expect(tx.statusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ receiptNumber: "R-1001", note: null }),
        }),
      )
    })
  })
})

describe("applyTransition effects", () => {
  beforeEach(() => {
    vi.mocked(rewards.referralQualifiedBy).mockResolvedValue(null)
  })

  test("writes one history row with who made the change", async () => {
    const tx = fakeTx(lead())
    const applied = await applyTransition(tx, {
      enrollmentId: ENROLLMENT,
      from: "ADMITTED",
      to: "FEE_PAID",
      actor: classActor,
      fee,
    })
    expect(applied).toEqual({
      enrollmentId: ENROLLMENT,
      from: "ADMITTED",
      to: "FEE_PAID",
      seq: 4,
      at,
    })
    expect(tx.statusHistory.create).toHaveBeenCalledWith({
      data: {
        enrollmentId: ENROLLMENT,
        fromStatus: "ADMITTED",
        toStatus: "FEE_PAID",
        actorRole: "CLASS",
        actorId: "staff-1",
        note: null,
        amountCollectedPaise: 3_825_000,
        receiptNumber: "R-1001",
      },
      select: { seq: true, createdAt: true },
    })
  })

  test("tells the student, with the class, the amount and the receipt", async () => {
    await applyTransition(fakeTx(lead()), {
      enrollmentId: ENROLLMENT,
      from: "ADMITTED",
      to: "FEE_PAID",
      actor: classActor,
      fee,
    })
    expect(notify).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        userId: "user-student-1",
        type: "COUPON_STATUS_CHANGED",
        title: "Admission complete at Vidya Academy",
        href: `/student/coupons/${ENROLLMENT}`,
        dedupeKey: `coupon:${ENROLLMENT}:4`,
        data: expect.objectContaining({
          status: "FEE_PAID",
          amountCollectedPaise: 3_825_000,
          receiptNumber: "R-1001",
        }),
      }),
    )
  })

  test("doesn't notify a student about their own change", async () => {
    await applyTransition(fakeTx(lead({ status: "COUPON_ISSUED" })), {
      enrollmentId: ENROLLMENT,
      from: "COUPON_ISSUED",
      to: "CANCELLED",
      actor: studentActor,
    })
    expect(notify).not.toHaveBeenCalled()
  })

  test("fee paid runs the referral engine in the same transaction", async () => {
    const tx = fakeTx(lead())
    await applyTransition(tx, {
      enrollmentId: ENROLLMENT,
      from: "ADMITTED",
      to: "FEE_PAID",
      actor: classActor,
      fee,
    })
    expect(rewards.qualifyReferralOnFeePaid).toHaveBeenCalledWith(tx, {
      enrollmentId: ENROLLMENT,
      studentId: "student-1",
      className: "Vidya Academy",
      at,
    })
    expect(raiseAutomaticFlags).not.toHaveBeenCalled()
  })

  test("collecting more than the coupon fee raises a fraud flag", async () => {
    await applyTransition(fakeTx(lead()), {
      enrollmentId: ENROLLMENT,
      from: "ADMITTED",
      to: "FEE_PAID",
      actor: classActor,
      fee: { ...fee, amountCollectedPaise: 4_000_000 },
      note: "Includes books",
    })
    expect(raiseAutomaticFlags).toHaveBeenCalledTimes(1)
  })

  test("other changes don't touch referrals", async () => {
    await applyTransition(fakeTx(lead({ status: "APPLIED" })), {
      enrollmentId: ENROLLMENT,
      from: "APPLIED",
      to: "ADMITTED",
      actor: classActor,
    })
    expect(rewards.qualifyReferralOnFeePaid).not.toHaveBeenCalled()
    expect(rewards.voidReferral).not.toHaveBeenCalled()
  })

  test("an admin cancelling a paid admission voids the referral it qualified", async () => {
    vi.mocked(rewards.referralQualifiedBy).mockResolvedValue({
      id: "referral-1",
      status: "QUALIFIED",
    })
    await applyTransition(fakeTx(lead({ status: "FEE_PAID" })), {
      enrollmentId: ENROLLMENT,
      from: "FEE_PAID",
      to: "CANCELLED",
      actor: adminActor,
      note: "Refunded",
    })
    expect(rewards.voidReferral).toHaveBeenCalledWith(expect.anything(), {
      referralId: "referral-1",
      adminId: "admin-1",
      reason: "The admission that earned this reward was cancelled: Refunded",
      enrollmentId: ENROLLMENT,
    })
  })

  test("…but leaves an already void referral alone", async () => {
    vi.mocked(rewards.referralQualifiedBy).mockResolvedValue({ id: "referral-1", status: "VOID" })
    await applyTransition(fakeTx(lead({ status: "FEE_PAID" })), {
      enrollmentId: ENROLLMENT,
      from: "FEE_PAID",
      to: "CANCELLED",
      actor: adminActor,
      note: "Refunded",
    })
    expect(rewards.voidReferral).not.toHaveBeenCalled()
  })
})

describe("database refusals", () => {
  const dbError = (code: string) => ({
    meta: { driverAdapterError: { cause: { originalCode: code } } },
  })
  const cases: [string, string, CouponStatus][] = [
    ["CR003", "STALE", "ADMITTED"],
    ["CR002", "NOT_ALLOWED", "ADMITTED"],
    ["CR004", "NOT_ALLOWED", "ADMITTED"],
    ["CR005", "NOTE_REQUIRED", "ADMITTED"],
    ["CR006", "COUPON_EXPIRED", "APPLIED"],
    ["CR010", "FEE_DETAILS", "ADMITTED"],
    ["CR014", "NOT_FOUND", "ADMITTED"],
    ["XX000", "FAILED", "ADMITTED"],
  ]
  for (const [code, reason, to] of cases) {
    test(`${code} becomes ${reason}`, async () => {
      vi.spyOn(console, "error").mockImplementation(() => {})
      const from = to === "APPLIED" ? "COUPON_ISSUED" : "APPLIED"
      const error = await refusal(
        applyTransition(fakeTx(lead({ status: from }), { insertError: dbError(code) }), {
          enrollmentId: ENROLLMENT,
          from,
          to,
          actor: classActor,
        }),
      )
      expect(error.reason).toBe(reason)
    })
  }
})

describe("transitionEnrollment", () => {
  test("returns refusals instead of throwing them", async () => {
    vi.mocked(db.$transaction).mockImplementation((async (run: (tx: unknown) => unknown) =>
      run(fakeTx(lead({ status: "APPLIED" })))) as never)
    await expect(
      transitionEnrollment({
        enrollmentId: ENROLLMENT,
        from: "ADMITTED",
        to: "FEE_PAID",
        actor: classActor,
        fee,
      }),
    ).resolves.toMatchObject({ ok: false, reason: "STALE", current: "APPLIED" })
  })

  test("returns the applied change on success", async () => {
    vi.mocked(db.$transaction).mockImplementation((async (run: (tx: unknown) => unknown) =>
      run(fakeTx(lead()))) as never)
    await expect(
      transitionEnrollment({
        enrollmentId: ENROLLMENT,
        from: "ADMITTED",
        to: "FEE_PAID",
        actor: classActor,
        fee,
      }),
    ).resolves.toMatchObject({ ok: true, to: "FEE_PAID", seq: 4 })
  })

  test("turns an unexpected error into a generic failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.mocked(db.$transaction).mockRejectedValue(new Error("connection reset"))
    await expect(
      transitionEnrollment({
        enrollmentId: ENROLLMENT,
        from: "ADMITTED",
        to: "FEE_PAID",
        actor: classActor,
        fee,
      }),
    ).resolves.toMatchObject({ ok: false, reason: "FAILED" })
  })
})

describe("openEnrollment", () => {
  test("only students can get coupons", async () => {
    const tx = { enrollment: { create: vi.fn() } }
    const error = await refusal(
      openEnrollment(tx as never, {
        actor: classActor as never,
        course: { id: "course-1", partnerId: "partner-1" },
        code: "CR-7KQ4M-9XT2B",
        shown: { baseFeePaise: 4_500_000, discountBps: 1500, finalFeePaise: 3_825_000 },
      }),
    )
    expect(error.reason).toBe("NOT_ALLOWED")
    expect(tx.enrollment.create).not.toHaveBeenCalled()
  })
})
