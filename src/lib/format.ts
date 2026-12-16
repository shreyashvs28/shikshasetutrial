/**
 * Display formatting. Money is stored as integer paise and percentages as basis
 * points (1500 = 15%). Dates are shown in India Standard Time with an explicit
 * locale so server and browser render identical strings (no hydration mismatch).
 */

const LOCALE = "en-IN"
export const DISPLAY_TIME_ZONE = "Asia/Kolkata"

const inrWhole = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
})

const inrExact = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** 12345600 paise -> "₹1,23,456". Shows paise only when they are non-zero. */
export function formatINR(paise: number): string {
  if (!Number.isInteger(paise)) {
    throw new TypeError(`formatINR expects integer paise, received ${paise}`)
  }
  return paise % 100 === 0 ? inrWhole.format(paise / 100) : inrExact.format(paise / 100)
}

/** 1250 bps -> "12.5%" */
export function formatPercentFromBps(bps: number): string {
  if (!Number.isInteger(bps)) {
    throw new TypeError(`formatPercentFromBps expects integer basis points, received ${bps}`)
  }
  const percent = bps / 100
  return `${Number.isInteger(percent) ? percent : percent.toFixed(2).replace(/0+$/, "")}%`
}

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: DISPLAY_TIME_ZONE,
})

const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: DISPLAY_TIME_ZONE,
})

/** "2026-11-24T06:30:00Z" -> "24 Nov 2026" */
export function formatDate(value: Date | string): string {
  return dateFormat.format(typeof value === "string" ? new Date(value) : value)
}

/** "2026-11-24T06:30:00Z" -> "24 Nov, 12:00 pm" */
export function formatDateTime(value: Date | string): string {
  return dateTimeFormat.format(typeof value === "string" ? new Date(value) : value)
}

const IST_OFFSET_MS = 330 * 60 * 1000

/** "2026-11-24T13:00:00Z" -> "2026-11-24 18:30" (IST, sortable; for CSV files). */
export function formatIstSortable(value: Date | string | null | undefined): string {
  if (!value) return ""
  const ist = new Date(
    (typeof value === "string" ? new Date(value) : value).getTime() + IST_OFFSET_MS,
  )
  return ist.toISOString().slice(0, 16).replace("T", " ")
}

/** UTC instants bounding an IST calendar month (month is 1-12). IST has no DST. */
export function istMonthRange(year: number, month: number): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(year, month - 1, 1) - IST_OFFSET_MS),
    end: new Date(Date.UTC(year, month, 1) - IST_OFFSET_MS),
  }
}

/** The IST calendar month containing `value`, as { year, month (1-12) }. */
export function istMonthOf(value: Date): { year: number; month: number } {
  const ist = new Date(value.getTime() + IST_OFFSET_MS)
  return { year: ist.getUTCFullYear(), month: ist.getUTCMonth() + 1 }
}

const monthFormat = new Intl.DateTimeFormat(LOCALE, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
})
const shortMonthFormat = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
})

/** "2026-11" -> "November 2026" (or "Nov 26" with `short`). */
export function formatMonthKey(key: string, short = false): string {
  const [year = 1970, month = 1] = key.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, 1))
  return (short ? shortMonthFormat : monthFormat).format(date)
}

const shortDateFormat = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "short",
  timeZone: DISPLAY_TIME_ZONE,
})

/** "2026-11-24T06:30:00Z" -> "24 Nov" (for compact timelines) */
export function formatShortDate(value: Date | string): string {
  return shortDateFormat.format(typeof value === "string" ? new Date(value) : value)
}
