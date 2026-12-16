"use client"

import { type ReactNode, ViewTransition } from "react"

/**
 * Wraps the page area of a layout (inside the sticky header, which stays put). On a typed
 * navigation (see transitions.ts) the new page fades in with a short rise; everything else
 * (form submits, refreshes, browser back/forward, streamed sections) updates without
 * animation. The CSS is in globals.css; with reduced motion the swap is instant.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      update={{
        "nav-forward": "page-forward",
        "nav-back": "page-back",
        "nav-tab": "page-fade",
        default: "none",
      }}
      default="none"
    >
      {/* One box for the browser to snapshot, whatever the page renders. */}
      <div data-slot="page-transition">{children}</div>
    </ViewTransition>
  )
}
