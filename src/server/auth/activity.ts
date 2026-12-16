import "server-only"

import { getIP, isAPIError } from "better-auth/api"
import { getSessionCookie } from "better-auth/cookies"

import { AUTH_COOKIE_PREFIX, isRole, type Role } from "@/lib/auth-routes"
import {
  ANONYMOUS_ACTOR,
  type ActivityActorRef,
  type ActivityEntry,
  recordActivity,
} from "@/server/activity/log"
import { db } from "@/server/db"
import { maskEmail } from "@/server/email"

/**
 * Sign-in, sign-out and account security events for the activity log. Better Auth runs
 * these from its hooks; a failure to record is logged and never blocks the person.
 */

type AuthOptions = Parameters<typeof getIP>[1]

type HookUser = { id: string; role?: unknown; email?: string }

/** The parts of Better Auth's after-hook context used here. */
export type AuthAfterContext = {
  path: string
  body?: unknown
  headers?: Headers
  request?: Request
  getSignedCookie: (name: string, secret: string) => Promise<string | null | false>
  context: {
    returned?: unknown
    newSession?: { user: HookUser } | null
    session?: { user: HookUser } | null
    secret: string
    createAuthCookie: (name: string) => { name: string }
    internalAdapter: {
      findVerificationValue: (identifier: string) => Promise<{ value: string } | null>
    }
    options: AuthOptions
  }
}

export function clientInfo(
  source: Headers | Request | null | undefined,
  options: AuthOptions,
): { ip: string | null; userAgent: string | null } {
  if (!source) return { ip: null, userAgent: null }
  const headers = source instanceof Request ? source.headers : source
  return { ip: getIP(headers, options), userAgent: headers.get("user-agent") }
}

export async function recordSafely(entry: ActivityEntry) {
  try {
    await recordActivity(db, entry)
  } catch (error) {
    console.error(`[activity] ${entry.action} not recorded`, error)
  }
}

async function roleOf(user: HookUser): Promise<Role | null> {
  if (isRole(user.role)) return user.role
  const row = await db.user.findUnique({ where: { id: user.id }, select: { role: true } })
  return row?.role ?? null
}

/** The actor for a known account (its own role), or null if it no longer exists. */
export async function accountActor(user: HookUser): Promise<ActivityActorRef | null> {
  const role = await roleOf(user)
  return role ? { role, userId: user.id } : null
}

async function accountByEmail(email: unknown) {
  if (typeof email !== "string" || !email.trim()) return null
  return db.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { id: true },
  })
}

function errorCode(returned: unknown): string {
  if (!isAPIError(returned)) return "UNKNOWN"
  const body = (returned as { body?: { code?: unknown } }).body
  return typeof body?.code === "string" ? body.code : String(returned.status)
}

function bodyField(body: unknown, field: string): unknown {
  return body && typeof body === "object" ? (body as Record<string, unknown>)[field] : undefined
}

/** The account a two-factor sign-in is for, from its signed cookie (as Better Auth reads it). */
async function pendingTwoFactorUser(ctx: AuthAfterContext): Promise<string | null> {
  try {
    const cookie = ctx.context.createAuthCookie("two_factor")
    const identifier = await ctx.getSignedCookie(cookie.name, ctx.context.secret)
    if (!identifier) return null
    const verification = await ctx.context.internalAdapter.findVerificationValue(identifier)
    return verification?.value ?? null
  } catch {
    return null
  }
}

const TWO_FACTOR_PATHS = new Set(["/two-factor/verify-totp", "/two-factor/verify-backup-code"])

/** Runs after every Better Auth endpoint and records the ones that matter. */
export async function recordAuthEndpoint(ctx: AuthAfterContext): Promise<void> {
  const { path, context } = ctx
  const returned = context.returned
  const failed = isAPIError(returned)
  const info = clientInfo(ctx.headers ?? ctx.request, context.options)
  const hadSession = Boolean(
    ctx.headers && getSessionCookie(ctx.headers, { cookiePrefix: AUTH_COOKIE_PREFIX }),
  )

  if (path === "/sign-in/email") {
    const email = bodyField(ctx.body, "email")
    if (context.newSession) {
      const actor = await accountActor(context.newSession.user)
      if (actor)
        await recordSafely({ action: "SIGNED_IN", actor, details: { method: "password" }, ...info })
    } else if (failed) {
      const account = await accountByEmail(email)
      await recordSafely({
        action: "SIGN_IN_FAILED",
        actor: ANONYMOUS_ACTOR,
        userId: account?.id ?? null,
        details: {
          reason: errorCode(returned),
          email: typeof email === "string" ? maskEmail(email.trim().toLowerCase()) : null,
          knownAccount: Boolean(account),
        },
        ...info,
      })
    }
    // Otherwise the password was right and a two-factor code comes next.
    return
  }

  if (TWO_FACTOR_PATHS.has(path)) {
    const method = path.endsWith("backup-code") ? "backup code" : "authenticator app"
    if (context.newSession && !hadSession) {
      const actor = await accountActor(context.newSession.user)
      if (actor) {
        await recordSafely({
          action: "SIGNED_IN",
          actor,
          details: { method: "password", twoFactor: method },
          ...info,
        })
      }
    } else if (context.newSession && hadSession && path === "/two-factor/verify-totp") {
      // The first code from a new authenticator: two-factor is now on.
      const actor = await accountActor(context.newSession.user)
      if (actor) await recordSafely({ action: "TWO_FACTOR_ENABLED", actor, ...info })
    } else if (failed && !hadSession) {
      await recordSafely({
        action: "SIGN_IN_FAILED",
        actor: ANONYMOUS_ACTOR,
        userId: await pendingTwoFactorUser(ctx),
        details: { reason: errorCode(returned), step: `two-factor (${method})` },
        ...info,
      })
    }
    return
  }

  if (path === "/callback/:id" && context.newSession) {
    const actor = await accountActor(context.newSession.user)
    if (actor)
      await recordSafely({ action: "SIGNED_IN", actor, details: { method: "google" }, ...info })
    return
  }

  if ((path === "/two-factor/disable" || path === "/two-factor/generate-backup-codes") && !failed) {
    const user = context.session?.user ?? context.newSession?.user
    const actor = user ? await accountActor(user) : null
    if (actor) {
      await recordSafely({
        action: path === "/two-factor/disable" ? "TWO_FACTOR_DISABLED" : "BACKUP_CODES_REGENERATED",
        actor,
        ...info,
      })
    }
    return
  }

  if (path === "/request-password-reset" && !failed) {
    const redirectTo = bodyField(ctx.body, "redirectTo")
    // Class invites go through the same endpoint; the admin's invite is logged on its own.
    if (typeof redirectTo === "string" && redirectTo.includes("mode=invite")) return
    const email = bodyField(ctx.body, "email")
    const account = await accountByEmail(email)
    await recordSafely({
      action: "PASSWORD_RESET_REQUESTED",
      actor: ANONYMOUS_ACTOR,
      userId: account?.id ?? null,
      details: {
        email: typeof email === "string" ? maskEmail(email.trim().toLowerCase()) : null,
        knownAccount: Boolean(account),
      },
      ...info,
    })
  }
}
