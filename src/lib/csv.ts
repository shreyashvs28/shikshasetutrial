/**
 * CSV for spreadsheet downloads (RFC 4180, CRLF line ends, UTF-8 with a byte-order
 * mark so Excel shows ₹ and Indian names correctly).
 *
 * Every cell is quoted. Text that starts with = + - @ (or a tab or carriage return)
 * gets a leading apostrophe, so a student name like "=HYPERLINK(...)" is shown as text
 * instead of being run as a formula when the file is opened (CSV injection).
 */

export type CsvCell = string | number | null | undefined

const FORMULA_START = /^[=+\-@\t\r]/
/** A plain number such as "-12.50" can't be a formula, so it stays a number in Excel. */
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/

function cell(value: CsvCell): string {
  if (value === null || value === undefined) return '""'
  let text = typeof value === "number" ? String(value) : value
  if (typeof value === "string" && FORMULA_START.test(text) && !PLAIN_NUMBER.test(text)) {
    text = `'${text}`
  }
  return `"${text.replace(/"/g, '""')}"`
}

export function toCsv(header: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  const lines = [header, ...rows].map((row) => row.map(cell).join(","))
  return `\uFEFF${lines.join("\r\n")}\r\n`
}

/** Paise as a plain rupee number with two decimals: 3825000 -> "38250.00". */
export function csvRupees(paise: number | null | undefined): string {
  return paise === null || paise === undefined ? "" : (paise / 100).toFixed(2)
}

/** Content-Disposition for a download, with a safe ASCII name. */
export function csvDisposition(fileName: string): string {
  const safe = fileName.replace(/[^A-Za-z0-9._-]/g, "-")
  return `attachment; filename="${safe}"`
}
