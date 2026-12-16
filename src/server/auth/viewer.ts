import "server-only"

import { headers } from "next/headers"

import { db } from "@/server/db"

import { auth } from "."

/** Who is looking at a public class page, as far as the "Get my coupon" button cares. */
export type CatalogViewer =
  | { kind: "guest" }
  | {
      kind: "student"
      /** courseId -> enrollmentId of their open coupon */ activeCoupons: Record<string, string>
      /** False until they give a mobile number (asked on their first coupon). */
      hasPhone: boolean
    }
  | { kind: "staff"; role: "CLASS" | "ADMIN" }

/**
 * Uses the 5-minute session cookie cache, so public pages don't hit the database
 * for every signed-in visitor. That's fine for choosing a button: the coupon action
 * re-checks the session and role in the database before it issues anything.
 */
export async function getCatalogViewer(courseIds: string[]): Promise<CatalogViewer> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) return { kind: "guest" }
  const role = session.user.role
  if (role === "CLASS" || role === "ADMIN") return { kind: "staff", role }

  const now = new Date()
  const [open, profile] = await Promise.all([
    db.enrollment.findMany({
      where: {
        student: { userId: session.user.id },
        courseId: { in: courseIds },
        OR: [
          { status: { in: ["APPLIED", "ADMITTED"] } },
          { status: "COUPON_ISSUED", coupon: { expiresAt: { gt: now } } },
        ],
      },
      select: { id: true, courseId: true },
    }),
    db.studentProfile.findUnique({ where: { userId: session.user.id }, select: { phone: true } }),
  ])
  return {
    kind: "student",
    activeCoupons: Object.fromEntries(open.map((row) => [row.courseId, row.id])),
    hasPhone: Boolean(profile?.phone),
  }
}
