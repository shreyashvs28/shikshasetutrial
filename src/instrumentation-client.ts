import { reportClientError } from "@/lib/client-errors"

// Errors React's boundaries don't see: event handlers, timers, failed promises.
// Only errors from this site's own scripts; extensions and injected scripts are noise.
window.addEventListener("error", (event) => {
  if (!event.filename?.startsWith(window.location.origin)) return
  reportClientError(event.error ?? event.message, "window")
})

window.addEventListener("unhandledrejection", (event) => {
  reportClientError(event.reason, "unhandled-rejection")
})
