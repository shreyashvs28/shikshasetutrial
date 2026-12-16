import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import type { DeliveryStatus } from "@/generated/prisma/enums"
import { db } from "@/server/db"

/** The admin's view of the email outbox (notification_deliveries). */

export const DELIVERIES_PAGE_SIZE = 50

export const DELIVERY_TABS = [
  { id: "all", label: "All" },
  { id: "failed", label: "Failed", status: "FAILED" },
  { id: "pending", label: "Waiting", status: "PENDING" },
  { id: "sent", label: "Sent", status: "SENT" },
  { id: "skipped", label: "Not sent", status: "SKIPPED" },
] as const satisfies readonly { id: string; label: string; status?: DeliveryStatus }[]

export type DeliveryTab = (typeof DELIVERY_TABS)[number]["id"]

export function parseDeliveryTab(value: string | undefined): DeliveryTab {
  return DELIVERY_TABS.some((tab) => tab.id === value) ? (value as DeliveryTab) : "all"
}

export async function listDeliveries(tab: DeliveryTab, page: number) {
  const status = DELIVERY_TABS.find((option) => option.id === tab)
  const where: Prisma.NotificationDeliveryWhereInput =
    status && "status" in status ? { status: status.status } : {}
  const [items, total, byStatus] = await Promise.all([
    db.notificationDelivery.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * DELIVERIES_PAGE_SIZE,
      take: DELIVERIES_PAGE_SIZE,
      select: {
        id: true,
        channel: true,
        status: true,
        skipReason: true,
        attempts: true,
        nextAttemptAt: true,
        recipient: true,
        providerMessageId: true,
        lastError: true,
        sentAt: true,
        createdAt: true,
        notification: {
          select: {
            id: true,
            type: true,
            title: true,
            user: { select: { name: true, email: true, role: true } },
          },
        },
      },
    }),
    db.notificationDelivery.count({ where }),
    db.notificationDelivery.groupBy({ by: ["status"], _count: { _all: true } }),
  ])
  const counts = Object.fromEntries(byStatus.map((row) => [row.status, row._count._all]))
  return {
    items,
    total,
    pages: Math.max(1, Math.ceil(total / DELIVERIES_PAGE_SIZE)),
    counts: {
      all: byStatus.reduce((sum, row) => sum + row._count._all, 0),
      failed: counts.FAILED ?? 0,
      pending: counts.PENDING ?? 0,
      sent: counts.SENT ?? 0,
      skipped: counts.SKIPPED ?? 0,
    } satisfies Record<DeliveryTab, number>,
  }
}

export type DeliveryRow = Awaited<ReturnType<typeof listDeliveries>>["items"][number]

export async function countFailedDeliveries() {
  return db.notificationDelivery.count({ where: { status: "FAILED" } })
}
