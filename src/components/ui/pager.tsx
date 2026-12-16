import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"

import { cn } from "@/lib/utils"

const LINK_CLASS =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-medium outline-hidden hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"

/** Previous / Page x of y / Next. Renders nothing for a single page. */
export function Pager({
  page,
  pages,
  href,
  className,
}: {
  page: number
  pages: number
  /** Builds the URL of a page. */
  href: (page: number) => Route
  className?: string
}) {
  if (pages <= 1) return null
  return (
    <nav aria-label="Pages" className={cn("flex items-center justify-between gap-4", className)}>
      {page > 1 ? (
        <Link href={href(page - 1)} rel="prev" className={LINK_CLASS}>
          <ArrowLeftIcon className="size-4" aria-hidden />
          Previous
        </Link>
      ) : (
        <span />
      )}
      <p className="text-sm text-muted-foreground">
        Page {Math.min(page, pages)} of {pages}
      </p>
      {page < pages ? (
        <Link href={href(page + 1)} rel="next" className={LINK_CLASS}>
          Next
          <ArrowRightIcon className="size-4" aria-hidden />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  )
}

/** `?page=` as a positive whole number (1 when missing or invalid). */
export function parsePage(value: string | null | undefined): number {
  const page = Number.parseInt(value ?? "", 10)
  return Number.isSafeInteger(page) && page >= 1 && page <= 10_000 ? page : 1
}
