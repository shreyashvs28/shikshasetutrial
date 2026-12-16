import "server-only"

import { Resend } from "resend"

import { env } from "@/env/server"

import type { EmailContent } from "./templates"

const resend = new Resend(env.RESEND_API_KEY)

/** Give up on one call to Resend after this long (the next attempt reuses the idempotency key). */
const SEND_TIMEOUT_MS = 15_000

/** "aarav.kulkarni@example.com" -> "aa***@example.com", for logs. */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@")
  return `${local.slice(0, 2)}***@${domain}`
}

export type EmailResult =
  { ok: true; id: string | null } | { ok: false; retryable: boolean; error: string }

/** Resend errors that won't go away by sending the same request again. */
const PERMANENT = new Set([
  "validation_error",
  "missing_required_field",
  "invalid_parameter",
  "invalid_from_address",
  "invalid_attachment",
  "invalid_access",
  "invalid_api_key",
  "missing_api_key",
  "restricted_api_key",
  "invalid_idempotency_key",
  "invalid_idempotent_request",
  "invalid_region",
  "not_found",
  "method_not_allowed",
  "security_error",
])

/** Rejects after `ms`; `cancel` stops the timer once the call has settled. */
function timeout(ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const promise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer from Resend in ${ms / 1000} s`)), ms)
  })
  return { promise, cancel: () => clearTimeout(timer) }
}

/**
 * Sends one email through Resend and says whether a failure is worth retrying. Never
 * throws. With `idempotencyKey`, Resend sends at most one email per key for 24 hours,
 * so a retry after a timeout or a crash can't send it twice.
 *
 * In development the main link is also printed to the server console, because Resend's
 * test sender only delivers to the Resend account owner.
 */
export async function deliverEmail(
  to: string,
  content: EmailContent,
  options: {
    devLink?: string
    idempotencyKey?: string
    headers?: Record<string, string>
    tags?: { name: string; value: string }[]
  } = {},
): Promise<EmailResult> {
  if (env.NODE_ENV === "development" && options.devLink) {
    console.warn(`[email:dev] "${content.subject}" to ${to}\n[email:dev] link: ${options.devLink}`)
  }
  const limit = timeout(SEND_TIMEOUT_MS)
  try {
    const { data, error } = await Promise.race([
      resend.emails.send(
        {
          from: env.EMAIL_FROM,
          to,
          subject: content.subject,
          html: content.html,
          text: content.text,
          headers: options.headers,
          tags: options.tags,
        },
        options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : undefined,
      ),
      limit.promise,
    ])
    if (error) {
      const retryable =
        !PERMANENT.has(error.name) &&
        (error.statusCode === null ||
          error.statusCode === 429 ||
          error.statusCode >= 500 ||
          error.name === "concurrent_idempotent_requests")
      console.error(
        `[email] "${content.subject}" to ${maskEmail(to)} failed: ${error.name} ${error.message}`,
      )
      return { ok: false, retryable, error: `${error.name}: ${error.message}`.slice(0, 1000) }
    }
    return { ok: true, id: data?.id ?? null }
  } catch (error) {
    console.error(`[email] "${content.subject}" to ${maskEmail(to)} failed`, error)
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, retryable: true, error: message.slice(0, 1000) }
  } finally {
    limit.cancel()
  }
}

/**
 * Sends an account email (reset, invite, verification). Never throws: a failed send is
 * logged and reported through the return value, so an email outage can't break sign-in
 * or sign-up.
 */
export async function sendEmail(
  to: string,
  content: EmailContent,
  options: { devLink?: string } = {},
): Promise<{ sent: boolean }> {
  const result = await deliverEmail(to, content, options)
  return { sent: result.ok }
}
