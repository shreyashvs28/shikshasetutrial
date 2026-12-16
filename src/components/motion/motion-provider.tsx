"use client"

import { LazyMotion, MotionConfig } from "motion/react"
import { type ReactNode } from "react"

const loadFeatures = () => import("./features").then((module) => module.default)

/**
 * Loads only the DOM animation feature set (`m.*` components, gestures, in-view),
 * after the page has loaded, and honors the OS "reduce motion" setting for every
 * animation in the app. `strict` makes accidental use of the heavier `motion.*`
 * components an error.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  )
}
