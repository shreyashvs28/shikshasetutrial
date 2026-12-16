import { getCookieCache, getSessionCookie } from "better-auth/cookies"
import { type NextRequest, NextResponse } from "next/server"

import {
  ADMIN_2FA_SETUP_PATH,
  AUTH_COOKIE_PREFIX,
  continuePath,
  isRole,
  loginPath,
  PATHNAME_HEADER,
  type Role,
  ROLE_HOME,
  roleForPath,
} from "@/lib/auth-routes"

/**
 * Optimistic routing only. It reads cookies, never the database, so it can be
 * wrong for up to 5 minutes (the cookie cache lifetime). Every page, route handler
 * and server action still checks the real session with the guards in
 * src/server/auth/session.ts.
 */

const COOKIE_CONFIG = {
  cookiePrefix: AUTH_COOKIE_PREFIX,
  secret: process.env.BETTER_AUTH_SECRET,
  // Must match how Better Auth names the cookies: `__Secure-` only on https.
  isSecure: process.env.BETTER_AUTH_URL?.startsWith("https://") ?? false,
}

type CachedUser = { role: Role; twoFactorEnabled: boolean }

/** Role and 2FA flag from the signed session cache cookie; null if missing or invalid. */
async function cachedUser(request: NextRequest): Promise<CachedUser | null> {
  try {
    const cache = await getCookieCache(request, COOKIE_CONFIG)
    const role: unknown = cache?.user.role
    if (!isRole(role)) return null
    return { role, twoFactorEnabled: cache?.user.twoFactorEnabled === true }
  } catch {
    return null
  }
}

function redirect(request: NextRequest, path: string) {
  return NextResponse.redirect(new URL(path, request.nextUrl))
}

/** A path with broken percent-encoding (e.g. "/r/%E0%A4%A") can't name any page. */
function isMalformed(pathname: string): boolean {
  try {
    decodeURIComponent(pathname)
    return false
  } catch {
    return true
  }
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  // Answered here, before route parameters are decoded (which would be a server error).
  if (isMalformed(pathname)) {
    return new NextResponse("Bad request", {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    })
  }
  // Share links and class pages are only matched for the check above.
  if (pathname.startsWith("/r/") || pathname.startsWith("/classes/")) return NextResponse.next()
  const hasSession = getSessionCookie(request, { cookiePrefix: AUTH_COOKIE_PREFIX }) !== null
  const areaRole = roleForPath(pathname)

  if (areaRole) {
    if (!hasSession) return redirect(request, loginPath({ next: `${pathname}${search}` }))

    const user = await cachedUser(request)
    if (user && user.role !== areaRole) return redirect(request, ROLE_HOME[user.role])
    if (user?.role === "ADMIN" && !user.twoFactorEnabled && pathname !== ADMIN_2FA_SETUP_PATH) {
      return redirect(request, ADMIN_2FA_SETUP_PATH)
    }

    // Tell the guards which page was requested, so a sign-in can return to it.
    const requestHeaders = new Headers(request.headers)
    requestHeaders.set(PATHNAME_HEADER, `${pathname}${search}`)
    return NextResponse.next({ request: { headers: requestHeaders } })
  }

  // Guest-only pages (/login, /signup, /forgot-password). /auth/continue checks the
  // session for real, and clears the cookies if it turns out to be invalid.
  if (hasSession && (await cachedUser(request))) {
    return redirect(request, continuePath(request.nextUrl.searchParams.get("next")))
  }
  return NextResponse.next()
}

export const config = {
  matcher: [
    "/student/:path*",
    "/class/:path*",
    "/admin/:path*",
    "/login",
    "/signup",
    "/forgot-password",
    "/r/:path*",
    "/classes/:path*",
  ],
}
