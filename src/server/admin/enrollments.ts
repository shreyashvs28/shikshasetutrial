import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import { type EnrollmentFilters, ENROLLMENTS_PAGE_SIZE } from "@/lib/admin-enrollments"
import { normalizeCouponCode } from "@/lib/codes"
import { phoneSearchDigits } from "@/lib/phone"
import { db } from "@/server/db"

/**
 * The admin view of enrollments across every class. Admins see everything; these
 * queries take no class scope on purpose (requireAdmin() guards every caller).
 */

const IST_OFFSET_MS = 330 * 60 * 1000

/** IST date (YYYY-MM-DD) to the UTC instant it starts at. */
function istDayStart(date: string): Date {
  return new Date(Date.parse(`${date}T00:00:00Z`) - IST_OFFSET_MS)
}

function statusWhere(
  status: EnrollmentFilters["status"],
  now: Date,
): Prisma.EnrollmentWhereInput | null {
  if (!status) return null
  // An unused coupon past its expiry counts as expired, as everywhere else.
  if (status === "EXPIRED") {
    return {
      OR: [{ status: "EXPIRED" }, { status: "COUPON_ISSUED", coupon: { expiresAt: { lte: now } } }],
    }
  }
  if (status === "COUPON_ISSUED") {
    return { status: "COUPON_ISSUED", coupon: { expiresAt: { gt: now } } }
  }
  return { status }
}

function searchWhere(q: string | undefined): Prisma.EnrollmentWhereInput | null {
  if (!q) return null
  const code = normalizeCouponCode(q)
  if (code) return { coupon: { code } }
  const digits = phoneSearchDigits(q)
  if (digits) return { student: { phone: { contains: digits } } }
  if (q.length < 2) return null
  return {
    student: {
      user: {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { email: { contains: q.toLowerCase() } },
        ],
      },
    },
  }
}

export function enrollmentWhere(
  filters: EnrollmentFilters,
  now: Date,
): Prisma.EnrollmentWhereInput {
  const and: Prisma.EnrollmentWhereInput[] = []
  const status = statusWhere(filters.status, now)
  if (status) and.push(status)
  const search = searchWhere(filters.q)
  if (search) and.push(search)
  if (filters.partner) and.push({ partnerId: filters.partner })
  if (filters.partner && filters.course) and.push({ courseId: filters.course })
  if (filters.from) and.push({ createdAt: { gte: istDayStart(filters.from) } })
  if (filters.to) {
    and.push({ createdAt: { lt: new Date(istDayStart(filters.to).getTime() + 86_400_000) } })
  }
  return and.length > 0 ? { AND: and } : {}
}

const ROW_SELECT = {
  id: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  appliedAt: true,
  admittedAt: true,
  feePaidAt: true,
  closedAt: true,
  amountCollectedPaise: true,
  feeReceiptNumber: true,
  partner: { select: { id: true, name: true, slug: true } },
  course: { select: { id: true, title: true } },
  student: {
    select: { id: true, phone: true, user: { select: { name: true, email: true } } },
  },
  coupon: {
    select: {
      code: true,
      issuedAt: true,
      expiresAt: true,
      baseFeePaise: true,
      discountBps: true,
      discountPaise: true,
      finalFeePaise: true,
      commissionBps: true,
      commissionPaise: true,
    },
  },
  _count: {
    select: { fraudFlags: { where: { status: "OPEN" } }, disputes: { where: { status: "OPEN" } } },
  },
} satisfies Prisma.EnrollmentSelect

export type AdminEnrollmentRow = Prisma.EnrollmentGetPayload<{ select: typeof ROW_SELECT }>

export async function listEnrollments(filters: EnrollmentFilters, now: Date) {
  const where = enrollmentWhere(filters, now)
  const [items, total] = await Promise.all([
    db.enrollment.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * ENROLLMENTS_PAGE_SIZE,
      take: ENROLLMENTS_PAGE_SIZE,
      select: ROW_SELECT,
    }),
    db.enrollment.count({ where }),
  ])
  return { items, total, pages: Math.max(1, Math.ceil(total / ENROLLMENTS_PAGE_SIZE)) }
}

/** Every matching enrollment for the CSV export. Capped as a safety limit. */
export async function exportEnrollments(filters: EnrollmentFilters, now: Date) {
  return db.enrollment.findMany({
    where: enrollmentWhere(filters, now),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50_000,
    select: ROW_SELECT,
  })
}

/** Classes and (for the chosen class) courses, for the filter controls. */
export async function enrollmentFilterOptions(partnerId: string | undefined) {
  const [classes, courses] = await Promise.all([
    db.classPartner.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    partnerId
      ? db.course.findMany({
          where: { partnerId },
          orderBy: [{ isActive: "desc" }, { title: "asc" }],
          select: { id: true, title: true, isActive: true },
        })
      : Promise.resolve([]),
  ])
  return { classes, courses }
}

/** One enrollment with everything an admin needs to review it. */
export async function getAdminEnrollment(enrollmentId: string) {
  const enrollment = await db.enrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      ...ROW_SELECT,
      course: {
        select: { id: true, title: true, examTrack: true, mode: true, baseFeePaise: true },
      },
      partner: { select: { id: true, name: true, slug: true, status: true, phone: true } },
      student: {
        select: {
          id: true,
          phone: true,
          walletBalancePaise: true,
          user: { select: { id: true, name: true, email: true, createdAt: true } },
          referredBy: {
            select: {
              id: true,
              status: true,
              qualifyingEnrollmentId: true,
              referrer: { select: { id: true, user: { select: { name: true } } } },
            },
          },
        },
      },
      history: {
        orderBy: { seq: "asc" },
        select: {
          id: true,
          seq: true,
          fromStatus: true,
          toStatus: true,
          actorRole: true,
          note: true,
          amountCollectedPaise: true,
          receiptNumber: true,
          hash: true,
          createdAt: true,
          actor: { select: { name: true, email: true } },
        },
      },
      disputes: {
        orderBy: { createdAt: "desc" },
        select: { id: true, category: true, status: true, createdAt: true },
      },
      receipts: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          fileName: true,
          contentType: true,
          sizeBytes: true,
          createdAt: true,
          uploadedBy: { select: { name: true } },
        },
      },
      fraudFlags: {
        orderBy: { createdAt: "desc" },
        select: { id: true, signal: true, status: true, summary: true, createdAt: true },
      },
      referral: {
        select: {
          id: true,
          status: true,
          referrer: { select: { user: { select: { name: true } } } },
        },
      },
    },
  })
  if (!enrollment) return null
  const [check] = await db.$queryRaw<{ bad: number | null }[]>`
    SELECT cr_verify_status_history(${enrollmentId}) AS bad`
  return { ...enrollment, firstTamperedSeq: check?.bad ?? null }
}

export type AdminEnrollment = NonNullable<Awaited<ReturnType<typeof getAdminEnrollment>>>
