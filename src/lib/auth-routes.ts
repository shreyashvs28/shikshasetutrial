/**
 * Where each role lives, and which paths belong to which role. Shared by proxy.ts
 * (optimistic redirects), the server guards and the post-sign-in redirect.
 * No server-only imports: proxy.ts runs outside the React Server Components layer.
 */
import type { Route } from "next"

export const ROLES = ["STUDENT", "CLASS", "ADMIN"] as const
export type Role = (typeof ROLES)[number]

export const ROLE_HOME = {
  STUDENT: "/student",
  CLASS: "/class",
  ADMIN: "/admin",
} as const satisfies Record<Role, string>

export const ROLE_LABEL: Record<Role, string> = {
  STUDENT: "Student",
  CLASS: "Class",
  ADMIN: "Admin",
}

/** Prefix of every auth cookie (`classrefer.session_token`, `classrefer.session_data`, ...). */
export const AUTH_COOKIE_PREFIX = "classrefer"

/**
 * Carries a referral code to sign-up: set for 30 days by a /r/CODE link, and for 10
 * minutes by the Google button (through the Google redirect). Not HttpOnly, because the
 * Google button replaces or clears it with whatever is in the form.
 */
export const REFERRAL_COOKIE = "cr_ref"
export const REFERRAL_COOKIE_MAX_AGE_SECONDS = 10 * 60

/**
 * First-party device identification for the referral fraud checks: a random ID, and a
 * few browser traits (screen, time zone, language). Set on the sign-up and sign-in
 * pages; the server stores only keyed hashes of them (src/server/fraud/devices.ts).
 */
export const DEVICE_ID_COOKIE = "cr_did"
export const DEVICE_TRAITS_COOKIE = "cr_dt"

/** Request header proxy.ts sets on role-area requests so guards know where to return to. */
export const PATHNAME_HEADER = "x-classrefer-pathname"

export const LOGIN_PATH = "/login"
export const TWO_FACTOR_PATH = "/login/two-factor"

/** Admins without an authenticator are sent here (the only admin page they can open). */
export const ADMIN_2FA_SETUP_PATH = "/admin/security"

/** Admin sessions older than this must sign in again (and pass 2FA again). */
export const ADMIN_SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000

/** Pages for signed-out visitors. Signed-in users are sent to their home instead. */
export const GUEST_ONLY_PATHS = ["/login", "/signup", "/forgot-password"] as const

/**
 * Server route that sends a signed-in user to the right place. It re-checks the
 * session in the database and clears cookies that no longer match a valid session.
 */
export const POST_SIGN_IN_PATH = "/auth/continue"

/** Reasons the login page can show after a forced sign-out (`/login?error=`). */
export const SIGN_IN_ERRORS = {
  expired: "Your session ended. Sign in again to continue.",
  admin_reauth: "Admin sessions last 8 hours. Sign in again to continue.",
  not_allowed: "This account can't open the admin area. Contact the ClassRefer team.",
  account_setup: "Your account isn't fully set up yet. Contact the ClassRefer team.",
  class_suspended: "Your class's ClassRefer account is suspended. Contact the ClassRefer team.",
  GOOGLE_STUDENTS_ONLY: "Class and admin accounts sign in with email and password.",
  google_failed: "Google sign-in didn't complete. Try again, or use email and password.",
} as const
export type SignInError = keyof typeof SIGN_IN_ERRORS

export function isSignInError(value: unknown): value is SignInError {
  return typeof value === "string" && Object.hasOwn(SIGN_IN_ERRORS, value)
}

/** `/login`, with an optional return path and reason. */
export function loginPath(options: { next?: string | null; error?: SignInError } = {}): Route {
  const params = new URLSearchParams()
  if (options.next) params.set("next", options.next)
  if (options.error) params.set("error", options.error)
  const query = params.toString()
  return (query ? `${LOGIN_PATH}?${query}` : LOGIN_PATH) as Route
}

/** `/auth/continue`, with an optional return path. */
export function continuePath(next?: string | null): Route {
  return (
    next ? `${POST_SIGN_IN_PATH}?${new URLSearchParams({ next })}` : POST_SIGN_IN_PATH
  ) as Route
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value)
}

/** The role whose area contains `pathname`, or null for public paths. */
export function roleForPath(pathname: string): Role | null {
  for (const role of ROLES) {
    const home = ROLE_HOME[role]
    if (pathname === home || pathname.startsWith(`${home}/`)) return role
  }
  return null
}

/** Public pages a sign-in may return to (e.g. the class a student was looking at). */
const PUBLIC_RETURN_PREFIX = "/classes"

function isPublicReturnPath(pathname: string): boolean {
  return pathname === PUBLIC_RETURN_PREFIX || pathname.startsWith(`${PUBLIC_RETURN_PREFIX}/`)
}

/**
 * A `next` value is kept only if it is a same-site path (not `//evil.com` or
 * `/\evil.com`) inside one of the role areas or the public catalog. Returns the
 * path + query, or null.
 */
export function sanitizeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return null
  try {
    const url = new URL(next, "http://localhost")
    if (url.origin !== "http://localhost") return null
    if (!roleForPath(url.pathname) && !isPublicReturnPath(url.pathname)) return null
    return `${url.pathname}${url.search}`
  } catch {
    return null
  }
}

/**
 * Where to send a signed-in user: `next` if it is in their own area or the public
 * catalog, else their home.
 */
export function safeNextPath(next: string | null | undefined, role: Role): Route {
  const path = sanitizeNextPath(next)
  const pathname = path?.split("?")[0] ?? ""
  const allowed = path !== null && (roleForPath(pathname) === role || isPublicReturnPath(pathname))
  return (allowed ? path : ROLE_HOME[role]) as Route
}
