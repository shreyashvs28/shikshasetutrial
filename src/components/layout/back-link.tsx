import { ArrowLeftIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

/**
 * "← All leads" above a page title. Sits a fixed distance above the title in any page
 * wrapper (globals.css, [data-slot="back-link"]), with a 40px tall tap area. Navigating
 * with it plays the "back" page transition.
 */
export function BackLink({ href, children }: { href: Route; children: ReactNode }) {
  return (
    <Link
      href={href}
      data-slot="back-link"
      transitionTypes={["nav-back"]}
      className="group/back inline-flex min-h-10 w-fit items-center gap-1.5 rounded-md text-sm text-muted-foreground outline-hidden hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
    >
      <ArrowLeftIcon
        className="size-4 transition-transform duration-200 ease-out-quint group-hover/back:-translate-x-0.5"
        aria-hidden
      />
      {children}
    </Link>
  )
}
