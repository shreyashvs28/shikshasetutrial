"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"

/**
 * The scroll container around a table. When the table is wider than the screen, the
 * container becomes a focusable, labelled region so keyboard users can scroll it with
 * the arrow keys. While everything fits, it adds no extra tab stop.
 */
export function TableScroll({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [overflowing, setOverflowing] = useState(false)
  const [label, setLabel] = useState("Table")

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const caption = element.querySelector("caption")?.textContent?.trim()
    if (caption) setLabel(caption)
    const measure = () => setOverflowing(element.scrollWidth > element.clientWidth + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    const table = element.firstElementChild
    if (table) observer.observe(table)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={ref}
      data-slot="table-container"
      tabIndex={overflowing ? 0 : undefined}
      role={overflowing ? "region" : undefined}
      aria-label={overflowing ? `${label} (scrolls sideways)` : undefined}
      className={cn(
        "relative w-full scroll-fade-x overflow-x-auto outline-hidden scroll-fade-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      {children}
    </div>
  )
}
