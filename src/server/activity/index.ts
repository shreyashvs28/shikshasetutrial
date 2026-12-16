import "server-only"

import { getIP } from "better-auth/api"
import { headers } from "next/headers"

import { auth } from "@/server/auth"

import { type ActivityEntry, recordActivity } from "./log"

export {
  ANONYMOUS_ACTOR,
  type ActivityActorRef,
  type ActivityEntry,
  recordActivity,
  SYSTEM_ACTIVITY_ACTOR,
} from "./log"

type Client = Parameters<typeof recordActivity>[0]

/**
 * The client's IP address (resolved the same way as for sessions and rate limits) and
 * browser, for the current request. Nulls outside a request (scripts, jobs).
 */
export async function requestInfo(): Promise<{ ip: string | null; userAgent: string | null }> {
  try {
    const requestHeaders = await headers()
    return {
      ip: getIP(requestHeaders, auth.options),
      userAgent: requestHeaders.get("user-agent"),
    }
  } catch {
    return { ip: null, userAgent: null }
  }
}

/** recordActivity, with the request's IP address and browser filled in. */
export async function logActivity(client: Client, entry: ActivityEntry): Promise<void> {
  const info = entry.ip === undefined ? await requestInfo() : null
  await recordActivity(client, {
    ...entry,
    ip: entry.ip === undefined ? info?.ip : entry.ip,
    userAgent: entry.userAgent === undefined ? info?.userAgent : entry.userAgent,
  })
}
