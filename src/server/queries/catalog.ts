import "server-only"

import { cacheLife, cacheTag } from "next/cache"

import { Prisma } from "@/generated/prisma/client"
import type { CourseMode, ExamTrack } from "@/generated/prisma/enums"
import {
  budgetMaxPaise,
  CATALOG_PAGE_SIZE,
  type CatalogFilters,
  examsForFilters,
  modeForFilters,
  slugify,
} from "@/lib/catalog"
import { computeCouponPricing } from "@/lib/pricing"
import { db } from "@/server/db"

/**
 * Public catalog reads. Only ACTIVE classes and active courses are ever returned,
 * and commission terms never leave the server. Results are cached ("use cache") and
 * tagged so an admin edit can refresh them with updateTag(CATALOG_TAG).
 */
export const CATALOG_TAG = "catalog"
export const classTag = (slug: string) => `class:${slug}`

export type ClassCard = {
  slug: string
  name: string
  tagline: string | null
  locality: string
  city: string
  verified: boolean
  establishedYear: number | null
  discountBps: number
  couponValidityDays: number
  /** Fee-paid admissions made through ClassRefer. */
  admissions: number
  /** The course the card shows (the cheapest match, or the biggest saving when sorting by it). */
  course: {
    slug: string
    title: string
    examTrack: ExamTrack
    mode: CourseMode
    durationMonths: number
    baseFeePaise: number
    discountPaise: number
    finalFeePaise: number
  }
  /** Courses at this class that match the filters, including the one shown. */
  matchingCourses: number
}

export type ClassSearchResult = {
  classes: ClassCard[]
  total: number
  page: number
  pageCount: number
}

type ClassRow = {
  slug: string
  name: string
  tagline: string | null
  locality: string
  city: string
  verified: boolean
  established_year: number | null
  discount_bps: number
  coupon_validity_days: number
  admissions: number
  course_slug: string
  title: string
  exam_track: ExamTrack
  mode: CourseMode
  duration_months: number
  base_fee_paise: number
  discount_paise: number
  final_fee_paise: number
  matching_courses: number
  total: number
}

/** "kothrud jee" -> ["%kothrud%", "%jee%"], with LIKE wildcards in the input escaped. */
function searchPatterns(q: string | undefined): string[] {
  if (!q) return []
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .map((token) => `%${token.replace(/[\\%_]/g, (char) => `\\${char}`)}%`)
}

const ORDER_BY: Record<NonNullable<CatalogFilters["sort"]> | "recommended", Prisma.Sql> = {
  recommended: Prisma.sql`admissions DESC, discount_bps DESC, name ASC`,
  "lowest-fee": Prisma.sql`final_fee_paise ASC, name ASC`,
  "biggest-discount": Prisma.sql`discount_bps DESC, final_fee_paise ASC, name ASC`,
  "biggest-saving": Prisma.sql`discount_paise DESC, name ASC`,
}

/**
 * Classes with at least one course matching every filter, one row per class.
 * Discounts are computed with the database's own rounding function
 * (cr_discount_paise), so the numbers match the coupon the student would get.
 */
export async function searchClasses(
  filters: CatalogFilters,
  options: { pageSize?: number } = {},
): Promise<ClassSearchResult> {
  "use cache"
  cacheLife("hours")
  cacheTag(CATALOG_TAG)

  const pageSize = options.pageSize ?? CATALOG_PAGE_SIZE
  const page = filters.page ?? 1
  const exams = examsForFilters(filters)
  const mode = modeForFilters(filters)
  const budget = budgetMaxPaise(filters)
  const patterns = searchPatterns(filters.q)
  const sort = filters.sort ?? "recommended"
  // Which course represents a class on its card.
  const pickOrder =
    sort === "biggest-saving"
      ? Prisma.sql`discount_paise DESC, final_fee_paise ASC`
      : Prisma.sql`final_fee_paise ASC, title ASC`

  const conditions: Prisma.Sql[] = [Prisma.sql`p.status = 'ACTIVE'`, Prisma.sql`c.is_active`]
  if (exams) conditions.push(Prisma.sql`c.exam_track = ANY(${exams}::exam_track[])`)
  if (mode) conditions.push(Prisma.sql`c.mode = ${mode}::course_mode`)
  // City and area are matched by slug, the same way they appear in the URL.
  if (filters.city) {
    conditions.push(
      Prisma.sql`trim(both '-' from regexp_replace(lower(p.city), '[^a-z0-9]+', '-', 'g')) = ${filters.city}`,
    )
  }
  if (filters.area) {
    conditions.push(
      Prisma.sql`trim(both '-' from regexp_replace(lower(p.locality), '[^a-z0-9]+', '-', 'g')) = ${filters.area}`,
    )
  }
  if (patterns.length > 0) {
    conditions.push(Prisma.sql`concat_ws(' ', p.name, p.tagline, p.locality, p.city, c.title, c.description,
      replace(c.exam_track::text, '_', '-')) ILIKE ALL(${patterns}::text[])`)
  }

  const rows = await db.$queryRaw<ClassRow[]>`
    WITH matching AS (
      SELECT p.id AS partner_id, c.slug AS course_slug, c.title, c.exam_track, c.mode,
             c.duration_months, c.base_fee_paise,
             cr_discount_paise(c.base_fee_paise, p.discount_bps) AS discount_paise,
             c.base_fee_paise - cr_discount_paise(c.base_fee_paise, p.discount_bps) AS final_fee_paise
      FROM courses c
      JOIN class_partners p ON p.id = c.partner_id
      WHERE ${Prisma.join(conditions, " AND ")}
    ),
    affordable AS (
      SELECT * FROM matching
      WHERE ${budget === null ? Prisma.sql`TRUE` : Prisma.sql`final_fee_paise <= ${budget}`}
    ),
    ranked AS (
      SELECT a.*,
             row_number() OVER (PARTITION BY partner_id ORDER BY ${pickOrder}) AS rn,
             count(*) OVER (PARTITION BY partner_id) AS matching_courses
      FROM affordable a
    ),
    classes AS (
      SELECT p.slug, p.name, p.tagline, p.locality, p.city, p.verified_at IS NOT NULL AS verified,
             p.established_year, p.discount_bps, p.coupon_validity_days,
             (SELECT count(*) FROM enrollments e
               WHERE e.partner_id = p.id AND e.status = 'FEE_PAID')::int AS admissions,
             r.course_slug, r.title, r.exam_track, r.mode, r.duration_months, r.base_fee_paise,
             r.discount_paise, r.final_fee_paise, r.matching_courses::int AS matching_courses
      FROM ranked r
      JOIN class_partners p ON p.id = r.partner_id
      WHERE r.rn = 1
    )
    SELECT *, (count(*) OVER ())::int AS total
    FROM classes
    ORDER BY ${ORDER_BY[sort]}
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`

  const total = rows[0]?.total ?? (page > 1 ? await countClasses(filters) : 0)
  return {
    classes: rows.map((row) => ({
      slug: row.slug,
      name: row.name,
      tagline: row.tagline,
      locality: row.locality,
      city: row.city,
      verified: row.verified,
      establishedYear: row.established_year,
      discountBps: row.discount_bps,
      couponValidityDays: row.coupon_validity_days,
      admissions: row.admissions,
      course: {
        slug: row.course_slug,
        title: row.title,
        examTrack: row.exam_track,
        mode: row.mode,
        durationMonths: row.duration_months,
        baseFeePaise: row.base_fee_paise,
        discountPaise: row.discount_paise,
        finalFeePaise: row.final_fee_paise,
      },
      matchingCourses: row.matching_courses,
    })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  }
}

/** Total for a page past the end (so "page 9 of 1" can link back to page 1). */
async function countClasses(filters: CatalogFilters): Promise<number> {
  const { total } = await searchClasses({ ...filters, page: 1 })
  return total
}

export type CatalogLocation = {
  city: string
  slug: string
  areas: { name: string; slug: string }[]
}

/** Cities and areas that have at least one listed class, for the location filter. */
export async function getCatalogLocations(): Promise<CatalogLocation[]> {
  "use cache"
  cacheLife("hours")
  cacheTag(CATALOG_TAG)

  const partners = await db.classPartner.findMany({
    where: { status: "ACTIVE", courses: { some: { isActive: true } } },
    select: { city: true, locality: true },
    orderBy: [{ city: "asc" }, { locality: "asc" }],
  })
  const cities = new Map<string, CatalogLocation>()
  for (const { city, locality } of partners) {
    const slug = slugify(city)
    const entry = cities.get(slug) ?? { city, slug, areas: [] }
    if (!entry.areas.some((area) => area.slug === slugify(locality))) {
      entry.areas.push({ name: locality, slug: slugify(locality) })
    }
    cities.set(slug, entry)
  }
  return [...cities.values()]
}

/** Headline numbers for the landing page. */
export async function getCatalogSummary() {
  "use cache"
  cacheLife("hours")
  cacheTag(CATALOG_TAG)

  const [discounts, courses] = await Promise.all([
    db.classPartner.aggregate({
      where: { status: "ACTIVE", courses: { some: { isActive: true } } },
      _count: { _all: true },
      _min: { discountBps: true, couponValidityDays: true },
      _max: { discountBps: true, couponValidityDays: true },
    }),
    db.course.count({ where: { isActive: true, partner: { status: "ACTIVE" } } }),
  ])
  return {
    classes: discounts._count._all,
    courses,
    minDiscountBps: discounts._min.discountBps ?? 0,
    maxDiscountBps: discounts._max.discountBps ?? 0,
    minValidityDays: discounts._min.couponValidityDays ?? 0,
    maxValidityDays: discounts._max.couponValidityDays ?? 0,
  }
}

/**
 * Money students have saved on admissions completed through ClassRefer. Refreshed
 * every minute; the landing page counter polls /api/stats/savings for it.
 */
export async function getSavingsStats() {
  "use cache"
  cacheLife("minutes")

  const result = await db.coupon.aggregate({
    where: { enrollment: { status: "FEE_PAID" } },
    _sum: { discountPaise: true },
    _count: { _all: true },
  })
  return {
    savedPaise: result._sum.discountPaise ?? 0,
    admissions: result._count._all,
  }
}

export type PublicCourse = {
  id: string
  slug: string
  title: string
  description: string | null
  examTrack: ExamTrack
  mode: CourseMode
  durationMonths: number
  batchStartsOn: Date | null
  /** The batch date is in the past (as of when this cache entry was made, at most an hour ago). */
  batchStarted: boolean
  baseFeePaise: number
  discountPaise: number
  finalFeePaise: number
}

export type PublicClass = NonNullable<Awaited<ReturnType<typeof getPublicClass>>>

/** A class's public page: details, its active courses with coupon pricing, and stats. */
export async function getPublicClass(slug: string) {
  "use cache"
  cacheLife("hours")
  cacheTag(CATALOG_TAG, classTag(slug))

  const partner = await db.classPartner.findFirst({
    where: { slug, status: "ACTIVE" },
    select: {
      id: true,
      slug: true,
      name: true,
      tagline: true,
      description: true,
      addressLine: true,
      locality: true,
      city: true,
      pincode: true,
      phone: true,
      website: true,
      establishedYear: true,
      verifiedAt: true,
      discountBps: true,
      couponValidityDays: true,
      updatedAt: true,
      courses: {
        where: { isActive: true },
        orderBy: [{ examTrack: "asc" }, { baseFeePaise: "desc" }],
        select: {
          id: true,
          slug: true,
          title: true,
          description: true,
          examTrack: true,
          mode: true,
          durationMonths: true,
          batchStartsOn: true,
          baseFeePaise: true,
          updatedAt: true,
        },
      },
    },
  })
  if (!partner || partner.courses.length === 0) return null

  const [admissions, saved] = await Promise.all([
    db.enrollment.count({ where: { partnerId: partner.id, status: "FEE_PAID" } }),
    db.coupon.aggregate({
      where: { enrollment: { partnerId: partner.id, status: "FEE_PAID" } },
      _sum: { discountPaise: true },
    }),
  ])

  const { courses, updatedAt, ...details } = partner
  const today = new Date().toISOString().slice(0, 10)
  return {
    ...details,
    updatedAt: courses.reduce(
      (latest, course) => (course.updatedAt > latest ? course.updatedAt : latest),
      updatedAt,
    ),
    courses: courses.map(({ updatedAt: _updated, ...course }): PublicCourse => {
      // Commission is irrelevant to the student's price; 0 keeps it out of the result.
      const pricing = computeCouponPricing({
        baseFeePaise: course.baseFeePaise,
        discountBps: partner.discountBps,
        commissionBps: 0,
      })
      return {
        ...course,
        batchStarted:
          course.batchStartsOn !== null && course.batchStartsOn.toISOString().slice(0, 10) < today,
        discountPaise: pricing.discountPaise,
        finalFeePaise: pricing.finalFeePaise,
      }
    }),
    admissions,
    savedPaise: saved._sum.discountPaise ?? 0,
  }
}

/** Exams that have at least one open course (sitemap: no links to empty pages). */
export async function listCatalogExams(): Promise<ExamTrack[]> {
  "use cache"
  cacheLife("hours")
  cacheTag(CATALOG_TAG)

  const rows = await db.course.findMany({
    where: { isActive: true, partner: { status: "ACTIVE" } },
    distinct: ["examTrack"],
    select: { examTrack: true },
  })
  return rows.map((row) => row.examTrack)
}

/** Slugs and last-change times of every public class page (sitemap, static params). */
export async function listPublicClasses() {
  "use cache"
  cacheLife("hours")
  cacheTag(CATALOG_TAG)

  const partners = await db.classPartner.findMany({
    where: { status: "ACTIVE", courses: { some: { isActive: true } } },
    orderBy: { name: "asc" },
    select: { slug: true, updatedAt: true, courses: { select: { updatedAt: true } } },
  })
  return partners.map((partner) => ({
    slug: partner.slug,
    updatedAt: partner.courses.reduce(
      (latest, course) => (course.updatedAt > latest ? course.updatedAt : latest),
      partner.updatedAt,
    ),
  }))
}
