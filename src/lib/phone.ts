/**
 * Indian mobile numbers, stored in E.164 form (+919822012345). Matches the
 * student_profiles_phone_format CHECK: +91, then 10 digits starting with 6-9.
 */

export const INDIAN_MOBILE_PATTERN = /^\+91[6-9]\d{9}$/

/**
 * What a student types ("98220 12345", "+91-98220-12345", "098220 12345") to E.164,
 * or null when it isn't an Indian mobile number.
 */
export function normalizeIndianMobile(input: string): string | null {
  const compact = input.trim().replace(/[\s\-().]/g, "")
  if (!/^\+?\d+$/.test(compact)) return null
  let digits = compact.replace(/^\+/, "")
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1)
  if (compact.startsWith("+") && compact.length !== 13) return null
  const phone = `+91${digits}`
  return INDIAN_MOBILE_PATTERN.test(phone) ? phone : null
}

/** "+919822012345" -> "+91 98220 12345" */
export function formatIndianMobile(phone: string): string {
  return INDIAN_MOBILE_PATTERN.test(phone) ? `+91 ${phone.slice(3, 8)} ${phone.slice(8)}` : phone
}

/**
 * The digits of a search that looks like (part of) a phone number, without a 91 or 0
 * prefix on full numbers. Null for anything else, or fewer than 4 digits.
 */
export function phoneSearchDigits(query: string): string | null {
  const compact = query.trim().replace(/[\s\-().]/g, "")
  if (!/^\+?\d{4,13}$/.test(compact)) return null
  const digits = compact.replace(/^\+/, "")
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2)
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1)
  return digits
}
