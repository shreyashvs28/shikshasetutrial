"use client"

import { useEffect } from "react"

import { THEME_STORAGE_KEY } from "@/components/theme/theme-config"
import { reportClientError } from "@/lib/client-errors"

import { fontVariables } from "./fonts"
import "./globals.css"

/** Last-resort boundary for errors in the root layout. Renders its own document. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
    reportClientError(error, "global-boundary")
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
      const dark =
        stored === "dark" ||
        (stored !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches)
      document.documentElement.classList.toggle("dark", dark)
    } catch {
      // Ignore: falls back to the light theme.
    }
  }, [error])

  return (
    <html lang="en-IN" className={fontVariables}>
      <body className="grid min-h-dvh place-items-center bg-background p-6 font-sans text-foreground">
        <title>Something went wrong</title>
        <main className="flex max-w-sm flex-col items-center gap-4 text-center">
          <h1 className="font-display text-heading font-medium text-balance">
            Something went wrong
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            The app hit an unexpected error. Reload to try again.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  )
}
