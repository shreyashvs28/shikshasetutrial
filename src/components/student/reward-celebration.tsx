"use client"

import { type ReactNode, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { confettiBurst } from "@/components/motion/confetti"
import { cn } from "@/lib/utils"

import type { CelebrationMoment } from "./celebration-moments"

/** localStorage key: a JSON array of celebrated moment ids. `["*"]` turns celebrations off. */
export const CELEBRATED_STORAGE_KEY = "classrefer-celebrated"
/** Keep the list short; old ids no longer matter once their notification is read. */
const REMEMBER = 50
const GLOW_MS = 4000

function readCelebrated(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CELEBRATED_STORAGE_KEY) ?? "[]")
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

/**
 * The once-only celebration for a new reward: confetti thrown up from the progress card,
 * a glow around it and a toast that says what was earned. With reduced motion there's no
 * confetti, only the glow and the toast. Wrap the card that shows the reward.
 */
export function RewardCelebration({
  moments,
  children,
  className,
}: {
  moments: CelebrationMoment[]
  children: ReactNode
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [glowing, setGlowing] = useState(false)
  const ids = moments.map((moment) => moment.id).join(",")

  useEffect(() => {
    if (!ids) return
    const celebrated = readCelebrated()
    if (celebrated.includes("*")) return
    const fresh = moments.filter((moment) => !celebrated.includes(moment.id))
    const moment = fresh[0]
    if (!moment) return
    const element = ref.current
    if (!element) return
    let start: ReturnType<typeof setTimeout> | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const play = () => {
      // Remember every current moment, so two rewards at once celebrate once.
      try {
        localStorage.setItem(
          CELEBRATED_STORAGE_KEY,
          JSON.stringify([...readCelebrated(), ...fresh.map((item) => item.id)].slice(-REMEMBER)),
        )
      } catch {
        // Private mode or storage full: it may celebrate again next time. Harmless.
      }
      setGlowing(true)
      timer = setTimeout(() => setGlowing(false), GLOW_MS)
      toast.success(moment.title, { duration: 6000 })
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
      const rect = element.getBoundingClientRect()
      void confettiBurst({
        x: rect.left + rect.width / 2,
        y: rect.top + Math.min(rect.height, 120),
      })
    }
    // Celebrate once the card is on screen, after a beat (so the page and any page
    // transition have settled).
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        observer.disconnect()
        start = setTimeout(play, 450)
      },
      { threshold: 0.4 },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
      if (start) clearTimeout(start)
      if (timer) clearTimeout(timer)
    }
    // `ids` stands for `moments`: rerun only when the set of moments changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids])

  return (
    <div
      ref={ref}
      data-slot="reward-celebration"
      data-celebrating={glowing || undefined}
      className={cn(
        "rounded-xl transition-shadow duration-700 ease-out-quint",
        glowing &&
          "shadow-[0_0_0_3px_var(--brand),0_0_36px_6px_color-mix(in_oklch,var(--brand)_40%,transparent)]",
        className,
      )}
    >
      {children}
    </div>
  )
}
