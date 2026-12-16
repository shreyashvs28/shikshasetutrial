import "server-only"

import { currentViewer } from "@/server/auth/session"

/**
 * The signed-in user for the notification JSON routes, or null. Same rules as the page
 * guards (a suspended class's staff, an admin off the allowlist, or an admin without an
 * authenticator app get nothing), but without redirects: the bell just stops updating.
 */
export const notificationViewer = currentViewer

export const NO_STORE = { "Cache-Control": "no-store" }
