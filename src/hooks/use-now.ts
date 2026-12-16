"use client"

import { useSyncExternalStore } from "react"

/**
 * The current time, ticking once a second. One shared timer serves every component
 * using it, and it stops when the last one unmounts.
 */
const listeners = new Set<() => void>()
let now = 0
let timer: ReturnType<typeof setInterval> | undefined

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!timer) {
    now = Date.now()
    timer = setInterval(() => {
      now = Date.now()
      for (const notify of listeners) notify()
    }, 1000)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      clearInterval(timer)
      timer = undefined
    }
  }
}

function getSnapshot() {
  if (!now) now = Date.now()
  return now
}

/**
 * Milliseconds since the epoch, updated every second. During server rendering and
 * hydration it returns `serverNow` (the time the server rendered), so the first client
 * render matches the HTML; the live clock takes over right after.
 */
export function useNow(serverNow: number): number {
  return useSyncExternalStore(subscribe, getSnapshot, () => serverNow)
}
