import { NextResponse } from "next/server"

import { REFERRAL_COOKIE } from "@/lib/auth-routes"
import { REFERRAL_LINK_DAYS } from "@/lib/referrals"
import { normalizeReferralCode } from "@/lib/validation/auth"
import { referralCodeExists } from "@/server/auth/student-profile"
import { consumeClientLimit } from "@/server/client-limit"

/**
 * Code lookups per visitor. Opening share links is rare; trying codes to find which ones
 * exist (and the first names they start with) is not.
 */
const LOOKUP_LIMITS = [
  { windowSeconds: 60, max: 20 },
  { windowSeconds: 24 * 60 * 60, max: 200 },
] as const

function decoded(raw: string): string | null {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

/**
 * A student's share link, /r/AARAV7K2Q. Keeps the code in a cookie for 30 days, so a
 * friend who browses classes before signing up is still attributed, then opens sign-up
 * with the code filled in. A code typed on the form wins over the cookie. Unknown codes,
 * malformed links and visitors over the lookup limit just open sign-up.
 */
export async function GET(request: Request, context: RouteContext<"/r/[code]">) {
  const { code: raw } = await context.params
  const code = normalizeReferralCode(decoded(raw))
  const known =
    code !== null &&
    (await consumeClientLimit("referral-link", LOOKUP_LIMITS)).allowed &&
    (await referralCodeExists(code))

  const target = new URL(known ? `/signup?ref=${code}` : "/signup", request.url)
  const response = NextResponse.redirect(target, 307)
  response.headers.set("Cache-Control", "no-store")
  response.headers.set("Referrer-Policy", "no-referrer")
  if (known && code) {
    response.cookies.set(REFERRAL_COOKIE, code, {
      path: "/",
      maxAge: REFERRAL_LINK_DAYS * 24 * 60 * 60,
      sameSite: "lax",
      secure: target.protocol === "https:",
      // Not HttpOnly: the Google sign-up button replaces it with what's in the form.
      httpOnly: false,
    })
  }
  return response
}
