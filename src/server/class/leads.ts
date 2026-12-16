import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import { type LeadFilters, type LeadTab, LEADS_PAGE_SIZE } from "@/lib/class-leads"
import { normalizeCouponCode } from "@/lib/codes"
import { type CouponStatus, isLapsed } from "@/lib/coupon-status"
import { formatIndianMobile, phoneSearchDigits } from "@/lib/phone"
import { nextStatusesFor } from "@/server/coupons/state-machine"
import { db } from "@/server/db"

import type { ClassScope } from "./scope"

/**
 * The lead inbox and lead pages for one class. Every query starts from
 * `partnerId: scope.partnerId`; nothing here accepts a class id from a caller.
 */

/** Where-clause for a tab. "Now" decides whether an unused coupon has lapsed. */
function tabWhere(tab: LeadTab, now: Date): Prisma.EnrollmentWhereInput {
  switch (tab) {
    case "needs":
      return {
        OR: [
          { status: { in: ["APPLIED", "ADMITTED"] } },
          { status: "COUPON_ISSUED", coupon: { expiresAt: { gt: now } } },
        ],
      }
    case "paid":
      return { status: "FEE_PAID" }
    case "closed":
      return {
        OR: [
          { status: { in: ["REJECTED", "EXPIRED", "CANCELLED"] } },
          { status: "COUPON_ISSUED", coupon: { expiresAt: { lte: now } } },
        ],
      }
    case "all":
      return {}
  }
}

/** The search box: a coupon code, (part of) a phone number, or a student's name. */
export function searchWhere(q: string | undefined): Prisma.EnrollmentWhereInput | null {
  if (!q) return null
  const code = normalizeCouponCode(q)
  if (code) return { coupon: { code } }
  const digits = phoneSearchDigits(q)
  if (digits) return { student: { phone: { contains: digits } } }
  if (q.length < 2) return null
  return { student: { user: { name: { contains: q, mode: "insensitive" } } } }
}

function leadWhere(
  scope: ClassScope,
  filters: Pick<LeadFilters, "course" | "q">,
): Prisma.EnrollmentWhereInput {
  const search = searchWhere(filters.q)
  return {
    partnerId: scope.partnerId,
    ...(filters.course ? { courseId: filters.course } : {}),
    ...(search ? { AND: [search] } : {}),
  }
}

const LEAD_ROW_SELECT = {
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
  student: { select: { phone: true, user: { select: { name: true } } } },
  course: { select: { id: true, title: true } },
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
} satisfies Prisma.EnrollmentSelect

export type LeadRow = Prisma.EnrollmentGetPayload<{ select: typeof LEAD_ROW_SELECT }>

/** A lead's status as people should see it: an unused coupon past its expiry is expired. */
export function shownStatus(
  lead: { status: CouponStatus; coupon: { expiresAt: Date } | null },
  now: number,
): CouponStatus {
  return isLapsed(lead, now) ? "EXPIRED" : lead.status
}

/** One page of the inbox, plus the count for every tab under the same course/search. */
export async function listLeads(scope: ClassScope, filters: LeadFilters, now: Date) {
  const base = leadWhere(scope, filters)
  const where = { AND: [base, tabWhere(filters.tab, now)] }
  const [items, total, counts] = await Promise.all([
    db.enrollment.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * LEADS_PAGE_SIZE,
      take: LEADS_PAGE_SIZE,
      select: LEAD_ROW_SELECT,
    }),
    db.enrollment.count({ where }),
    Promise.all(
      (["needs", "paid", "closed", "all"] as const).map(async (tab) => [
        tab,
        await db.enrollment.count({ where: { AND: [base, tabWhere(tab, now)] } }),
      ]),
    ),
  ])
  return {
    items,
    total,
    pages: Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE)),
    counts: Object.fromEntries(counts) as Record<LeadTab, number>,
  }
}

/** Every lead matching the filters (for the CSV export). Capped as a safety limit. */
export async function exportLeads(scope: ClassScope, filters: LeadFilters, now: Date) {
  return db.enrollment.findMany({
    where: { AND: [leadWhere(scope, filters), tabWhere(filters.tab, now)] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 20_000,
    select: LEAD_ROW_SELECT,
  })
}

/** The class's courses, for the course filter. */
export async function listClassCourses(scope: ClassScope) {
  return db.course.findMany({
    where: { partnerId: scope.partnerId },
    orderBy: [{ isActive: "desc" }, { title: "asc" }],
    select: { id: true, title: true, isActive: true },
  })
}

/** One lead with its full history and receipts. Null when it isn't this class's. */
export async function getLead(scope: ClassScope, enrollmentId: string) {
  return db.enrollment.findFirst({
    where: { id: enrollmentId, partnerId: scope.partnerId },
    select: {
      ...LEAD_ROW_SELECT,
      course: {
        select: { id: true, title: true, examTrack: true, mode: true, durationMonths: true },
      },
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
    },
  })
}

export type Lead = NonNullable<Awaited<ReturnType<typeof getLead>>>

/** What the front desk sees after typing or scanning a code: safe to send to the browser. */
export type CouponCheck = {
  enrollmentId: string
  code: string
  status: CouponStatus
  studentName: string
  /** "+91 98220 12345", or null for students who signed up before phones were asked. */
  phone: string | null
  courseTitle: string
  baseFeePaise: number
  discountBps: number
  discountPaise: number
  finalFeePaise: number
  issuedAt: string
  expiresAt: string
  /** Changes this class can make now (an expired coupon allows none). */
  next: CouponStatus[]
}

/** Looks up a code among this class's coupons only. Another class's code is not found. */
export async function checkCoupon(
  scope: ClassScope,
  input: string,
  now: Date,
): Promise<{ code: string | null; lead: CouponCheck | null }> {
  const code = normalizeCouponCode(input)
  if (!code) return { code: null, lead: null }
  const coupon = await db.coupon.findFirst({
    where: { code, enrollment: { partnerId: scope.partnerId } },
    select: {
      code: true,
      issuedAt: true,
      expiresAt: true,
      baseFeePaise: true,
      discountBps: true,
      discountPaise: true,
      finalFeePaise: true,
      enrollment: {
        select: {
          id: true,
          status: true,
          student: { select: { phone: true, user: { select: { name: true } } } },
          course: { select: { title: true } },
        },
      },
    },
  })
  if (!coupon) return { code, lead: null }
  const { enrollment } = coupon
  const status = shownStatus({ status: enrollment.status, coupon }, now.getTime())
  return {
    code,
    lead: {
      enrollmentId: enrollment.id,
      code: coupon.code,
      status,
      studentName: enrollment.student.user.name,
      phone: enrollment.student.phone ? formatIndianMobile(enrollment.student.phone) : null,
      courseTitle: enrollment.course.title,
      baseFeePaise: coupon.baseFeePaise,
      discountBps: coupon.discountBps,
      discountPaise: coupon.discountPaise,
      finalFeePaise: coupon.finalFeePaise,
      issuedAt: coupon.issuedAt.toISOString(),
      expiresAt: coupon.expiresAt.toISOString(),
      next: status === "EXPIRED" ? [] : nextStatusesFor(enrollment.status, "CLASS"),
    },
  }
}
