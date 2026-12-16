import "server-only"

import { after } from "next/server"

/**
 * Error reporting. Every report is one JSON line on stderr (Vercel's runtime logs keep
 * it; search for `"level":"error"` or a `"source"`). When ERROR_WEBHOOK_URL is
 * set, the first report of each distinct error per server instance in a 10-minute window
 * is also posted there as a short alert (Slack and Discord incoming webhooks accept it).
 *
 * Reads process.env directly rather than the validated env module: reporting has to keep
 * working when the env itself is what failed. The schema still validates the variable.
 *
 * Never put request headers, cookies, query strings or personal data in the context.
 * Messages are scrubbed of email addresses and long tokens anyway, stacks of emails.
 */

export type ErrorContext = {
  /** Where it happened: "request", "client", "job", "coupons", "payouts"... */
  source: string
} & Record<string, string | number | boolean | null | undefined>

export type ErrorEvent = {
  level: "error"
  time: string
  source: string
  context: Record<string, string | number | boolean | null>
  error: { name: string; message: string; digest?: string; stack?: string }
  release: { env: string | null; commit: string | null; region: string | null }
}

const MESSAGE_LIMIT = 500
const STACK_LINES = 15
const ALERT_INTERVAL_MS = 10 * 60_000
const ALERT_TIMEOUT_MS = 3_000
const ALERT_TEXT_LIMIT = 1_900 // Discord rejects messages over 2,000 characters.
const MAX_TRACKED = 500

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
/** Session tokens, API keys, signed URLs: long runs of base64url characters. */
const TOKEN = /[A-Za-z0-9_-]{32,}/g

export function scrub(text: string): string {
  return text.replace(EMAIL, "[email]").replace(TOKEN, "[redacted]")
}

/** Name, message, digest and a short stack from whatever was thrown. */
export function describeError(error: unknown): ErrorEvent["error"] {
  const value = error as { name?: unknown; message?: unknown; digest?: unknown; stack?: unknown }
  const isObject = typeof error === "object" && error !== null
  const name = isObject && typeof value.name === "string" ? value.name : "Error"
  const message =
    isObject && typeof value.message === "string"
      ? value.message
      : typeof error === "string"
        ? error
        : String(error)
  const digest = isObject && typeof value.digest === "string" ? value.digest : undefined
  // The first line repeats the message, so it gets the full scrub. Frames are paths and
  // function names (long chunk and method names would look like tokens), so only emails.
  const stack =
    isObject && typeof value.stack === "string"
      ? value.stack
          .split("\n")
          .slice(0, STACK_LINES)
          .map((line, index) => (index === 0 ? scrub(line) : line.replace(EMAIL, "[email]")))
          .join("\n")
      : undefined
  return {
    name: name.slice(0, 100),
    message: scrub(message).slice(0, MESSAGE_LIMIT),
    ...(digest ? { digest: digest.slice(0, 100) } : {}),
    ...(stack ? { stack } : {}),
  }
}

/** A request path without its query string, which can carry tokens. */
export function safePath(path: string): string {
  return scrub(path.split(/[?#]/, 1)[0] ?? "").slice(0, 200)
}

function alertText(event: ErrorEvent): string {
  const where = [event.release.env, event.release.commit].filter(Boolean).join(", ")
  const context = Object.entries(event.context)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(" · ")
  const lines = [
    `ClassRefer error${where ? ` (${where})` : ""} in ${event.source}`,
    `${event.error.name}: ${event.error.message}`,
    ...(context ? [context] : []),
    ...(event.error.digest ? [`digest: ${event.error.digest}`] : []),
  ]
  return lines.join("\n").slice(0, ALERT_TEXT_LIMIT)
}

type ReporterOptions = {
  webhookUrl?: () => string | undefined
  fetch?: typeof fetch
  log?: (line: string) => void
  now?: () => number
  /** Keeps the alert alive after the response is sent, where that's possible. */
  defer?: (task: Promise<unknown>) => void
}

function deferAfterResponse(task: Promise<unknown>) {
  try {
    after(task)
  } catch {
    // Outside a request (scripts, instrumentation): the caller's promise is enough.
  }
}

export function createErrorReporter(options: ReporterOptions = {}) {
  const webhookUrl =
    options.webhookUrl ?? (() => process.env.ERROR_WEBHOOK_URL?.trim() || undefined)
  const send = options.fetch ?? fetch
  const log = options.log ?? ((line: string) => console.error(line))
  const now = options.now ?? Date.now
  const defer = options.defer ?? deferAfterResponse
  /** Fingerprint -> when it was last alerted, per server instance. */
  const alerted = new Map<string, number>()

  function shouldAlert(fingerprint: string): boolean {
    const at = now()
    const last = alerted.get(fingerprint)
    if (last !== undefined && at - last < ALERT_INTERVAL_MS) return false
    alerted.delete(fingerprint)
    alerted.set(fingerprint, at)
    if (alerted.size > MAX_TRACKED) {
      const oldest = alerted.keys().next().value
      if (oldest !== undefined) alerted.delete(oldest)
    }
    return true
  }

  async function postAlert(url: string, event: ErrorEvent) {
    try {
      const text = alertText(event)
      const response = await send(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // `text` for Slack, `content` for Discord; other receivers can read either.
        body: JSON.stringify({ text, content: text }),
        signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
      })
      if (!response.ok) log(`[monitoring] error webhook answered ${response.status}`)
    } catch (failure) {
      log(`[monitoring] error webhook failed: ${describeError(failure).message}`)
    }
  }

  /**
   * Logs the error and, if configured, alerts. Never throws. The returned promise settles
   * when the alert has been sent; await it where the process may stop right after.
   */
  return function reportError(error: unknown, context: ErrorContext): Promise<void> {
    try {
      const { source, ...rest } = context
      const event: ErrorEvent = {
        level: "error",
        time: new Date(now()).toISOString(),
        source,
        context: Object.fromEntries(
          Object.entries(rest)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, typeof value === "string" ? scrub(value) : value]),
        ) as ErrorEvent["context"],
        error: describeError(error),
        release: {
          env: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? null,
          commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
          region: process.env.VERCEL_REGION ?? null,
        },
      }
      log(JSON.stringify(event))

      const url = webhookUrl()
      if (!url || !shouldAlert(`${source}|${event.error.name}|${event.error.message}`)) {
        return Promise.resolve()
      }
      const task = postAlert(url, event)
      defer(task)
      return task
    } catch (failure) {
      try {
        log(`[monitoring] could not report an error: ${String(failure)}`)
      } catch {
        // Nothing left to report with.
      }
      return Promise.resolve()
    }
  }
}

export const reportError = createErrorReporter()
