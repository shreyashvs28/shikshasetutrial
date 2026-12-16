import type { Transition } from "motion/react"

/**
 * Motion presets. Keep animation short and tied to meaning (a state changed),
 * never decorative loops. Mirrors the CSS easing tokens in globals.css.
 */

type CubicBezier = [number, number, number, number]

export const easing = {
  outQuint: [0.22, 1, 0.36, 1] as CubicBezier,
  snappy: [0.2, 0, 0, 1] as CubicBezier,
}

export const transitions = {
  fast: { duration: 0.15, ease: easing.snappy },
  base: { duration: 0.28, ease: easing.outQuint },
  slow: { duration: 0.5, ease: easing.outQuint },
  spring: { type: "spring", stiffness: 420, damping: 34, mass: 0.8 },
} satisfies Record<string, Transition>
