"use server"

import { headers } from "next/headers"

import { logActivity } from "@/server/activity"
import { db } from "@/server/db"

import { auth } from "."
import { accountActor } from "./activity"
import { getSession } from "./session"

/**
 * Ends the current session: deletes the session row and clears the auth cookies.
 * The caller then does a full page load of /login, so no signed-in page stays in
 * the client router's cache (pressing Back can't show it again).
 */
export async function signOutAction(): Promise<void> {
  const current = await getSession()
  if (current) {
    const actor = await accountActor(current.user)
    if (actor) {
      try {
        await logActivity(db, { action: "SIGNED_OUT", actor })
      } catch (error) {
        console.error("[activity] SIGNED_OUT not recorded", error)
      }
    }
  }
  await auth.api.signOut({ headers: await headers() })
}
