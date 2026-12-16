import "server-only"

import { cache } from "react"

import type { Prisma } from "@/generated/prisma/client"
import { db } from "@/server/db"

export const DISPUTES_PAGE_SIZE = 20

export type DisputeView = "open" | "closed"

/** Open reports count, for the admin nav badge and overview. Memoized per request. */
export const countOpenDisputes = cache(async () => db.dispute.count({ where: { status: "OPEN" } }))

/** The queue: open reports oldest first (waiting longest), closed ones newest first. */
export async function listDisputes(view: DisputeView, page: number) {
  const where: Prisma.DisputeWhereInput =
    view === "open" ? { status: "OPEN" } : { status: { in: ["RESOLVED", "DISMISSED"] } }
  const [items, total, open, closed] = await Promise.all([
    db.dispute.findMany({
      where,
      orderBy:
        view === "open"
          ? [{ createdAt: "asc" }, { id: "asc" }]
          : [{ closedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * DISPUTES_PAGE_SIZE,
      take: DISPUTES_PAGE_SIZE,
      select: {
        id: true,
        category: true,
        message: true,
        status: true,
        createdAt: true,
        closedAt: true,
        student: { select: { user: { select: { name: true } } } },
        enrollment: {
          select: {
            status: true,
            course: { select: { title: true } },
            partner: { select: { name: true } },
            coupon: { select: { code: true } },
          },
        },
      },
    }),
    db.dispute.count({ where }),
    countOpenDisputes(),
    db.dispute.count({ where: { status: { in: ["RESOLVED", "DISMISSED"] } } }),
  ])
  return {
    items,
    total,
    counts: { open, closed },
    pages: Math.max(1, Math.ceil(total / DISPUTES_PAGE_SIZE)),
  }
}

export type DisputeListItem = Awaited<ReturnType<typeof listDisputes>>["items"][number]

/** One report with everything needed to decide it: the student, the class and the audit log. */
export async function getDisputeForAdmin(id: string) {
  return db.dispute.findUnique({
    where: { id },
    select: {
      id: true,
      category: true,
      message: true,
      status: true,
      resolution: true,
      createdAt: true,
      closedAt: true,
      closedBy: { select: { name: true } },
      student: {
        select: {
          phone: true,
          user: { select: { name: true, email: true } },
        },
      },
      enrollment: {
        select: {
          id: true,
          status: true,
          createdAt: true,
          amountCollectedPaise: true,
          feeReceiptNumber: true,
          coupon: {
            select: {
              code: true,
              issuedAt: true,
              expiresAt: true,
              baseFeePaise: true,
              discountBps: true,
              discountPaise: true,
              finalFeePaise: true,
            },
          },
          course: { select: { title: true } },
          partner: { select: { name: true, locality: true, phone: true, email: true } },
          history: {
            orderBy: { seq: "asc" },
            select: {
              seq: true,
              toStatus: true,
              actorRole: true,
              note: true,
              amountCollectedPaise: true,
              receiptNumber: true,
              createdAt: true,
              actor: { select: { name: true } },
            },
          },
          disputes: {
            orderBy: { createdAt: "desc" },
            select: { id: true, status: true, category: true, createdAt: true },
          },
        },
      },
    },
  })
}

export type AdminDispute = NonNullable<Awaited<ReturnType<typeof getDisputeForAdmin>>>
