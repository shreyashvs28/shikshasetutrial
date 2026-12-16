import "server-only"

import { getSessionCookie } from "better-auth/cookies"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { cache } from "react"

import { env } from "@/env/server"
import {
  ADMIN_2FA_SETUP_PATH,
  ADMIN_SESSION_MAX_AGE_MS,
  AUTH_COOKIE_PREFIX,
  continuePath,
  isRole,
  loginPath,
  PATHNAME_HEADER,
  type Role,
  ROLE_HOME,
  type SignInError,
} from "@/lib/auth-routes"
import { db } from "@/server/db"

import { auth, type AuthSession } from "."
import { ensureStudentProfile } from "./student-profile"

/**
 * The current session, read from the database (never from the 5-minute cookie
 * cache), so a revoked session or a changed role takes effect immediately.
 * Memoized per request.
 */
export const getSession = cache(async (): Promise<AuthSession | null> => {
  return auth.api.getSession({
    headers: await headers(),
    query: { disableCookieCache: true },
  })
})

const getPartnerAccount = cache(async (partnerId: string) =>
  db.classPartner.findUnique({
    where: { id: partnerId },
    select: { id: true, name: true, slug: true, status: true, locality: true },
  }),
)

export type AccessDecision = { ok: true; role: Role } | { ok: false; reason: SignInError }

/**
 * Rules every session must pass on top of Better Auth's own checks. A failing
 * session is signed out by /auth/continue with `reason` shown on the login page.
 */
export async function checkAccess(session: AuthSession, now = Date.now()): Promise<AccessDecision> {
  const { user } = session
  const role = user.role
  if (!isRole(role)) return { ok: false, reason: "account_setup" }

  if (role === "ADMIN") {
    // The role alone is not enough: the email must also be on the ADMIN_EMAILS list.
    if (!env.ADMIN_EMAILS.includes(user.email.toLowerCase())) {
      return { ok: false, reason: "not_allowed" }
    }
    if (now - new Date(session.session.createdAt).getTime() > ADMIN_SESSION_MAX_AGE_MS) {
      return { ok: false, reason: "admin_reauth" }
    }
  }

  if (role === "CLASS") {
    const partner = user.partnerId ? await getPartnerAccount(user.partnerId) : null
    if (!partner) return { ok: false, reason: "account_setup" }
    if (partner.status === "SUSPENDED") return { ok: false, reason: "class_suspended" }
  }

  return { ok: true, role }
}

async function requestedPath(): Promise<string | null> {
  return (await headers()).get(PATHNAME_HEADER)
}

async function redirectToSignIn(): Promise<never> {
  const requestHeaders = await headers()
  const next = requestHeaders.get(PATHNAME_HEADER)
  // A cookie without a valid session (expired or revoked) must be cleared first,
  // otherwise proxy.ts would bounce /login straight back to the role area.
  const hasCookie = getSessionCookie(requestHeaders, { cookiePrefix: AUTH_COOKIE_PREFIX })
  redirect(hasCookie ? continuePath(next) : loginPath({ next }))
}

export type SignedInUser = AuthSession["user"] & { role: Role }
export type SignedIn = { session: AuthSession["session"]; user: SignedInUser }

type GuardOptions = {
  /** Only for the admin 2FA setup page: an admin without an authenticator may pass. */
  allowAdminWithoutTwoFactor?: boolean
}

/**
 * Any signed-in user who passes the access rules. Redirects to sign-in otherwise. An
 * admin without an authenticator app is sent to set one up, whatever they opened.
 */
export async function requireUser(options: GuardOptions = {}): Promise<SignedIn> {
  const current = await getSession()
  if (!current) return redirectToSignIn()

  const access = await checkAccess(current)
  // /auth/continue signs the user out and shows the reason on the login page.
  if (!access.ok) redirect(continuePath(await requestedPath()))
  if (
    access.role === "ADMIN" &&
    !current.user.twoFactorEnabled &&
    !options.allowAdminWithoutTwoFactor
  ) {
    redirect(ADMIN_2FA_SETUP_PATH)
  }

  return { session: current.session, user: { ...current.user, role: access.role } }
}

/** A signed-in user with `role`. Other roles are sent to their own home. */
export async function requireRole(role: Role, options: GuardOptions = {}): Promise<SignedIn> {
  const current = await requireUser(options)
  if (current.user.role !== role) redirect(ROLE_HOME[current.user.role])
  return current
}

/**
 * The signed-in user for JSON routes and other non-page reads: null unless the session
 * passes every rule a page would check, including an admin's authenticator app.
 */
export async function currentViewer(): Promise<{ userId: string; role: Role } | null> {
  const current = await getSession()
  if (!current) return null
  const access = await checkAccess(current)
  if (!access.ok) return null
  if (access.role === "ADMIN" && !current.user.twoFactorEnabled) return null
  return { userId: current.user.id, role: access.role }
}

/**
 * A student, with their profile (created here if sign-up didn't finish it). Memoized
 * per request, so a page whose sections stream separately checks once.
 */
export const requireStudent = cache(async () => {
  const current = await requireRole("STUDENT")
  const profile = await ensureStudentProfile({ id: current.user.id, name: current.user.name })
  return { ...current, profile }
})

/**
 * A member of a class (owner or staff), with the class they belong to. Memoized per
 * request. Class data access goes through src/server/class/scope.ts, which builds on this.
 */
export const requireClass = cache(async () => {
  const current = await requireRole("CLASS")
  // checkAccess has already confirmed this class exists and isn't suspended.
  const partner = await getPartnerAccount(current.user.partnerId!)
  if (!partner) redirect(continuePath(await requestedPath()))
  return { ...current, partner }
})

/**
 * An allowlisted admin with an authenticator app, signed in within the last 8 hours.
 * `allowWithoutTwoFactor` is only for the 2FA setup page itself.
 */
export async function requireAdmin(options: { allowWithoutTwoFactor?: boolean } = {}) {
  const current = await requireRole("ADMIN", {
    allowAdminWithoutTwoFactor: options.allowWithoutTwoFactor,
  })
  if (!current.user.twoFactorEnabled && !options.allowWithoutTwoFactor) {
    redirect(ADMIN_2FA_SETUP_PATH)
  }
  return current
}
