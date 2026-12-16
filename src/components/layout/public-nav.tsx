"use client"

import type { Route } from "next"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { NAV_FORWARD } from "@/components/motion/transitions"
import { cn } from "@/lib/utils"

export const PUBLIC_NAV: { href: Route; label: string }[] = [
  { href: "/classes", label: "Classes" },
  { href: "/#how-it-works" as Route, label: "How it works" },
  { href: "/#refer" as Route, label: "Refer a friend" },
  { href: "/#faq" as Route, label: "FAQ" },
]

/** True when `href` is the page being shown (hash links never count as the current page). */
export function useIsCurrent() {
  const pathname = usePathname()
  return (href: string) =>
    !href.includes("#") && (pathname === href || pathname.startsWith(`${href}/`))
}

/** The desktop row of public links. Marks the current section with aria-current. */
export function PublicNav() {
  const isCurrent = useIsCurrent()
  return (
    <nav aria-label="Main" className="hidden md:block">
      <ul className="flex items-center gap-1">
        {PUBLIC_NAV.map((item) => {
          const current = isCurrent(item.href)
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                transitionTypes={NAV_FORWARD}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "inline-flex h-10 items-center rounded-lg px-3 text-sm font-medium outline-hidden transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                  current ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
