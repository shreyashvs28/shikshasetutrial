import "server-only"

import { env } from "@/env/server"
import {
  DISPUTE_CATEGORY_META,
  DISPUTE_MESSAGE_LENGTH,
  DISPUTE_REPLY_MAX,
  type DisputeCategory,
} from "@/lib/disputes"
import { logActivity } from "@/server/activity"
import { recordAdminAction } from "@/server/admin/audit"
import { db } from "@/server/db"
import { databaseError } from "@/server/db/errors"
import { reportError } from "@/server/monitoring"
import { fitBytes } from "@/server/notifications/data"
import { notify } from "@/server/notifications/notify"

/**
 * Problem reports ("disputes"). A student reports a problem with one of their own
 * enrollments; every admin is notified; an admin closes it once as RESOLVED or
 * DISMISSED with a reply, which the student is notified about.
 *
 * A report never changes the coupon's status and class staff never see it. The database
 * re-checks every rule here (cr_disputes_guard in prisma/migrations/*_disputes).
 */

export type OpenDisputeResult =
  | { ok: true; disputeId: string }
  | { ok: false; reason: "NOT_FOUND" }
  | { ok: false; reason: "ALREADY_OPEN"; disputeId: string }
  | { ok: false; reason: "INVALID" | "FAILED" }

export type CloseDisputeResult =
  | { ok: true; enrollmentId: string }
  | { ok: false; reason: "NOT_FOUND" | "ALREADY_CLOSED" | "INVALID" | "FAILED" }

/** The row `closeDispute` works from (snake_case: straight from SQL). */
type ClosableDispute = {
  id: string
  enrollment_id: string
  student_user_id: string
  partner_id: string
  class_name: string
  course_title: string
  /** Null when the enrollment has no coupon (the old select's `coupon: null`). */
  code: string | null
}

/** Allowlisted admins (the role alone isn't enough to act as one, see checkAccess). */
async function adminUserIds(): Promise<string[]> {
  const admins = await db.user.findMany({
    where: { role: "ADMIN", email: { in: env.ADMIN_EMAILS } },
    select: { id: true },
  })
  return admins.map((admin) => admin.id)
}

function findOpenDispute(enrollmentId: string) {
  return db.dispute.findFirst({
    where: { enrollmentId, status: "OPEN" },
    select: { id: true },
  })
}

export async function openDispute(input: {
  student: { userId: string; studentId: string; name: string }
  enrollmentId: string
  category: DisputeCategory
  message: string
}): Promise<OpenDisputeResult> {
  const message = input.message.trim()
  if (message.length < DISPUTE_MESSAGE_LENGTH.min || message.length > DISPUTE_MESSAGE_LENGTH.max) {
    return { ok: false, reason: "INVALID" }
  }

  // Only the student's own enrollment; anyone else's is reported as missing.
  const enrollment = await db.enrollment.findFirst({
    where: { id: input.enrollmentId, studentId: input.student.studentId },
    select: {
      id: true,
      partnerId: true,
      course: { select: { title: true } },
      partner: { select: { name: true } },
      coupon: { select: { code: true } },
    },
  })
  if (!enrollment) return { ok: false, reason: "NOT_FOUND" }

  const existing = await findOpenDispute(enrollment.id)
  if (existing) return { ok: false, reason: "ALREADY_OPEN", disputeId: existing.id }

  try {
    const admins = await adminUserIds()
    const disputeId = await db.$transaction(async (tx) => {
      const dispute = await tx.dispute.create({
        data: {
          enrollmentId: enrollment.id,
          studentId: input.student.studentId,
          category: input.category,
          message,
        },
        select: { id: true },
      })
      await notify(
        tx,
        admins.map((userId) => ({
          userId,
          type: "DISPUTE_OPENED" as const,
          title: `${input.student.name} reported a problem`,
          body: `${DISPUTE_CATEGORY_META[input.category].label}. ${enrollment.partner.name}, ${enrollment.course.title}${enrollment.coupon ? ` (${enrollment.coupon.code})` : ""}.`,
          href: `/admin/disputes/${dispute.id}`,
          dedupeKey: `dispute:${dispute.id}:opened`,
        })),
      )
      await logActivity(tx, {
        action: "DISPUTE_OPENED",
        actor: { role: "STUDENT", userId: input.student.userId },
        target: { type: "DISPUTE", id: dispute.id },
        partnerId: enrollment.partnerId,
        details: { category: input.category, enrollmentId: enrollment.id },
      })
      return dispute.id
    })
    return { ok: true, disputeId }
  } catch (error) {
    const { code, constraint } = databaseError(error)
    if (code === "23505" && constraint === "disputes_one_open_per_enrollment") {
      // A second tab or a double click got there first.
      const winner = await findOpenDispute(enrollment.id)
      if (winner) return { ok: false, reason: "ALREADY_OPEN", disputeId: winner.id }
    }
    void reportError(error, {
      source: "disputes",
      action: "open",
      enrollmentId: enrollment.id,
      code,
    })
    return { ok: false, reason: "FAILED" }
  }
}

export async function closeDispute(input: {
  admin: { userId: string }
  disputeId: string
  outcome: "RESOLVED" | "DISMISSED"
  reply: string
}): Promise<CloseDisputeResult> {
  const reply = input.reply.trim()
  if (!reply || reply.length > DISPUTE_REPLY_MAX) return { ok: false, reason: "INVALID" }

  try {
    return await db.$transaction(async (tx) => {
      // Only an open report can be closed; a second admin closing it at the same time
      // updates nothing and is told it's already closed.
      const { count } = await tx.dispute.updateMany({
        where: { id: input.disputeId, status: "OPEN" },
        data: { status: input.outcome, resolution: reply, closedById: input.admin.userId },
      })
      // One join, not a nested select: Prisma would load the sibling relations at the
      // same time, and inside a transaction they share one connection, which node-postgres
      // queues with a deprecation warning (see the note in referrals/rewards.ts).
      const [dispute] = await tx.$queryRaw<ClosableDispute[]>`
        SELECT d.id, d.enrollment_id, sp.user_id AS student_user_id, e.partner_id,
               p.name AS class_name, c.title AS course_title, cp.code
        FROM disputes d
        JOIN student_profiles sp ON sp.id = d.student_id
        JOIN enrollments e ON e.id = d.enrollment_id
        JOIN class_partners p ON p.id = e.partner_id
        JOIN courses c ON c.id = e.course_id
        LEFT JOIN coupons cp ON cp.enrollment_id = e.id
        WHERE d.id = ${input.disputeId}`
      if (!dispute) return { ok: false, reason: "NOT_FOUND" } as const
      if (count === 0) return { ok: false, reason: "ALREADY_CLOSED" } as const

      await recordAdminAction(tx, input.admin.userId, {
        action: "DISPUTE_CLOSED",
        target: { type: "DISPUTE", id: dispute.id },
        partnerId: dispute.partner_id,
        // The full reply is on the dispute; the log keeps up to 1,000 characters of it.
        reason: reply.length > 1000 ? `${reply.slice(0, 999)}…` : reply,
        before: { status: "OPEN" },
        after: { status: input.outcome },
      })

      await notify(tx, {
        userId: dispute.student_user_id,
        type: "DISPUTE_CLOSED",
        title:
          input.outcome === "RESOLVED"
            ? `We’ve resolved your report about ${dispute.class_name}`
            : `We’ve closed your report about ${dispute.class_name}`,
        body: reply.length > 280 ? `${reply.slice(0, 277).trimEnd()}…` : reply,
        href: `/student/coupons/${dispute.enrollment_id}#problem-reports`,
        dedupeKey: `dispute:${dispute.id}:closed`,
        data: {
          outcome: input.outcome,
          className: dispute.class_name,
          courseTitle: dispute.course_title,
          ...(dispute.code !== null ? { code: dispute.code } : {}),
          // The email shows the reply in full (a long one in Devanagari is cut to fit).
          reply: fitBytes(reply, 2_800),
        },
      })
      return { ok: true, enrollmentId: dispute.enrollment_id } as const
    })
  } catch (error) {
    const { code } = databaseError(error)
    if (code === "CR016") return { ok: false, reason: "ALREADY_CLOSED" }
    void reportError(error, {
      source: "disputes",
      action: "close",
      disputeId: input.disputeId,
      code,
    })
    return { ok: false, reason: "FAILED" }
  }
}
