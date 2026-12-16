"use client"

import type { Route } from "next"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { type ReactNode, Suspense } from "react"

import { NAV_FORWARD, navPillStyle } from "@/components/motion/transitions"
import { cn } from "@/lib/utils"

export type NavItem = {
  href: Route
  label: string
  /** Match only the exact path (for an area's overview page). */
  exact?: boolean
  /** Shown after the label, e.g. an unread count streamed from the server. */
  badge?: ReactNode
  /** Class area: shown only to the class's owners (see AppShell). */
  ownerOnly?: boolean
}

function isActive(pathname: string | null, item: NavItem) {
  if (!pathname) return false
  return item.exact
    ? pathname === item.href
    : pathname === item.href || pathname.startsWith(`${item.href}/`)
}

type NavProps = {
  items: NavItem[]
  className?: string
  /** "vertical": a side menu (the admin area on wide screens). */
  orientation?: "horizontal" | "vertical"
  /** View transition name of the active item, unique per menu on screen (see transitions.ts). */
  pillName?: string
}

function NavList({
  items,
  pathname,
  className,
  orientation = "horizontal",
  pillName = "nav-pill",
}: NavProps & { pathname: string | null }) {
  const vertical = orientation === "vertical"
  return (
    <nav aria-label="Sections" className={cn("min-w-0", className)}>
      <ul
        className={cn(
          vertical ? "grid gap-0.5" : "flex [scrollbar-width:none] gap-1 overflow-x-auto",
        )}
      >
        {items.map((item) => {
          const active = isActive(pathname, item)
          return (
            <li key={item.href} className={vertical ? undefined : "shrink-0"}>
              <Link
                href={item.href}
                transitionTypes={NAV_FORWARD}
                aria-current={active ? "page" : undefined}
                style={active ? navPillStyle(pillName) : undefined}
                className={cn(
                  "touch-target relative items-center rounded-lg px-3 text-sm font-medium outline-hidden transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                  vertical ? "flex h-9 w-full justify-between" : "inline-flex h-9",
                  active
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                {item.label}
                {item.badge}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function ActiveNav(props: NavProps) {
  return <NavList {...props} pathname={usePathname()} />
}

/**
 * Section tabs for a role area. Scrolls sideways on narrow screens. On dynamic
 * routes the current path is only known at request time, so the prerendered shell
 * shows the same links without a highlighted tab.
 */
export function AppNav(props: NavProps) {
  return (
    <Suspense fallback={<NavList {...props} pathname={null} />}>
      <ActiveNav {...props} />
    </Suspense>
  )
}
