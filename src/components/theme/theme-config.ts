export const THEME_STORAGE_KEY = "classrefer-theme"

export const THEME_PREFERENCES = ["light", "dark", "system"] as const

export type ThemePreference = (typeof THEME_PREFERENCES)[number]
export type ResolvedTheme = "light" | "dark"

export const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)"
