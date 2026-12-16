import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import type { AdminActionType, AdminTarget } from "@/generated/prisma/enums"

/**
 * The admin audit log (admin_actions). Every admin change writes one row in the same
 * transaction as the change itself, so a change and its record commit or roll back
 * together. The database keeps the table append-only and hash-chained
 * (cr_admin_actions_insert in prisma/migrations/*_admin_panel), and refuses rows from
 * anyone who isn't an admin, or without a reason where one is required.
 */

type Tx = Prisma.TransactionClient

/** A JSON-safe value for the before/after columns. Dates are stored as ISO strings. */
export type AuditValue =
  string | number | boolean | null | AuditValue[] | { [key: string]: AuditValue }
export type AuditFields = Record<string, AuditValue | Date | undefined>

export type AdminAuditEntry = {
  action: AdminActionType
  target: { type: AdminTarget; id: string }
  /** The class the change concerns, for filtering the log by class. */
  partnerId?: string | null
  reason?: string | null
  before?: AuditFields | null
  after?: AuditFields | null
}

function toJson(fields: AuditFields | null | undefined): Prisma.InputJsonObject | undefined {
  if (!fields) return undefined
  const out: Record<string, AuditValue> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue
    out[key] = value instanceof Date ? value.toISOString() : value
  }
  return Object.keys(out).length > 0 ? (out as Prisma.InputJsonObject) : undefined
}

export async function recordAdminAction(tx: Tx, actorId: string, entry: AdminAuditEntry) {
  await tx.adminAction.create({
    data: {
      actorId,
      action: entry.action,
      targetType: entry.target.type,
      targetId: entry.target.id,
      partnerId: entry.partnerId ?? null,
      reason: entry.reason?.trim() || null,
      before: toJson(entry.before),
      after: toJson(entry.after),
    },
    select: { id: true },
  })
}

const comparable = (value: unknown) => (value instanceof Date ? value.getTime() : value)

/** Only the fields whose value changed, as { before, after }. Empty when nothing did. */
export function changedFields<T extends AuditFields>(
  before: T,
  after: Partial<T>,
): { before: AuditFields; after: AuditFields; changed: string[] } {
  const changed = Object.keys(after).filter(
    (key) => after[key] !== undefined && comparable(after[key]) !== comparable(before[key]),
  )
  return {
    before: Object.fromEntries(changed.map((key) => [key, before[key] ?? null])),
    after: Object.fromEntries(changed.map((key) => [key, after[key] ?? null])),
    changed,
  }
}
