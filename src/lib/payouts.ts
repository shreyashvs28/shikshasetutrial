/**
 * UPI withdrawals from the student wallet. The database has the same rules
 * (wallet_transactions CHECKs and triggers): whole rupees, at least the minimum, never
 * more than is available (held rewards excluded), one request waiting per student.
 */

export const PAYOUT_MIN_PAISE = 10_000
export const PAYOUTS_PER_DAY = 5

/** Same as the wallet_transactions_upi_format CHECK. */
export const UPI_ID_PATTERN = /^[A-Za-z0-9._-]{2,200}@[A-Za-z][A-Za-z0-9]{1,63}$/

/** Bank reference (UTR) recorded when a payout is sent. Same as the database CHECK. */
export const PAYOUT_REFERENCE_PATTERN = /^[A-Za-z0-9]{6,30}$/

export function normalizeUpiId(input: string): string | null {
  const value = input.trim()
  return UPI_ID_PATTERN.test(value) ? value : null
}

/** UTRs are often typed with spaces; they're stored as letters and digits only. */
export function normalizePayoutReference(input: string): string | null {
  const value = input.replace(/[\s-]/g, "").toUpperCase()
  return PAYOUT_REFERENCE_PATTERN.test(value) ? value : null
}

export const PAYOUT_TABS = [
  { id: "requested", label: "Waiting" },
  { id: "paid", label: "Paid" },
  { id: "rejected", label: "Rejected" },
] as const

export type PayoutTab = (typeof PAYOUT_TABS)[number]["id"]

export function parsePayoutTab(value: string | null | undefined): PayoutTab {
  return PAYOUT_TABS.some((tab) => tab.id === value) ? (value as PayoutTab) : "requested"
}
