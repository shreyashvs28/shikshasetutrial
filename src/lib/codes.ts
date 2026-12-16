/**
 * Coupon and referral codes. Crockford Base32 (no I, L, O, U) so codes survive being
 * read aloud or typed from a phone screen. Formats match the CHECK constraints on
 * coupons.code and student_profiles.referral_code.
 */

export const CROCKFORD_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

/** Returns `length` random bytes. Injectable so the seed can be deterministic. */
export type RandomBytes = (length: number) => Uint8Array

const secureRandomBytes: RandomBytes = (length) => crypto.getRandomValues(new Uint8Array(length))

/** 32 divides 256, so masking a byte to 5 bits picks each character with equal probability. */
function crockford(length: number, randomBytes: RandomBytes): string {
  const bytes = randomBytes(length)
  let out = ""
  for (let i = 0; i < length; i++) out += CROCKFORD_ALPHABET.charAt((bytes[i] ?? 0) & 31)
  return out
}

/** e.g. "CR-7KQ4M-9XT2B": 10 random characters = 50 bits. */
export const COUPON_CODE_PATTERN = /^CR-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/

export function generateCouponCode(randomBytes: RandomBytes = secureRandomBytes): string {
  const body = crockford(10, randomBytes)
  return `CR-${body.slice(0, 5)}-${body.slice(5)}`
}

/**
 * Turns what front-desk staff type or paste into a canonical coupon code, or null.
 * Accepts lowercase, spaces, missing dashes or "CR" prefix, the verify link itself,
 * and the letters people confuse with digits (O for 0, I and L for 1), as Crockford
 * Base32 allows.
 */
export function normalizeCouponCode(input: string): string | null {
  let value = input.trim()
  const fromLink = /[?&]code=([^&#\s]+)/i.exec(value)?.[1]
  if (fromLink) {
    try {
      value = decodeURIComponent(fromLink)
    } catch {
      return null
    }
  }
  value = value.toUpperCase().replace(/[\s-]/g, "")
  if (value.length === 12 && value.startsWith("CR")) value = value.slice(2)
  value = value.replace(/O/g, "0").replace(/[IL]/g, "1")
  if (!/^[0-9A-HJKMNP-TV-Z]{10}$/.test(value)) return null
  return `CR-${value.slice(0, 5)}-${value.slice(5)}`
}

/** e.g. "AARAV7K2Q": up to 8 letters of the first name plus 4 random characters. */
export const REFERRAL_CODE_PATTERN = /^[A-Z]{2,8}[0-9A-HJKMNP-TV-Z]{4}$/

export function generateReferralCode(
  firstName: string,
  randomBytes: RandomBytes = secureRandomBytes,
): string {
  const letters = firstName
    .normalize("NFKD")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 8)
  return `${letters.length >= 2 ? letters : "CR"}${crockford(4, randomBytes)}`
}
