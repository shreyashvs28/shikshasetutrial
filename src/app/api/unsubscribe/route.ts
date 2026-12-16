import { connection } from "next/server"

import { applyUnsubscribe } from "@/server/notifications/opt-out"
import { readUnsubscribeToken } from "@/server/notifications/unsubscribe"

const NO_STORE = { "Cache-Control": "no-store" }

/**
 * One-click unsubscribe (RFC 8058). Mail apps POST here, with
 * `List-Unsubscribe=One-Click` in the body, when someone presses their own
 * "Unsubscribe" button. The link's token is the only proof needed, so there's no sign-in
 * and no CSRF check: the request comes from the mail provider, not a browser session.
 */
export async function POST(request: Request) {
  await connection()
  const scope = readUnsubscribeToken(new URL(request.url).searchParams.get("t"))
  if (!scope)
    return new Response("This unsubscribe link isn't valid.", { status: 400, headers: NO_STORE })
  const done = await applyUnsubscribe(scope, { all: false, via: "one-click" })
  if (!done) return new Response("Unknown account.", { status: 404, headers: NO_STORE })
  return new Response("Unsubscribed.", { headers: NO_STORE })
}

/** A browser that opens the header link gets the page with buttons (nothing changes on GET). */
export async function GET(request: Request) {
  await connection()
  const url = new URL(request.url)
  const target = new URL("/unsubscribe", url)
  const token = url.searchParams.get("t")
  if (token) target.searchParams.set("t", token)
  return Response.redirect(target, 303)
}
