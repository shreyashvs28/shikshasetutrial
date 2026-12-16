import "server-only"

import { createHash, randomUUID } from "node:crypto"

import { db } from "@/server/db"

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number }

/** Hashes an identifier (email, user id) so the rate_limits table never stores it. */
export function rateLimitKey(scope: string, identifier: string): string {
  const digest = createHash("sha256").update(identifier.trim().toLowerCase()).digest("hex")
  return `${scope}:${digest}`
}

/**
 * Fixed-window counter in the rate_limits table (shared with Better Auth, which uses
 * different key prefixes). For these rows last_request holds the window start.
 * One atomic statement: start a new window or count within the current one.
 */
export async function consumeFixedWindow(
  key: string,
  limit: { windowSeconds: number; max: number },
): Promise<RateLimitResult> {
  const now = Date.now()
  const windowStart = now - limit.windowSeconds * 1000

  const [row] = await db.$queryRaw<{ count: number; last_request: bigint }[]>`
    INSERT INTO rate_limits (id, key, count, last_request)
    VALUES (${randomUUID()}, ${key}, 1, ${now})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limits.last_request <= ${windowStart} THEN 1
                   ELSE rate_limits.count + 1 END,
      last_request = CASE WHEN rate_limits.last_request <= ${windowStart} THEN ${now}
                          ELSE rate_limits.last_request END
    RETURNING count, last_request`

  if (!row || row.count <= limit.max) return { allowed: true }
  const resetsAt = Number(row.last_request) + limit.windowSeconds * 1000
  return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((resetsAt - now) / 1000)) }
}
