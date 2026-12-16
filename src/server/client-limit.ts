import "server-only"

import { requestInfo } from "@/server/activity"
import { consumeFixedWindow, type RateLimitResult, rateLimitKey } from "@/server/rate-limit"

export type LimitWindow = { windowSeconds: number; max: number }

/**
 * Per-client limits for public endpoints that need no sign-in (the coupon status check,
 * share links). The client is the IP address Better Auth's own limits use; the
 * rate_limits table stores only a hash of it. Every window must have room, e.g.
 * "10 a minute and 100 a day".
 *
 * Without a trustworthy IP (a production server reached without a proxy that sets
 * x-forwarded-for), every such request shares one bucket, which fails closed.
 */
export async function consumeClientLimit(
  scope: string,
  windows: readonly LimitWindow[],
): Promise<RateLimitResult> {
  const { ip } = await requestInfo()
  const client = ip ?? "unknown"
  for (const [index, window] of windows.entries()) {
    const result = await consumeFixedWindow(rateLimitKey(`ip:${scope}:${index}`, client), window)
    if (!result.allowed) return result
  }
  return { allowed: true }
}
