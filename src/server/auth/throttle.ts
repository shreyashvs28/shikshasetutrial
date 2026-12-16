import "server-only"

import { consumeFixedWindow, type RateLimitResult, rateLimitKey } from "@/server/rate-limit"

/**
 * Per-email limits, on top of Better Auth's per-IP limits. They stop one account
 * being targeted from many addresses (password guessing, reset-email flooding).
 * Stored in rate_limits under an "email:" key prefix that Better Auth never reads.
 */
export const EMAIL_LIMITS = {
  "sign-in": { windowSeconds: 15 * 60, max: 10 },
  "password-reset": { windowSeconds: 60 * 60, max: 3 },
  verification: { windowSeconds: 60 * 60, max: 3 },
} as const

export type EmailLimitScope = keyof typeof EMAIL_LIMITS

export async function consumeEmailLimit(
  scope: EmailLimitScope,
  email: string,
): Promise<RateLimitResult> {
  return consumeFixedWindow(rateLimitKey(`email:${scope}`, email), EMAIL_LIMITS[scope])
}
