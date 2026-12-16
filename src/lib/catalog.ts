/**
 * The public catalog's vocabulary: streams, exams, modes, budget bands and sort
 * orders, plus parsing and building of /classes URLs. Shared by the server (queries,
 * metadata) and the browser (filter form), so no server-only imports here.
 */
import type { ExamTrack, CourseMode } from "@/generated/prisma/enums"

// -----------------------------------------------------------------------------
// Exams and streams
// -----------------------------------------------------------------------------

export const EXAMS = [
  { id: "JEE", slug: "jee", label: "JEE", name: "JEE Main and Advanced" },
  { id: "MHT_CET", slug: "mht-cet", label: "MHT-CET", name: "MHT-CET" },
  { id: "NEET", slug: "neet", label: "NEET", name: "NEET UG" },
  { id: "FOUNDATION", slug: "foundation", label: "Foundation", name: "Foundation (Classes 8–10)" },
  { id: "BOARDS", slug: "boards", label: "Boards", name: "Board exams (SSC, HSC, CBSE)" },
  { id: "OLYMPIAD", slug: "olympiad", label: "Olympiad", name: "Science and maths Olympiads" },
  { id: "CA", slug: "ca", label: "CA", name: "CA Foundation" },
  { id: "CUET", slug: "cuet", label: "CUET", name: "CUET UG" },
  { id: "UPSC", slug: "upsc", label: "UPSC", name: "UPSC Civil Services" },
  { id: "MPSC", slug: "mpsc", label: "MPSC", name: "MPSC State Services" },
] as const satisfies readonly { id: ExamTrack; slug: string; label: string; name: string }[]

export type ExamSlug = (typeof EXAMS)[number]["slug"]

/** "Course" in the filters: the field of study. Each exam belongs to exactly one. */
export const STREAMS = [
  { slug: "engineering", label: "Engineering", exams: ["JEE", "MHT_CET"] },
  { slug: "medical", label: "Medical", exams: ["NEET"] },
  { slug: "school", label: "School & boards", exams: ["FOUNDATION", "BOARDS", "OLYMPIAD"] },
  { slug: "commerce", label: "Commerce", exams: ["CA"] },
  { slug: "government", label: "Government jobs", exams: ["UPSC", "MPSC"] },
  { slug: "college", label: "College entrance", exams: ["CUET"] },
] as const satisfies readonly { slug: string; label: string; exams: readonly ExamTrack[] }[]

export type StreamSlug = (typeof STREAMS)[number]["slug"]

const EXAM_BY_ID = new Map<ExamTrack, (typeof EXAMS)[number]>(EXAMS.map((exam) => [exam.id, exam]))
const EXAM_BY_SLUG = new Map<string, (typeof EXAMS)[number]>(EXAMS.map((exam) => [exam.slug, exam]))
const STREAM_BY_SLUG = new Map<string, (typeof STREAMS)[number]>(STREAMS.map((s) => [s.slug, s]))

export function examLabel(exam: ExamTrack): string {
  return EXAM_BY_ID.get(exam)?.label ?? exam
}

export function examBySlug(slug: string) {
  return EXAM_BY_SLUG.get(slug)
}

export function streamBySlug(slug: string) {
  return STREAM_BY_SLUG.get(slug)
}

export function streamForExam(exam: ExamTrack) {
  return STREAMS.find((stream) => (stream.exams as readonly ExamTrack[]).includes(exam))
}

// -----------------------------------------------------------------------------
// Modes, budgets, sorting
// -----------------------------------------------------------------------------

export const MODES = [
  { id: "CLASSROOM", slug: "classroom", label: "Classroom" },
  { id: "HYBRID", slug: "hybrid", label: "Hybrid" },
  { id: "ONLINE", slug: "online", label: "Online" },
] as const satisfies readonly { id: CourseMode; slug: string; label: string }[]

export function modeLabel(mode: CourseMode): string {
  return MODES.find((item) => item.id === mode)?.label ?? mode
}

/** Upper limits on the fee the student actually pays (after the discount). */
export const BUDGETS = [
  { slug: "25k", label: "Up to ₹25,000", maxPaise: 25_000_00 },
  { slug: "50k", label: "Up to ₹50,000", maxPaise: 50_000_00 },
  { slug: "1l", label: "Up to ₹1 lakh", maxPaise: 1_00_000_00 },
  { slug: "2l", label: "Up to ₹2 lakh", maxPaise: 2_00_000_00 },
] as const

export const SORTS = [
  { slug: "recommended", label: "Recommended" },
  { slug: "lowest-fee", label: "Lowest fee" },
  { slug: "biggest-discount", label: "Biggest discount" },
  { slug: "biggest-saving", label: "Biggest saving" },
] as const

export type SortSlug = (typeof SORTS)[number]["slug"]

export const CATALOG_PAGE_SIZE = 12
export const SEARCH_MAX_LENGTH = 80

// -----------------------------------------------------------------------------
// URL <-> filters
// -----------------------------------------------------------------------------

/** Filters as they appear in the URL. Every field is optional; unknown values are dropped. */
export type CatalogFilters = {
  q?: string
  stream?: StreamSlug
  exam?: ExamSlug
  budget?: (typeof BUDGETS)[number]["slug"]
  city?: string
  area?: string
  mode?: (typeof MODES)[number]["slug"]
  sort?: SortSlug
  page?: number
}

type RawParams = Record<string, string | string[] | undefined>

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

/** "Sadashiv Peth" -> "sadashiv-peth". Used for city and area values in URLs. */
export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function pick<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

/**
 * Parses /classes search params. Invalid values are ignored rather than rejected, so
 * an old or hand-edited link still shows results. An exam outside the chosen stream
 * is dropped.
 */
export function parseCatalogParams(params: RawParams): CatalogFilters {
  const filters: CatalogFilters = {}
  const slugParam = (value: string | undefined) =>
    value && /^[a-z0-9-]{1,60}$/.test(value) ? value : undefined

  const q = first(params.q)?.replace(/\s+/g, " ").trim().slice(0, SEARCH_MAX_LENGTH)
  if (q) filters.q = q

  filters.stream = pick(
    first(params.stream),
    STREAMS.map((s) => s.slug),
  )
  filters.exam = pick(
    first(params.exam),
    EXAMS.map((e) => e.slug),
  )
  if (filters.stream && filters.exam) {
    const exam = examBySlug(filters.exam)!.id
    const inStream = (streamBySlug(filters.stream)!.exams as readonly ExamTrack[]).includes(exam)
    if (!inStream) filters.exam = undefined
  }

  filters.budget = pick(
    first(params.budget),
    BUDGETS.map((b) => b.slug),
  )
  // The filter form's single location select submits "pune" or "pune.kothrud" when
  // JavaScript is off; links always use city= and area=.
  const [locationCity, locationArea] = (first(params.location) ?? "").split(".")
  filters.city = slugParam(first(params.city)) ?? slugParam(locationCity)
  // An area only makes sense inside a city.
  filters.area = filters.city
    ? (slugParam(first(params.area)) ?? slugParam(locationArea))
    : undefined
  filters.mode = pick(
    first(params.mode),
    MODES.map((m) => m.slug),
  )

  const sort = pick(
    first(params.sort),
    SORTS.map((s) => s.slug),
  )
  filters.sort = sort === "recommended" ? undefined : sort

  const page = Number.parseInt(first(params.page) ?? "", 10)
  filters.page = Number.isSafeInteger(page) && page > 1 && page <= 1000 ? page : undefined

  // Drop unset keys so two equal filter sets serialize (and cache) identically.
  return Object.fromEntries(
    Object.entries(filters).filter(([, value]) => value !== undefined),
  ) as CatalogFilters
}

const PARAM_ORDER = [
  "q",
  "stream",
  "exam",
  "budget",
  "city",
  "area",
  "mode",
  "sort",
  "page",
] as const

/** Builds a /classes URL with params in a stable order (one URL per result set). */
export function catalogHref(filters: CatalogFilters): string {
  const params = new URLSearchParams()
  for (const key of PARAM_ORDER) {
    const value = filters[key]
    if (value !== undefined && value !== "" && !(key === "page" && value === 1)) {
      params.set(key, String(value))
    }
  }
  const query = params.toString()
  return query ? `/classes?${query}` : "/classes"
}

/** Value of the combined location select: "", "pune" or "pune.kothrud". */
export function locationValue(filters: CatalogFilters): string {
  if (!filters.city) return ""
  return filters.area ? `${filters.city}.${filters.area}` : filters.city
}

/** Number of filters that narrow the results (search and sort don't count). */
export function activeFilterCount(filters: CatalogFilters): number {
  return (["stream", "exam", "budget", "city", "mode"] as const).filter((key) => filters[key])
    .length
}

/** Exams to match: the chosen exam, else every exam in the chosen stream, else all. */
export function examsForFilters(filters: CatalogFilters): ExamTrack[] | null {
  if (filters.exam) return [examBySlug(filters.exam)!.id]
  if (filters.stream) return [...streamBySlug(filters.stream)!.exams]
  return null
}

export function budgetMaxPaise(filters: CatalogFilters): number | null {
  return BUDGETS.find((budget) => budget.slug === filters.budget)?.maxPaise ?? null
}

export function modeForFilters(filters: CatalogFilters): CourseMode | null {
  return MODES.find((mode) => mode.slug === filters.mode)?.id ?? null
}

/**
 * Pages worth indexing are the plain catalog and single-topic pages (one stream, one
 * exam, or one city). Everything else (search, sort, budgets, several filters,
 * later pages) points its canonical URL at the closest of those.
 */
export function canonicalCatalogFilters(filters: CatalogFilters): CatalogFilters {
  if (filters.exam) return { exam: filters.exam }
  if (filters.stream) return { stream: filters.stream }
  if (filters.city && !filters.area) return { city: filters.city }
  return {}
}

/** Title for a catalog view, e.g. "JEE coaching classes in Pune". */
export function catalogTitle(filters: CatalogFilters, cityName?: string): string {
  const where = cityName ? ` in ${cityName}` : ""
  if (filters.exam) return `${examBySlug(filters.exam)!.label} coaching classes${where}`
  if (filters.stream) return `${streamBySlug(filters.stream)!.label} coaching classes${where}`
  return `Coaching classes${where}`
}
