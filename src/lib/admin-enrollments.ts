import type { Route } from "next"

import { COUPON_STATUSES, type CouponStatus } from "@/lib/coupon-status"
import { firstParam, type SearchParams } from "@/lib/search-params"

/**
 * The admin enrollments table: filters and their URL form
 * (/admin/enrollments?status=&class=&course=&from=&to=&q=&page=). Shared by the page,
 * the filter controls and the CSV export so they always agree.
 */

export const ENROLLMENTS_PAGE_SIZE = 50
export const ENROLLMENT_SEARCH_MAX = 80

export type EnrollmentFilters = {
  status?: CouponStatus
  /** A class id. */
  partner?: string
  /** A course id (only used together with a class). */
  course?: string
  /** Issued on or after this IST date (YYYY-MM-DD). */
  from?: string
  /** Issued on or before this IST date (YYYY-MM-DD). */
  to?: string
  q?: string
  page: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/

function validDate(value: string | null): string | undefined {
  if (!value || !DATE.test(value)) return undefined
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? undefined
    : value
}

export function parseEnrollmentFilters(params: SearchParams | URLSearchParams): EnrollmentFilters {
  const get = (key: string) =>
    params instanceof URLSearchParams ? params.get(key) : firstParam(params[key])
  const status = get("status")
  const partner = get("class")
  const course = get("course")
  const q = get("q")?.trim().slice(0, ENROLLMENT_SEARCH_MAX)
  const page = Number.parseInt(get("page") ?? "", 10)
  const validPartner = partner && UUID.test(partner) ? partner.toLowerCase() : undefined
  return {
    status: (COUPON_STATUSES as readonly string[]).includes(status ?? "")
      ? (status as CouponStatus)
      : undefined,
    partner: validPartner,
    course: validPartner && course && UUID.test(course) ? course.toLowerCase() : undefined,
    from: validDate(get("from")),
    to: validDate(get("to")),
    q: q || undefined,
    page: Number.isSafeInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  }
}

export function enrollmentFilterQuery(filters: Partial<EnrollmentFilters>): string {
  const params = new URLSearchParams()
  if (filters.status) params.set("status", filters.status)
  if (filters.partner) params.set("class", filters.partner)
  if (filters.partner && filters.course) params.set("course", filters.course)
  if (filters.from) params.set("from", filters.from)
  if (filters.to) params.set("to", filters.to)
  if (filters.q) params.set("q", filters.q)
  if (filters.page && filters.page > 1) params.set("page", String(filters.page))
  return params.toString()
}

export function enrollmentsHref(filters: Partial<EnrollmentFilters>): Route {
  const query = enrollmentFilterQuery(filters)
  return (query ? `/admin/enrollments?${query}` : "/admin/enrollments") as Route
}

/** Filters other than the page, for "Clear filters". */
export function hasEnrollmentFilters(filters: EnrollmentFilters): boolean {
  return Boolean(filters.status || filters.partner || filters.from || filters.to || filters.q)
}
