"use client"

import { useEffect, useState } from "react"

/**
 * Busy flag for a form that navigates away on success. If the browser later restores
 * the page from its back/forward cache, the flag is reset so the button isn't stuck
 * spinning.
 */
export function usePending() {
  const [pending, setPending] = useState(false)
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setPending(false)
    }
    window.addEventListener("pageshow", reset)
    return () => window.removeEventListener("pageshow", reset)
  }, [])
  return [pending, setPending] as const
}
