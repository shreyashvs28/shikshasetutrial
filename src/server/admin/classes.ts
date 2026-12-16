import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import type { ClassPartnerStatus, CourseMode, ExamTrack } from "@/generated/prisma/enums"
import { slugify } from "@/lib/catalog"
import { formatINR, formatPercentFromBps } from "@/lib/format"
import { computeCouponPricing } from "@/lib/pricing"
import { db } from "@/server/db"
import { databaseError } from "@/server/db/errors"

import { changedFields, recordAdminAction } from "./audit"

/**
 * Admin changes to classes and courses. Each function runs in the caller's transaction
 * and records the admin action with it. Expected refusals are thrown as
 * ClassChangeError with a message for the admin.
 *
 * Terms (discount, commission, coupon validity) and course fees apply to coupons issued
 * from now on: the database copies them onto each coupon at issue and coupons can't be
 * edited (cr_coupons_snapshot, coupons_immutable).
 */

type Tx = Prisma.TransactionClient

export class ClassChangeError extends Error {
  override readonly name = "ClassChangeError"
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message)
  }
}

export type ClassDetails = {
  name: string
  slug: string
  tagline: string | null
  description: string | null
  addressLine: string
  locality: string
  city: string
  pincode: string
  phone: string
  email: string
  website: string | null
  establishedYear: number | null
}

export type ClassTerms = { discountBps: number; commissionBps: number; couponValidityDays: number }

const DETAIL_KEYS = [
  "name",
  "slug",
  "tagline",
  "description",
  "addressLine",
  "locality",
  "city",
  "pincode",
  "phone",
  "email",
  "website",
  "establishedYear",
] as const satisfies readonly (keyof ClassDetails)[]

/**
 * A coupon must leave the student something to pay (the database refuses a ₹0 coupon:
 * coupons_final_fee_follows_rule). Without this check a small fee with a large discount
 * is saved, shows as ₹0 in the catalog, and every coupon for it then fails.
 */
function assertPayableFee(
  course: { title: string; baseFeePaise: number },
  discountBps: number,
  field: "baseFeePaise" | "discountBps",
) {
  const { finalFeePaise } = computeCouponPricing({
    baseFeePaise: course.baseFeePaise,
    discountBps,
    commissionBps: 0,
  })
  if (finalFeePaise > 0) return
  throw new ClassChangeError(
    `With a ${formatPercentFromBps(discountBps)} discount, “${course.title}” (${formatINR(course.baseFeePaise)}) would cost the student nothing, and coupons can't be issued for it. ${field === "baseFeePaise" ? "Raise the fee" : "Lower the discount or raise that course's fee"}.`,
    field,
  )
}

function slugTaken(error: unknown): boolean {
  const { code, constraint } = databaseError(error)
  return code === "23505" && (constraint?.includes("slug") ?? false)
}

export async function createClass(
  tx: Tx,
  adminId: string,
  input: ClassDetails & ClassTerms,
): Promise<{ id: string; slug: string }> {
  let created
  try {
    created = await tx.classPartner.create({
      data: { ...input, status: "PENDING" },
      select: { id: true, slug: true },
    })
  } catch (error) {
    if (slugTaken(error)) {
      throw new ClassChangeError("Another class already uses this web address.", "slug")
    }
    throw error
  }
  await recordAdminAction(tx, adminId, {
    action: "CLASS_CREATED",
    target: { type: "CLASS", id: created.id },
    partnerId: created.id,
    after: { ...input, status: "PENDING" },
  })
  return created
}

export async function updateClassDetails(
  tx: Tx,
  adminId: string,
  partnerId: string,
  input: ClassDetails,
): Promise<{ slugs: string[]; changed: string[] }> {
  const before = await tx.classPartner.findUnique({
    where: { id: partnerId },
    select: {
      status: true,
      name: true,
      slug: true,
      tagline: true,
      description: true,
      addressLine: true,
      locality: true,
      city: true,
      pincode: true,
      phone: true,
      email: true,
      website: true,
      establishedYear: true,
    },
  })
  if (!before) throw new ClassChangeError("That class no longer exists.")
  if (input.slug !== before.slug && before.status !== "PENDING") {
    throw new ClassChangeError(
      "The web address can change only while the class is pending review. Links to it are already shared.",
      "slug",
    )
  }
  const diff = changedFields(
    Object.fromEntries(DETAIL_KEYS.map((key) => [key, before[key]])),
    Object.fromEntries(DETAIL_KEYS.map((key) => [key, input[key]])),
  )
  if (diff.changed.length === 0) return { slugs: [before.slug], changed: [] }
  try {
    await tx.classPartner.update({ where: { id: partnerId }, data: input })
  } catch (error) {
    if (slugTaken(error)) {
      throw new ClassChangeError("Another class already uses this web address.", "slug")
    }
    throw error
  }
  await recordAdminAction(tx, adminId, {
    action: "CLASS_DETAILS_CHANGED",
    target: { type: "CLASS", id: partnerId },
    partnerId,
    before: diff.before,
    after: diff.after,
  })
  return { slugs: [...new Set([before.slug, input.slug])], changed: diff.changed }
}

/**
 * New terms for coupons issued from now on. `expected` is what the admin saw: if someone
 * else changed the terms in the meantime the change is refused, so nobody overwrites a
 * change they never saw.
 */
export async function changeClassTerms(
  tx: Tx,
  adminId: string,
  input: { partnerId: string; expected: ClassTerms; next: ClassTerms; reason: string },
): Promise<{ slug: string; openCoupons: number }> {
  const rows = await tx.$queryRaw<(ClassTerms & { slug: string })[]>`
    SELECT slug, discount_bps AS "discountBps", commission_bps AS "commissionBps",
           coupon_validity_days AS "couponValidityDays"
    FROM class_partners WHERE id = ${input.partnerId} FOR UPDATE`
  const current = rows[0]
  if (!current) throw new ClassChangeError("That class no longer exists.")
  const keys = ["discountBps", "commissionBps", "couponValidityDays"] as const
  if (keys.some((key) => current[key] !== input.expected[key])) {
    throw new ClassChangeError(
      "Someone changed these terms while you were editing. Reload the page to see the current terms.",
    )
  }
  const diff = changedFields({ ...input.expected }, { ...input.next } as Partial<
    typeof input.expected
  >)
  if (diff.changed.length === 0) {
    throw new ClassChangeError("These are the current terms. Change at least one value.")
  }
  if (input.next.discountBps > current.discountBps) {
    // The cheapest course is the first to reach ₹0. Closed courses count too: they
    // can be reopened without another check.
    const cheapest = await tx.course.findFirst({
      where: { partnerId: input.partnerId },
      orderBy: { baseFeePaise: "asc" },
      select: { title: true, baseFeePaise: true },
    })
    if (cheapest) assertPayableFee(cheapest, input.next.discountBps, "discountBps")
  }
  await tx.classPartner.update({ where: { id: input.partnerId }, data: input.next })
  // Coupons that keep the old terms: unused and unexpired, applied or admitted.
  const openCoupons = await tx.enrollment.count({
    where: {
      partnerId: input.partnerId,
      OR: [
        { status: { in: ["APPLIED", "ADMITTED"] } },
        { status: "COUPON_ISSUED", coupon: { expiresAt: { gt: new Date() } } },
      ],
    },
  })
  await recordAdminAction(tx, adminId, {
    action: "CLASS_TERMS_CHANGED",
    target: { type: "CLASS", id: input.partnerId },
    partnerId: input.partnerId,
    reason: input.reason,
    before: diff.before,
    after: { ...diff.after, openCouponsKeepingOldTerms: openCoupons },
  })
  return { slug: current.slug, openCoupons }
}

export type StatusChange = "APPROVE" | "SUSPEND" | "REACTIVATE"

/**
 * Approve (pending -> active), suspend (-> suspended, with a reason; everyone at the
 * class is signed out) or reactivate (suspended -> active). Nothing is deleted, and open
 * coupons stay as they are.
 */
export async function changeClassStatus(
  tx: Tx,
  adminId: string,
  input: { partnerId: string; change: StatusChange; reason?: string | null },
): Promise<{ slug: string; signedOut: number }> {
  const partner = await tx.classPartner.findUnique({
    where: { id: input.partnerId },
    select: { slug: true, status: true, verifiedAt: true, name: true },
  })
  if (!partner) throw new ClassChangeError("That class no longer exists.")

  const from = partner.status
  const allowed: Record<StatusChange, ClassPartnerStatus[]> = {
    APPROVE: ["PENDING"],
    SUSPEND: ["PENDING", "ACTIVE"],
    REACTIVATE: ["SUSPENDED"],
  }
  if (!allowed[input.change].includes(from)) {
    throw new ClassChangeError(
      `${partner.name} is ${from.toLowerCase()} now, so that change isn't available. Reload the page.`,
    )
  }
  if (input.change === "SUSPEND" && !input.reason?.trim()) {
    throw new ClassChangeError("Say why the class is suspended.", "reason")
  }
  const to: ClassPartnerStatus = input.change === "SUSPEND" ? "SUSPENDED" : "ACTIVE"
  // Conditional update: a second admin doing the same thing at once changes nothing.
  const { count } = await tx.classPartner.updateMany({
    where: { id: input.partnerId, status: from },
    data: {
      status: to,
      ...(to === "ACTIVE" && !partner.verifiedAt ? { verifiedAt: new Date() } : {}),
    },
  })
  if (count === 0)
    throw new ClassChangeError("The class changed while you were looking. Reload the page.")

  let signedOut = 0
  if (to === "SUSPENDED") {
    // The session check refuses suspended classes on every request; this also ends the
    // sessions right away.
    signedOut = (await tx.session.deleteMany({ where: { user: { partnerId: input.partnerId } } }))
      .count
  }
  await recordAdminAction(tx, adminId, {
    action:
      input.change === "APPROVE"
        ? "CLASS_APPROVED"
        : input.change === "SUSPEND"
          ? "CLASS_SUSPENDED"
          : "CLASS_REACTIVATED",
    target: { type: "CLASS", id: input.partnerId },
    partnerId: input.partnerId,
    reason: input.reason,
    before: { status: from },
    after: { status: to, ...(to === "SUSPENDED" ? { sessionsEnded: signedOut } : {}) },
  })
  return { slug: partner.slug, signedOut }
}

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

export type CourseInput = {
  title: string
  description: string | null
  examTrack: ExamTrack
  mode: CourseMode
  durationMonths: number
  baseFeePaise: number
  batchStartsOn: Date | null
}

const dateOnly = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null)

/** A web address for a new course, unique within the class. */
async function freeCourseSlug(tx: Tx, partnerId: string, title: string) {
  const base = slugify(title).slice(0, 60).replace(/-+$/, "") || "course"
  const taken = new Set(
    (
      await tx.course.findMany({
        where: { partnerId, slug: { startsWith: base } },
        select: { slug: true },
      })
    ).map((course) => course.slug),
  )
  if (!taken.has(base)) return base
  for (let n = 2; n < 1000; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`
  throw new ClassChangeError("Choose a different title.", "title")
}

export async function createCourse(
  tx: Tx,
  adminId: string,
  input: CourseInput & { partnerId: string; isActive: boolean; note?: string | null },
) {
  const partner = await tx.classPartner.findUnique({
    where: { id: input.partnerId },
    select: { slug: true, discountBps: true },
  })
  if (!partner) throw new ClassChangeError("That class no longer exists.")
  assertPayableFee(input, partner.discountBps, "baseFeePaise")
  const { note, ...data } = input
  const course = await tx.course.create({
    data: { ...data, slug: await freeCourseSlug(tx, input.partnerId, input.title) },
    select: { id: true, slug: true },
  })
  await recordAdminAction(tx, adminId, {
    action: "COURSE_CREATED",
    target: { type: "COURSE", id: course.id },
    partnerId: input.partnerId,
    reason: note,
    after: {
      ...data,
      slug: course.slug,
      batchStartsOn: dateOnly(input.batchStartsOn),
    },
  })
  return { ...course, classSlug: partner.slug }
}

export async function updateCourse(
  tx: Tx,
  adminId: string,
  input: CourseInput & { courseId: string; partnerId: string; note?: string | null },
) {
  const current = await tx.course.findFirst({
    where: { id: input.courseId, partnerId: input.partnerId },
    select: {
      title: true,
      description: true,
      examTrack: true,
      mode: true,
      durationMonths: true,
      baseFeePaise: true,
      batchStartsOn: true,
      partner: { select: { slug: true, discountBps: true } },
    },
  })
  if (!current) throw new ClassChangeError("That course no longer exists.")
  assertPayableFee(input, current.partner.discountBps, "baseFeePaise")
  const { partner, ...before } = current
  const { note, courseId, partnerId, ...next } = input
  const diff = changedFields(
    { ...before, batchStartsOn: dateOnly(before.batchStartsOn) },
    { ...next, batchStartsOn: dateOnly(next.batchStartsOn) },
  )
  if (diff.changed.length === 0) return { classSlug: partner.slug, changed: [] }
  await tx.course.update({ where: { id: courseId }, data: next })
  await recordAdminAction(tx, adminId, {
    action: "COURSE_CHANGED",
    target: { type: "COURSE", id: courseId },
    partnerId,
    reason: note,
    before: diff.before,
    after: diff.after,
  })
  return { classSlug: partner.slug, changed: diff.changed }
}

/** Opens a course for new coupons, or closes it. Coupons already issued stay valid. */
export async function setCourseOpen(
  tx: Tx,
  adminId: string,
  input: { courseId: string; partnerId: string; open: boolean; note?: string | null },
) {
  const { count } = await tx.course.updateMany({
    where: { id: input.courseId, partnerId: input.partnerId, isActive: !input.open },
    data: { isActive: input.open },
  })
  const course = await tx.course.findFirst({
    where: { id: input.courseId, partnerId: input.partnerId },
    select: { partner: { select: { slug: true } } },
  })
  if (!course) throw new ClassChangeError("That course no longer exists.")
  if (count > 0) {
    await recordAdminAction(tx, adminId, {
      action: input.open ? "COURSE_OPENED" : "COURSE_CLOSED",
      target: { type: "COURSE", id: input.courseId },
      partnerId: input.partnerId,
      reason: input.note,
      before: { isActive: !input.open },
      after: { isActive: input.open },
    })
  }
  return { classSlug: course.partner.slug, changed: count > 0 }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export const CLASS_STATUS_TABS = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending review" },
  { id: "active", label: "Active" },
  { id: "suspended", label: "Suspended" },
] as const

export type ClassStatusTab = (typeof CLASS_STATUS_TABS)[number]["id"]

export function parseClassTab(value: string | null | undefined): ClassStatusTab {
  return CLASS_STATUS_TABS.some((tab) => tab.id === value) ? (value as ClassStatusTab) : "all"
}

const TAB_STATUS: Record<Exclude<ClassStatusTab, "all">, ClassPartnerStatus> = {
  pending: "PENDING",
  active: "ACTIVE",
  suspended: "SUSPENDED",
}

/** Every class with its terms and counts, for the admin list. */
export async function listClasses(tab: ClassStatusTab, q: string | undefined) {
  const where: Prisma.ClassPartnerWhereInput = {
    ...(tab === "all" ? {} : { status: TAB_STATUS[tab] }),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { locality: { contains: q, mode: "insensitive" } },
            { slug: { contains: q.toLowerCase() } },
          ],
        }
      : {}),
  }
  const [classes, byStatus, feePaid] = await Promise.all([
    db.classPartner.findMany({
      where,
      orderBy: [{ status: "asc" }, { name: "asc" }],
      select: {
        id: true,
        slug: true,
        name: true,
        locality: true,
        city: true,
        status: true,
        discountBps: true,
        commissionBps: true,
        couponValidityDays: true,
        createdAt: true,
        _count: { select: { courses: true, members: true, enrollments: true } },
      },
    }),
    db.classPartner.groupBy({ by: ["status"], _count: { _all: true } }),
    db.enrollment.groupBy({
      by: ["partnerId"],
      where: { status: "FEE_PAID" },
      _count: { _all: true },
    }),
  ])
  const counts = Object.fromEntries(byStatus.map((row) => [row.status, row._count._all]))
  const paid = new Map(feePaid.map((row) => [row.partnerId, row._count._all]))
  return {
    classes: classes.map((row) => ({ ...row, feePaid: paid.get(row.id) ?? 0 })),
    counts: {
      all: byStatus.reduce((sum, row) => sum + row._count._all, 0),
      pending: counts.PENDING ?? 0,
      active: counts.ACTIVE ?? 0,
      suspended: counts.SUSPENDED ?? 0,
    } satisfies Record<ClassStatusTab, number>,
  }
}

/** One class with its courses, people and recent admin history. */
export async function getAdminClass(partnerId: string) {
  const partner = await db.classPartner.findUnique({
    where: { id: partnerId },
    include: {
      courses: {
        orderBy: [{ isActive: "desc" }, { title: "asc" }],
        include: { _count: { select: { enrollments: true } } },
      },
      members: {
        orderBy: [{ partnerRole: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          email: true,
          partnerRole: true,
          createdAt: true,
          accounts: { where: { providerId: "credential" }, select: { id: true } },
        },
      },
    },
  })
  if (!partner) return null
  const now = new Date()
  const [byStatus, commission, openCoupons, openFlags, history] = await Promise.all([
    db.enrollment.groupBy({
      by: ["status"],
      where: { partnerId },
      _count: { _all: true },
    }),
    db.coupon.aggregate({
      where: { enrollment: { partnerId, status: "FEE_PAID" } },
      _sum: { commissionPaise: true },
    }),
    db.enrollment.count({
      where: {
        partnerId,
        OR: [
          { status: { in: ["APPLIED", "ADMITTED"] } },
          { status: "COUPON_ISSUED", coupon: { expiresAt: { gt: now } } },
        ],
      },
    }),
    db.fraudFlag.count({ where: { partnerId, status: "OPEN" } }),
    db.adminAction.findMany({
      where: { partnerId },
      orderBy: { seq: "desc" },
      take: 8,
      select: {
        id: true,
        action: true,
        reason: true,
        before: true,
        after: true,
        createdAt: true,
        actor: { select: { name: true } },
      },
    }),
  ])
  const statusCounts = Object.fromEntries(byStatus.map((row) => [row.status, row._count._all]))
  return {
    partner: {
      ...partner,
      members: partner.members.map(({ accounts, ...member }) => ({
        ...member,
        invitePending: accounts.length === 0,
      })),
    },
    stats: {
      coupons: byStatus.reduce((sum, row) => sum + row._count._all, 0),
      feePaid: statusCounts.FEE_PAID ?? 0,
      commissionPaise: commission._sum.commissionPaise ?? 0,
      openCoupons,
      openFlags,
    },
    history,
  }
}

export type AdminClass = NonNullable<Awaited<ReturnType<typeof getAdminClass>>>
