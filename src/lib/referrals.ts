/**
 * Referral programme rules.
 * - Attribution is unlimited, but at most REFERRAL_REWARD_LIMIT referrals per referrer
 *   earn a reward. The database enforces the limit with reward slots 1-10
 *   (unique per referrer, CHECK 1..10).
 * - A referral qualifies when the friend's first enrollment reaches FEE_PAID.
 * - The reward is credited to the wallet at once but can be withdrawn only after
 *   REWARD_HOLD_DAYS, which covers refunds and fraud review. Money tied to a referral
 *   under fraud review stays held until an admin closes the flag.
 * - Reaching a tier (3, 5 or 10 rewarded friends) adds a one-time bonus and a badge.
 *   A voided referral that drops the referrer below a tier takes that bonus back.
 */

export const REFERRAL_REWARD_PAISE = 100_000
export const REFERRAL_REWARD_LIMIT = 10
export const REWARD_HOLD_DAYS = 15

/** Paid-referral counts that unlock a tier. */
export const REFERRAL_TIER_THRESHOLDS = [3, 5, 10] as const

export type ReferralTier = (typeof REFERRAL_TIER_THRESHOLDS)[number]

/** Bonus per tier. Mirrors cr_tier_bonus_paise() in the database (CHECK on the ledger). */
export const REFERRAL_TIER_BONUS_PAISE: Record<ReferralTier, number> = {
  3: 30_000,
  5: 50_000,
  10: 100_000,
}

export const REFERRAL_TIER_BADGE: Record<ReferralTier, string> = {
  3: "Bronze",
  5: "Silver",
  10: "Gold",
}

/** Every tier with its badge and bonus, in order. */
export const REFERRAL_TIERS = REFERRAL_TIER_THRESHOLDS.map((tier) => ({
  tier,
  badge: REFERRAL_TIER_BADGE[tier],
  bonusPaise: REFERRAL_TIER_BONUS_PAISE[tier],
}))

export function isReferralTier(value: number): value is ReferralTier {
  return (REFERRAL_TIER_THRESHOLDS as readonly number[]).includes(value)
}

/** Highest tier reached with `qualifiedCount` rewarded referrals, or null. */
export function referralTierFor(qualifiedCount: number): ReferralTier | null {
  let reached: ReferralTier | null = null
  for (const threshold of REFERRAL_TIER_THRESHOLDS)
    if (qualifiedCount >= threshold) reached = threshold
  return reached
}

/** The next tier above `qualifiedCount`, or null once every tier is reached. */
export function nextReferralTier(qualifiedCount: number): ReferralTier | null {
  return REFERRAL_TIER_THRESHOLDS.find((tier) => tier > qualifiedCount) ?? null
}

/** The most a referrer can earn: every reward plus every tier bonus. */
export const REFERRAL_MAX_EARNINGS_PAISE =
  REFERRAL_REWARD_LIMIT * REFERRAL_REWARD_PAISE +
  REFERRAL_TIER_THRESHOLDS.reduce((sum, tier) => sum + REFERRAL_TIER_BONUS_PAISE[tier], 0)

/** Days a referral link keeps its code in the browser. */
export const REFERRAL_LINK_DAYS = 30

export function referralLink(appUrl: string, code: string): string {
  return `${appUrl.replace(/\/+$/, "")}/r/${code}`
}

/** The message the WhatsApp and share buttons send. */
export function referralMessage(input: { code: string; link: string }): string {
  return `I use ClassRefer to pay a lower fee at coaching classes in Pune. Sign up with my code ${input.code} and get a discount coupon for your class: ${input.link}`
}

/** "Aarav Kulkarni" -> "Aarav K." (what other students see of a name). */
export function shortName(name: string): string {
  const parts = name
    .replace(/^Dr\.\s+/, "")
    .trim()
    .split(/\s+/)
  const first = parts[0] ?? ""
  const last = parts.length > 1 ? parts.at(-1) : undefined
  return last ? `${first} ${last.charAt(0).toUpperCase()}.` : first
}
