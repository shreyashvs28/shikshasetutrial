"use client"

import { type ReactNode, useEffect, useRef } from "react"

import { cn } from "@/lib/utils"

/** Largest tilt, in degrees, when the pointer is at the edge of the area. */
const MAX_TILT = 7

/**
 * Tracks the pointer over the hero illustration and exposes it as two CSS variables,
 * --tilt-x and --tilt-y (each -1 to 1), which the coupon layers use to tilt and shift.
 * Only for a mouse or trackpad, and never with reduced motion. Writes the variables
 * directly (no React state), once per frame at most.
 */
export function HeroTilt({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const allowed = window.matchMedia("(pointer: fine) and (prefers-reduced-motion: no-preference)")
    let frame = 0
    let rect: DOMRect | null = null

    const set = (x: number, y: number) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        element.style.setProperty("--tilt-x", x.toFixed(3))
        element.style.setProperty("--tilt-y", y.toFixed(3))
      })
    }
    const onEnter = () => {
      rect = element.getBoundingClientRect()
    }
    const onMove = (event: PointerEvent) => {
      if (!allowed.matches || event.pointerType !== "mouse") return
      rect ??= element.getBoundingClientRect()
      const x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      const y = ((event.clientY - rect.top) / rect.height) * 2 - 1
      set(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)))
    }
    const onLeave = () => {
      rect = null
      set(0, 0)
    }

    element.addEventListener("pointerenter", onEnter)
    element.addEventListener("pointermove", onMove)
    element.addEventListener("pointerleave", onLeave)
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener("pointerenter", onEnter)
      element.removeEventListener("pointermove", onMove)
      element.removeEventListener("pointerleave", onLeave)
    }
  }, [])

  return (
    <div
      ref={ref}
      aria-hidden
      className={cn("[--tilt-x:0] [--tilt-y:0]", className)}
      style={{ ["--tilt-max" as string]: `${MAX_TILT}deg` }}
    >
      {children}
    </div>
  )
}
