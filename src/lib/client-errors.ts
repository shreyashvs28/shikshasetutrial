/**
 * Sends browser errors to /api/client-errors, which logs them like server errors
 * (src/server/monitoring.ts). Production only, at most 5 distinct errors per page load.
 *
 * Errors that carry a `digest` came from the server, which has already reported them
 * (src/instrumentation.ts), so they are not sent again.
 */

export type ClientErrorKind = "boundary" | "global-boundary" | "window" | "unhandled-rejection"

const ENDPOINT = "/api/client-errors"
const MAX_PER_PAGE_LOAD = 5

const sent = new Set<string>()

function field(error: unknown, key: "name" | "message" | "stack" | "digest"): string | undefined {
  if (typeof error !== "object" || error === null || !(key in error)) return undefined
  const value: unknown = (error as Record<string, unknown>)[key]
  return typeof value === "string" ? value : undefined
}

export function reportClientError(error: unknown, kind: ClientErrorKind): void {
  try {
    if (process.env.NODE_ENV !== "production" || typeof window === "undefined") return
    if (field(error, "digest")) return
    const name = field(error, "name") ?? "Error"
    // A navigation or unmount cancelled a request: not a bug.
    if (name === "AbortError") return
    const message = (field(error, "message") ?? String(error)).slice(0, 500)
    const key = `${kind}|${name}|${message}`
    if (sent.has(key) || sent.size >= MAX_PER_PAGE_LOAD) return
    sent.add(key)

    void fetch(ENDPOINT, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind,
        name: name.slice(0, 100),
        message,
        stack: field(error, "stack")?.split("\n").slice(0, 15).join("\n").slice(0, 4000),
        path: window.location.pathname.slice(0, 200),
      }),
    }).catch(() => {})
  } catch {
    // Reporting must never break the page.
  }
}
