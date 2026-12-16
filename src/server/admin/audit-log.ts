import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import type { ActivityAction, AdminActionType, AuditActor } from "@/generated/prisma/enums"
import { db } from "@/server/db"

/** Reads for the audit log viewer. Admin only (every caller runs requireAdmin()). */

export const AUDIT_PAGE_SIZE = 50

export async function listAdminActions(input: {
  action?: AdminActionType
  partnerId?: string
  page: number
}) {
  const where: Prisma.AdminActionWhereInput = {
    ...(input.action ? { action: input.action } : {}),
    ...(input.partnerId ? { partnerId: input.partnerId } : {}),
  }
  const [items, total] = await Promise.all([
    db.adminAction.findMany({
      where,
      orderBy: { seq: "desc" },
      skip: (input.page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
      select: {
        id: true,
        seq: true,
        action: true,
        targetType: true,
        targetId: true,
        reason: true,
        before: true,
        after: true,
        hash: true,
        createdAt: true,
        actor: { select: { name: true, email: true } },
        partner: { select: { id: true, name: true } },
      },
    }),
    db.adminAction.count({ where }),
  ])
  return { items, total, pages: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)) }
}

export type AdminActionRow = Awaited<ReturnType<typeof listAdminActions>>["items"][number]

export async function listStatusChanges(input: {
  actorRole?: AuditActor
  partnerId?: string
  page: number
}) {
  const where: Prisma.StatusHistoryWhereInput = {
    ...(input.actorRole ? { actorRole: input.actorRole } : {}),
    ...(input.partnerId ? { enrollment: { partnerId: input.partnerId } } : {}),
  }
  const [items, total] = await Promise.all([
    db.statusHistory.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (input.page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
      select: {
        id: true,
        seq: true,
        fromStatus: true,
        toStatus: true,
        actorRole: true,
        note: true,
        amountCollectedPaise: true,
        createdAt: true,
        hash: true,
        actor: { select: { name: true } },
        enrollment: {
          select: {
            id: true,
            partner: { select: { name: true } },
            course: { select: { title: true } },
            student: { select: { user: { select: { name: true } } } },
            coupon: { select: { code: true } },
          },
        },
      },
    }),
    db.statusHistory.count({ where }),
  ])
  return { items, total, pages: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)) }
}

export async function listActivity(input: {
  action?: ActivityAction
  partnerId?: string
  userId?: string
  page: number
}) {
  const where: Prisma.ActivityEventWhereInput = {
    ...(input.action ? { action: input.action } : {}),
    ...(input.partnerId ? { partnerId: input.partnerId } : {}),
    ...(input.userId ? { OR: [{ userId: input.userId }, { actorId: input.userId }] } : {}),
  }
  const [items, total] = await Promise.all([
    db.activityEvent.findMany({
      where,
      orderBy: { seq: "desc" },
      skip: (input.page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
      select: {
        id: true,
        seq: true,
        actorRole: true,
        action: true,
        targetType: true,
        targetId: true,
        details: true,
        ipAddress: true,
        userAgent: true,
        hash: true,
        createdAt: true,
        actor: { select: { id: true, name: true, email: true } },
        user: { select: { id: true, name: true, email: true, role: true } },
        partner: { select: { id: true, name: true } },
      },
    }),
    db.activityEvent.count({ where }),
  ])
  return { items, total, pages: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)) }
}

export type ActivityRow = Awaited<ReturnType<typeof listActivity>>["items"][number]

/**
 * Re-computes every hash chain (admin actions, the activity log, and each coupon's
 * status history). Reads every row, so it runs when an admin asks for it,
 * not on every page view.
 */
export async function verifyAuditChains() {
  const [admin, activity, broken, counts] = await Promise.all([
    db.$queryRaw<{ bad: number | null }[]>`SELECT cr_verify_admin_actions() AS bad`,
    db.$queryRaw<{ bad: number | null }[]>`SELECT cr_verify_activity_log() AS bad`,
    db.$queryRaw<{ enrollment_id: string; first_bad_seq: number }[]>`
      SELECT enrollment_id, first_bad_seq FROM cr_find_broken_status_chains() LIMIT 20`,
    db.$queryRaw<
      { admin_rows: number; status_rows: number; chains: number; activity_rows: number }[]
    >`
      SELECT (SELECT count(*) FROM admin_actions)::int AS admin_rows,
             (SELECT count(*) FROM status_history)::int AS status_rows,
             (SELECT count(*) FROM enrollments)::int AS chains,
             (SELECT count(*) FROM activity_log)::int AS activity_rows`,
  ])
  return {
    activityFirstBadSeq: activity[0]?.bad ?? null,
    activityRows: counts[0]?.activity_rows ?? 0,
    adminFirstBadSeq: admin[0]?.bad ?? null,
    brokenStatusChains: broken.map((row) => ({
      enrollmentId: row.enrollment_id,
      firstBadSeq: row.first_bad_seq,
    })),
    adminRows: counts[0]?.admin_rows ?? 0,
    statusRows: counts[0]?.status_rows ?? 0,
    chains: counts[0]?.chains ?? 0,
    checkedAt: new Date(),
  }
}
