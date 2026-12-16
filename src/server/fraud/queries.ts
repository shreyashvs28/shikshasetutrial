import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import type { FraudFlagStatus, FraudSignal } from "@/generated/prisma/enums"
import { db } from "@/server/db"

/** Reads for the fraud queue pages. Admin only (every caller runs requireAdmin()). */

export const FRAUD_TABS = [
  { id: "open", label: "Open" },
  { id: "confirmed", label: "Confirmed" },
  { id: "dismissed", label: "Dismissed" },
] as const

export type FraudTab = (typeof FRAUD_TABS)[number]["id"]

const TAB_STATUS: Record<FraudTab, FraudFlagStatus> = {
  open: "OPEN",
  confirmed: "CONFIRMED",
  dismissed: "DISMISSED",
}

export function parseFraudTab(value: string | null | undefined): FraudTab {
  return FRAUD_TABS.some((tab) => tab.id === value) ? (value as FraudTab) : "open"
}

export const FRAUD_PAGE_SIZE = 25

const SUBJECT_SELECT = {
  partner: { select: { id: true, name: true } },
  enrollment: {
    select: {
      id: true,
      status: true,
      course: { select: { title: true } },
      coupon: { select: { code: true } },
    },
  },
  student: { select: { id: true, user: { select: { name: true } } } },
  referral: {
    select: {
      id: true,
      status: true,
      referee: { select: { user: { select: { name: true } } } },
    },
  },
  payout: { select: { id: true, amountPaise: true, payoutStatus: true, payoutUpiId: true } },
} satisfies Prisma.FraudFlagSelect

export async function listFraudFlags(input: {
  tab: FraudTab
  signal?: FraudSignal
  partnerId?: string
  page: number
}) {
  const where: Prisma.FraudFlagWhereInput = {
    status: TAB_STATUS[input.tab],
    ...(input.signal ? { signal: input.signal } : {}),
    ...(input.partnerId ? { partnerId: input.partnerId } : {}),
  }
  const [items, total, byStatus] = await Promise.all([
    db.fraudFlag.findMany({
      where,
      // Open work oldest first; decisions newest first.
      orderBy: input.tab === "open" ? { createdAt: "asc" } : { reviewedAt: "desc" },
      skip: (input.page - 1) * FRAUD_PAGE_SIZE,
      take: FRAUD_PAGE_SIZE,
      select: {
        id: true,
        signal: true,
        status: true,
        summary: true,
        createdAt: true,
        reviewedAt: true,
        reviewedBy: { select: { name: true } },
        ...SUBJECT_SELECT,
      },
    }),
    db.fraudFlag.count({ where }),
    db.fraudFlag.groupBy({
      by: ["status"],
      where: {
        ...(input.signal ? { signal: input.signal } : {}),
        ...(input.partnerId ? { partnerId: input.partnerId } : {}),
      },
      _count: { _all: true },
    }),
  ])
  const counts = Object.fromEntries(byStatus.map((row) => [row.status, row._count._all]))
  return {
    items,
    total,
    pages: Math.max(1, Math.ceil(total / FRAUD_PAGE_SIZE)),
    counts: {
      open: counts.OPEN ?? 0,
      confirmed: counts.CONFIRMED ?? 0,
      dismissed: counts.DISMISSED ?? 0,
    } satisfies Record<FraudTab, number>,
  }
}

export type FraudFlagRow = Awaited<ReturnType<typeof listFraudFlags>>["items"][number]

export async function getFraudFlag(id: string) {
  return db.fraudFlag.findUnique({
    where: { id },
    select: {
      id: true,
      signal: true,
      status: true,
      summary: true,
      evidence: true,
      dedupeKey: true,
      partnerId: true,
      enrollmentId: true,
      studentId: true,
      referralId: true,
      payoutId: true,
      createdAt: true,
      reviewedAt: true,
      reviewNote: true,
      raisedBy: { select: { name: true } },
      reviewedBy: { select: { name: true } },
      ...SUBJECT_SELECT,
      partner: { select: { id: true, name: true, status: true } },
      student: {
        select: {
          id: true,
          walletBalancePaise: true,
          phone: true,
          user: { select: { name: true, email: true } },
        },
      },
    },
  })
}

export type FraudFlagDetail = NonNullable<Awaited<ReturnType<typeof getFraudFlag>>>

/** The admin's decision record for a flag (what was fixed). */
export async function flagDecision(flagId: string) {
  return db.adminAction.findFirst({
    where: {
      targetType: "FRAUD_FLAG",
      targetId: flagId,
      action: { in: ["FRAUD_FLAG_CONFIRMED", "FRAUD_FLAG_DISMISSED"] },
    },
    select: { after: true },
  })
}

/** Classes that have flags, for the filter. */
export async function flaggedClasses() {
  return db.classPartner.findMany({
    where: { fraudFlags: { some: {} } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  })
}
