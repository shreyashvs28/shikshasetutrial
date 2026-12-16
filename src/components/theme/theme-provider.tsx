"use client"

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react"

import {
  DARK_MEDIA_QUERY,
  THEME_STORAGE_KEY,
  type ResolvedTheme,
  type ThemePreference,
} from "./theme-config"

type ThemeContextValue = {
  /** What the user chose. */
  theme: ThemePreference
  /** What is actually applied after resolving "system". */
  resolvedTheme: ResolvedTheme
  setTheme: (theme: ThemePreference) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

const listeners = new Set<() => void>()

function readPreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    return stored === "light" || stored === "dark" ? stored : "system"
  } catch {
    return "system"
  }
}

function resolve(preference: ThemePreference): ResolvedTheme {
  if (preference !== "system") return preference
  return window.matchMedia(DARK_MEDIA_QUERY).matches ? "dark" : "light"
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  const media = window.matchMedia(DARK_MEDIA_QUERY)
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) onChange()
  }
  media.addEventListener("change", onChange)
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(onChange)
    media.removeEventListener("change", onChange)
    window.removeEventListener("storage", onStorage)
  }
}

// Snapshots are strings so React can compare them cheaply.
const getSnapshot = () => {
  const preference = readPreference()
  return `${preference}:${resolve(preference)}`
}
const getServerSnapshot = () => "system:light"

function applyTheme(theme: ResolvedTheme) {
  const root = document.documentElement
  const isDark = theme === "dark"
  if (root.classList.contains("dark") === isDark) return
  // Flip without animating every color transition on the page.
  root.classList.add("theme-switching")
  root.classList.toggle("dark", isDark)
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => root.classList.remove("theme-switching"))
  })
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const [theme, resolvedTheme] = snapshot.split(":") as [ThemePreference, ResolvedTheme]

  // Re-apply from the real source of truth on every change. This also restores
  // the class after React's dev-only Strict Mode remount resets <html> attributes.
  useLayoutEffect(() => {
    applyTheme(resolve(readPreference()))
  }, [snapshot])

  const setTheme = useCallback((next: ThemePreference) => {
    try {
      if (next === "system") window.localStorage.removeItem(THEME_STORAGE_KEY)
      else window.localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Storage can be unavailable (private mode). The choice still applies for this page view.
    }
    applyTheme(resolve(next))
    listeners.forEach((listener) => listener())
  }, [])

  const value = useMemo(
    () => ({ theme, resolvedTheme, setTheme }),
    [theme, resolvedTheme, setTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext)
  if (!context) throw new Error("useTheme must be used inside <ThemeProvider>")
  return context
}
