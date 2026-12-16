import type { Route } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { NAV_TAB, navPillStyle } from "@/components/motion/transitions"
import { cn } from "@/lib/utils"

/** Segmented tabs that are links (the choice lives in the URL). Scrolls on narrow screens. */
export function LinkTabs({
  label,
  items,
  className,
}: {
  /** Names the group for screen readers, e.g. "Payout status". */
  label: string
  items: { href: Route; label: ReactNode; count?: number; current: boolean }[]
  className?: string
}) {
  const pillName = `tabs-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`
  return (
    <nav
      aria-label={label}
      className={cn("-mx-1 [scrollbar-width:none] overflow-x-auto", className)}
    >
      <ul className="mx-1 flex w-max gap-1 rounded-lg bg-muted p-1">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              transitionTypes={NAV_TAB}
              aria-current={item.current ? "page" : undefined}
              style={item.current ? navPillStyle(pillName) : undefined}
              className={cn(
                "touch-target relative inline-flex h-9 items-center gap-2 rounded-md px-3 text-sm font-medium whitespace-nowrap outline-hidden transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                item.current
                  ? "bg-card text-foreground shadow-xs ring-1 ring-border"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
              {item.count !== undefined ? (
                <span className="text-xs text-muted-foreground tabular-nums">{item.count}</span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export { BackLink } from "@/components/layout/back-link"

/** Label/value pairs in two columns. */
export function DetailList({
  items,
  className,
}: {
  items: { label: string; value: ReactNode; wide?: boolean }[]
  className?: string
}) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2", className)}>
      {items.map((item) => (
        <div key={item.label} className={cn("min-w-0", item.wide && "sm:col-span-2")}>
          <dt className="text-meta text-muted-foreground">{item.label}</dt>
          <dd className="mt-1 text-sm break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export const linkClass =
  "rounded-sm font-medium text-brand-ink underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
