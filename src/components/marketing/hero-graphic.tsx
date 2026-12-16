import { BadgeCheckIcon, CheckIcon, SparklesIcon } from "lucide-react"

import { formatINR, formatPercentFromBps } from "@/lib/format"
import { cn } from "@/lib/utils"

import { HeroTilt } from "./hero-tilt"

export type HeroSample = {
  className: string
  locality: string
  courseTitle: string
  baseFeePaise: number
  discountBps: number
  discountPaise: number
  finalFeePaise: number
  validityDays: number
}

/**
 * Decorative hero illustration: a drifting gradient mesh behind a floating coupon
 * built from real catalog numbers. CSS only, plus a small pointer tracker (HeroTilt)
 * that tilts the coupon toward the mouse. The layers arrive one after another. Hidden
 * from assistive tech; the same facts are in the copy next to it.
 */
export function HeroGraphic({ sample, className }: { sample: HeroSample; className?: string }) {
  return (
    <HeroTilt
      className={cn("relative isolate mx-auto aspect-[6/5] w-full max-w-[34rem]", className)}
    >
      {/* Gradient mesh */}
      <div className="absolute inset-[-8%] -z-10 overflow-hidden rounded-[3rem] [mask-image:radial-gradient(closest-side,black_55%,transparent)]">
        <div className="absolute top-[8%] left-[6%] size-[58%] animate-mesh-a rounded-full bg-brand/45 blur-3xl dark:bg-brand/28" />
        <div className="absolute right-[2%] bottom-[6%] size-[52%] animate-mesh-b rounded-full bg-[oklch(0.78_0.13_30)]/35 blur-3xl dark:bg-[oklch(0.6_0.15_30)]/25" />
        <div className="absolute top-[30%] right-[18%] size-[40%] animate-mesh-c rounded-full bg-info/20 blur-3xl dark:bg-info/15" />
      </div>

      {/* Dotted grid for texture */}
      <div className="absolute inset-[6%] -z-10 bg-[radial-gradient(circle,var(--color-border)_1px,transparent_1.5px)] [mask-image:radial-gradient(closest-side,black,transparent)] [background-size:18px_18px] opacity-70" />

      {/* Back ticket */}
      <div className="absolute top-[8%] right-[4%] w-[62%] [translate:calc(var(--tilt-x)*-10px)_calc(var(--tilt-y)*-8px)] rotate-[7deg] animate-in rounded-2xl border border-border bg-card/80 p-4 shadow-md backdrop-blur-sm transition-[translate] delay-150 duration-700 ease-out-quint fill-mode-both fade-in slide-in-from-bottom-4">
        <div className="h-2.5 w-24 rounded-full bg-muted" />
        <div className="mt-3 h-2 w-36 rounded-full bg-muted" />
        <div className="mt-6 flex items-end justify-between">
          <div className="h-5 w-20 rounded-md bg-muted" />
          <div className="h-3 w-16 rounded-full bg-muted" />
        </div>
      </div>

      {/* Front ticket */}
      <div className="absolute top-[22%] left-[2%] w-[80%] animate-ticket-float">
        <div className="[transform:perspective(900px)_rotateX(calc(var(--tilt-y)*var(--tilt-max)*-1))_rotateY(calc(var(--tilt-x)*var(--tilt-max)))] transition-transform duration-500 ease-out-quint">
          <div className="-rotate-[4deg] animate-in overflow-hidden rounded-2xl border border-brand/35 bg-card shadow-xl delay-300 duration-700 ease-out-quint fill-mode-both fade-in slide-in-from-bottom-6">
            <div className="h-1.5 bg-brand" />
            <div className="flex items-start justify-between gap-3 p-5">
              <div className="min-w-0">
                <p className="flex items-center gap-1 truncate text-xs font-medium tracking-[0.08em] text-muted-foreground uppercase">
                  {sample.className} · {sample.locality}
                  <BadgeCheckIcon className="size-3.5 shrink-0 text-success" />
                </p>
                <p className="mt-1.5 line-clamp-2 text-[0.9375rem] leading-snug font-semibold tracking-tight">
                  {sample.courseTitle}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-brand/14 px-2.5 py-1 text-xs font-semibold text-brand-ink ring-1 ring-brand/25 ring-inset">
                {formatPercentFromBps(sample.discountBps)} off
              </span>
            </div>
            <div className="relative mx-5 border-t border-dashed border-border">
              <span className="absolute -top-2.5 -left-7.5 size-5 rounded-full border border-border bg-background" />
              <span className="absolute -top-2.5 -right-7.5 size-5 rounded-full border border-border bg-background" />
            </div>
            <div className="flex items-end justify-between gap-4 p-5">
              <div>
                <p className="relative w-fit text-xs text-muted-foreground tabular-nums">
                  {formatINR(sample.baseFeePaise)}
                  <span className="absolute inset-x-0 top-1/2 h-px animate-strike bg-muted-foreground" />
                </p>
                <p className="font-display text-3xl font-semibold tracking-tight tabular-nums">
                  {formatINR(sample.finalFeePaise)}
                </p>
              </div>
              <div className="text-right">
                <p className="relative overflow-hidden rounded-md bg-muted px-2 py-1 font-mono text-xs font-medium tracking-wider">
                  CR-7KQ4M-9XT2B
                  <span className="absolute inset-0 -translate-x-full animate-shimmer bg-linear-to-r from-transparent via-foreground/8 to-transparent" />
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Valid {sample.validityDays} days
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Floating status chips */}
      <div className="absolute right-[3%] bottom-[16%] flex animate-chip items-center gap-2 rounded-full border border-border bg-card px-3 py-2 text-xs font-medium shadow-lg [animation-delay:900ms]">
        <span className="grid size-5 place-items-center rounded-full bg-success/15 text-success">
          <CheckIcon className="size-3" />
        </span>
        Coupon applied at the desk
      </div>
      <div className="absolute bottom-[2%] left-[14%] flex animate-chip items-center gap-2 rounded-full border border-brand/30 bg-card px-3 py-2 text-xs font-medium shadow-lg [animation-delay:1300ms]">
        <SparklesIcon className="size-3.5 text-brand-ink" />
        You save {formatINR(sample.discountPaise)}
      </div>
    </HeroTilt>
  )
}
