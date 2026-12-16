"use client"

import { MonitorIcon, MoonIcon, SunIcon, type LucideIcon } from "lucide-react"
import { useId, useSyncExternalStore } from "react"

import { cn } from "@/lib/utils"

import { type ThemePreference } from "./theme-config"
import { useTheme } from "./theme-provider"

const OPTIONS: { value: ThemePreference; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
  { value: "system", label: "System", icon: MonitorIcon },
]

const noopSubscribe = () => () => {}

/**
 * Three-way theme switch built on native radio inputs, so arrow keys, focus and
 * screen-reader semantics come from the browser.
 */
export function ThemeToggle({
  className,
  size = "sm",
}: {
  className?: string
  /** `lg` gives each option a 40px tap area, for touch layouts like the mobile menu. */
  size?: "sm" | "lg"
}) {
  const segment = size === "lg" ? "size-10" : "size-7"
  const { theme, setTheme } = useTheme()
  const name = useId()
  // The stored preference is only known after hydration; avoid showing a wrong selection.
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  )
  const selectedIndex = OPTIONS.findIndex((option) => option.value === theme)

  return (
    <fieldset
      className={cn(
        "relative inline-flex rounded-full border border-border bg-muted/70 p-0.5",
        className,
      )}
    >
      <legend className="sr-only">Color theme</legend>
      <span
        aria-hidden
        className={cn(
          "absolute top-0.5 left-0.5 rounded-full bg-card shadow-sm ring-1 ring-border transition-[transform,opacity] duration-300 ease-out-quint",
          segment,
          hydrated ? "opacity-100" : "opacity-0",
        )}
        style={{ transform: `translateX(${selectedIndex * 100}%)` }}
      />
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <label
          key={value}
          title={label}
          className={cn(
            "relative z-10 grid cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
            segment,
          )}
        >
          <input
            type="radio"
            name={name}
            value={value}
            checked={hydrated && theme === value}
            onChange={() => setTheme(value)}
            className="sr-only"
          />
          <Icon className={size === "lg" ? "size-4" : "size-3.5"} aria-hidden />
          <span className="sr-only">{label}</span>
        </label>
      ))}
    </fieldset>
  )
}
