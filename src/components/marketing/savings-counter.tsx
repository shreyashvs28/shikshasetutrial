"use client"

import { type RefObject, useEffect, useRef, useState } from "react"

import { formatINR } from "@/lib/format"

export type SavingsStats = { savedPaise: number; admissions: number }

const REFRESH_MS = 60_000
const COUNT_UP_MS = 1600

// Small local helpers instead of the motion library, which this page doesn't
// otherwise need: an in-view flag and a requestAnimationFrame tween.
function useInView(ref: RefObject<HTMLElement | null>) {
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setInView(true)
          observer.disconnect()
        }
      },
      { threshold: 0.6 },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return inView
}

function animate(from: number, to: number, onUpdate: (value: number) => void) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    onUpdate(to)
    return () => {}
  }
  const start = performance.now()
  let frame = requestAnimationFrame(function tick(now) {
    const progress = Math.min(1, (now - start) / COUNT_UP_MS)
    const eased = 1 - Math.pow(1 - progress, 5) // ease-out-quint
    onUpdate(from + (to - from) * eased)
    if (progress < 1) frame = requestAnimationFrame(tick)
  })
  return () => cancelAnimationFrame(frame)
}

/**
 * Total students have saved, from the server-rendered value (so it's in the HTML for
 * crawlers and no-JS visitors). Counts up the first time it scrolls into view, then
 * polls /api/stats/savings every minute while the tab is visible.
 */
export function SavingsCounter({ initial, classes }: { initial: SavingsStats; classes: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref)
  const [stats, setStats] = useState(initial)
  const [shownPaise, setShownPaise] = useState(initial.savedPaise)
  const fromRef = useRef<number | null>(null)

  // Already on screen when the page loads: show the number as it is, without a
  // count-up that would briefly reset it to zero.
  useEffect(() => {
    const rect = ref.current?.getBoundingClientRect()
    if (rect && rect.top < window.innerHeight && rect.bottom > 0)
      fromRef.current = initial.savedPaise
  }, [initial.savedPaise])

  // Count up from zero the first time it's seen, then from the last value on updates.
  useEffect(() => {
    if (!inView) return
    const from = fromRef.current ?? 0
    fromRef.current = stats.savedPaise
    if (from === stats.savedPaise) return
    return animate(from, stats.savedPaise, (value) => setShownPaise(Math.round(value / 100) * 100))
  }, [inView, stats.savedPaise])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let cancelled = false
    async function refresh() {
      if (document.visibilityState === "visible") {
        try {
          const response = await fetch("/api/stats/savings", { cache: "no-store" })
          if (response.ok) {
            const next = (await response.json()) as SavingsStats
            if (!cancelled && Number.isInteger(next.savedPaise)) setStats(next)
          }
        } catch {
          // Offline or the server is restarting: keep the last value.
        }
      }
      if (!cancelled) timer = setTimeout(refresh, REFRESH_MS)
    }
    timer = setTimeout(refresh, REFRESH_MS)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [])

  return (
    <div ref={ref} className="grid gap-3">
      <p className="flex items-center gap-2 text-eyebrow font-medium text-success uppercase">
        <span aria-hidden className="relative flex size-2">
          <span className="absolute inset-0 animate-live rounded-full bg-success" />
          <span className="relative size-2 rounded-full bg-success" />
        </span>
        Live total
      </p>
      {/* The animated number is decorative; screen readers get the exact figure. */}
      {/* The final figure, invisible, holds the width so nothing shifts while counting. */}
      <p className="grid w-fit font-display text-display leading-none font-semibold tracking-tight tabular-nums [&>[aria-hidden]]:col-start-1 [&>[aria-hidden]]:row-start-1">
        <span aria-hidden className="invisible">
          {formatINR(stats.savedPaise)}
        </span>
        <span aria-hidden>{formatINR(shownPaise)}</span>
        <span className="sr-only">{formatINR(stats.savedPaise)}</span>
      </p>
      <p className="max-w-md text-base leading-relaxed text-muted-foreground">
        saved on fees by students who joined a class with a ClassRefer coupon, across{" "}
        <strong className="font-semibold text-foreground">
          {stats.admissions} admission{stats.admissions === 1 ? "" : "s"}
        </strong>{" "}
        at{" "}
        <strong className="font-semibold text-foreground">
          {classes} partner class{classes === 1 ? "" : "es"}
        </strong>
        .
      </p>
    </div>
  )
}
