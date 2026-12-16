import { headers } from "next/headers"
import { type NextRequest, NextResponse } from "next/server"

import { ADMIN_2FA_SETUP_PATH, loginPath, safeNextPath, sanitizeNextPath } from "@/lib/auth-routes"
import { auth } from "@/server/auth"
import { checkAccess, getSession } from "@/server/auth/session"

/**
 * Every sign-in ends here (and so does any page that finds a stale session cookie).
 * It re-reads the session from the database, applies the access rules, and sends
 * the user to the right place. Sessions that fail the rules are signed out here,
 * because pages can't clear cookies while rendering.
 */
export async function GET(request: NextRequest) {
  const next = sanitizeNextPath(request.nextUrl.searchParams.get("next"))
  const session = await getSession()

  if (!session) return signOutAndRedirect(request, loginPath({ next }))

  const access = await checkAccess(session)
  if (!access.ok) {
    return signOutAndRedirect(
      request,
      // Keep `next` for a plain re-login; drop it when the account itself is the problem.
      loginPath(
        access.reason === "admin_reauth"
          ? { next, error: access.reason }
          : { error: access.reason },
      ),
    )
  }

  if (access.role === "ADMIN" && !session.user.twoFactorEnabled) {
    return redirectTo(request, ADMIN_2FA_SETUP_PATH)
  }
  return redirectTo(request, safeNextPath(next, access.role))
}

function redirectTo(request: NextRequest, path: string) {
  const response = NextResponse.redirect(new URL(path, request.nextUrl), 303)
  response.headers.set("Cache-Control", "no-store")
  return response
}

async function signOutAndRedirect(request: NextRequest, path: string) {
  // Deletes the session row (if any) and clears every auth cookie. The nextCookies
  // plugin copies the cookie deletions onto this response.
  await auth.api.signOut({ headers: await headers() })
  return redirectTo(request, path)
}
