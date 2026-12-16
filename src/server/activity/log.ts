// No "server-only" import: the seed records activity outside Next.js. This file only
// writes through the client it is given.
import type { Prisma } from "@/generated/prisma/client"
import type { ActivityAction, ActivityTarget } from "@/generated/prisma/enums"

/**
 * The activity log (activity_log): what students, class staff, the system, and admins
 * beyond their changes did. Admin changes stay in admin_actions and coupon status
 * changes in status_history. Rows are append-only and hash-chained by the database
 * (cr_activity_log_insert), which also checks that the actor exists with the role it
 * claims. Write in the same transaction as the change when there is one, so the change
 * and its record commit together.
 */

type Client = Pick<Prisma.TransactionClient, "activityEvent">

export type ActivityActorRef =
  | { role: "STUDENT" | "CLASS" | "ADMIN"; userId: string }
  | { role: "SYSTEM" }
  | { role: "ANONYMOUS" }

export const SYSTEM_ACTIVITY_ACTOR = { role: "SYSTEM" } as const satisfies ActivityActorRef
export const ANONYMOUS_ACTOR = { role: "ANONYMOUS" } as const satisfies ActivityActorRef

type DetailValue = string | number | boolean | null | DetailValue[] | { [key: string]: DetailValue }
export type ActivityDetails = Record<string, DetailValue | Date | undefined>

export type ActivityEntry = {
  action: ActivityAction
  actor: ActivityActorRef
  /** The account this is about. Defaults to the actor's own account. */
  userId?: string | null
  target?: { type: ActivityTarget; id: string } | null
  partnerId?: string | null
  details?: ActivityDetails | null
  ip?: string | null
  userAgent?: string | null
  /** Only the seed sets this (the database allows backdating only there). */
  at?: Date
}

const USER_AGENT_MAX = 500

function toJson(details: ActivityDetails | null | undefined): Prisma.InputJsonObject | undefined {
  if (!details) return undefined
  const out: Record<string, DetailValue> = {}
  for (const [key, value] of Object.entries(details)) {
    if (value === undefined) continue
    out[key] = value instanceof Date ? value.toISOString() : value
  }
  return Object.keys(out).length > 0 ? (out as Prisma.InputJsonObject) : undefined
}

function toRow(entry: ActivityEntry): Prisma.ActivityEventCreateManyInput {
  const actorId = "userId" in entry.actor ? entry.actor.userId : null
  return {
    actorRole: entry.actor.role,
    actorId,
    userId: entry.userId === undefined ? actorId : entry.userId,
    action: entry.action,
    targetType: entry.target?.type ?? null,
    targetId: entry.target?.id ?? null,
    partnerId: entry.partnerId ?? null,
    details: toJson(entry.details),
    ipAddress: entry.ip?.slice(0, 64) || null,
    userAgent: entry.userAgent?.slice(0, USER_AGENT_MAX) || null,
    ...(entry.at ? { createdAt: entry.at } : {}),
  }
}

/** Appends one or more events, in order. */
export async function recordActivity(
  client: Client,
  entries: ActivityEntry | readonly ActivityEntry[],
): Promise<void> {
  const list = (Array.isArray(entries) ? entries : [entries]) as ActivityEntry[]
  if (list.length === 0) return
  await client.activityEvent.createMany({ data: list.map(toRow) })
}
