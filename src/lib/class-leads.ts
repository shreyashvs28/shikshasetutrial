import type { Route } from "next"

import { firstParam } from "@/lib/search-params"

/**
 * The class lead inbox: tabs, filters and their URL form (/class?tab=&course=&q=&page=).
 * Shared by the page, the filter controls and the CSV export so they always agree.
 */

export const LEAD_TABS = [
  { id: "needs", label: "Needs action" },
  { id: "paid", label: "Fee paid" },
  { id: "closed", label: "Closed" },
  { id: "all", label: "All" },
] as const

export type LeadTab = (typeof LEAD_TABS)[number]["id"]

export const LEADS_PAGE_SIZE = 25
export const LEAD_SEARCH_MAX = 60

export type LeadFilters = {
  tab: LeadTab
  /** A course id; the query also limits it to the class's own courses. */
  course?: string
  q?: string
  page: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type SearchParams = Record<string, string | string[] | undefined>

export function parseLeadFilters(params: SearchParams | URLSearchParams): LeadFilters {
  const get = (key: string) =>
    params instanceof URLSearchParams ? (params.get(key) ?? undefined) : firstParam(params[key])
  const tab = get("tab")
  const course = get("course")
  const q = get("q")?.trim().slice(0, LEAD_SEARCH_MAX)
  const page = Number.parseInt(get("page") ?? "", 10)
  return {
    tab: LEAD_TABS.some((t) => t.id === tab) ? (tab as LeadTab) : "needs",
    course: course && UUID.test(course) ? course.toLowerCase() : undefined,
    q: q || undefined,
    page: Number.isSafeInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  }
}

/** Query string for filters, leaving out defaults so URLs stay short and stable. */
export function leadFilterQuery(filters: Partial<LeadFilters>): string {
  const params = new URLSearchParams()
  if (filters.tab && filters.tab !== "needs") params.set("tab", filters.tab)
  if (filters.course) params.set("course", filters.course)
  if (filters.q) params.set("q", filters.q)
  if (filters.page && filters.page > 1) params.set("page", String(filters.page))
  return params.toString()
}

export function leadsHref(filters: Partial<LeadFilters>): Route {
  const query = leadFilterQuery(filters)
  return (query ? `/class?${query}` : "/class") as Route
}

/** "38,250" or "38250.50" (rupees, as typed) to paise, or null. */
export function parseRupees(input: string): number | null {
  const compact = input.trim().replace(/[₹,\s]/g, "")
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(compact)) return null
  const [whole = "0", fraction = ""] = compact.split(".")
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
  return paise > 0 && paise <= 2_147_483_647 ? paise : null
}

/** Paise as a plain rupee amount for forms: 3825000 -> "38250", 3825050 -> "38250.50". */
export function rupeesInput(paise: number): string {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2)
}
