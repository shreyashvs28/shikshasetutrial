"use client"

import { CalendarClockIcon } from "lucide-react"
import { type ReactNode, useId } from "react"

import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { formatINR, formatPercentFromBps } from "@/lib/format"

import { CALCULATOR_ID, useCourseSelection } from "./course-selection"

/**
 * Fee before and after the ClassRefer discount for the chosen course, plus the
 * monthly equivalent. The numbers come from the server (same rounding as the coupon);
 * nothing is recalculated here. `children` is the coupon button.
 */
export function FeeCalculator({
  discountBps,
  validityDays,
  children,
}: {
  discountBps: number
  validityDays: number
  children: ReactNode
}) {
  const { courses, selected, select } = useCourseSelection()
  const selectId = useId()
  const perMonthPaise = Math.round(selected.finalFeePaise / selected.durationMonths / 100) * 100
  const paidShare = Math.round((selected.finalFeePaise / selected.baseFeePaise) * 100)

  return (
    <section
      id={CALCULATOR_ID}
      tabIndex={-1}
      aria-labelledby={`${selectId}-title`}
      // Course cards move focus here; show where it landed when that came from the keyboard.
      className="rounded-2xl border border-border bg-card shadow-lg outline-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
    >
      <div className="border-b border-border p-5">
        <h2 id={`${selectId}-title`} className="text-base font-semibold tracking-tight">
          Fee calculator
        </h2>
        <div className="mt-4 grid gap-1.5">
          <Label htmlFor={selectId}>Course</Label>
          <NativeSelect
            id={selectId}
            value={selected.slug}
            onChange={(event) => select(event.target.value)}
          >
            {courses.map((course) => (
              <option key={course.slug} value={course.slug}>
                {course.title}
              </option>
            ))}
          </NativeSelect>
          <p className="text-xs text-muted-foreground">
            {selected.examLabel} · {selected.modeLabel} · {selected.durationMonths} months
          </p>
        </div>
      </div>

      {/* A steady live region with one short sentence, so a screen reader hears the new
          price once per change (the figures below are re-keyed and would be skipped). */}
      <p role="status" className="sr-only">
        {selected.title}: you pay {formatINR(selected.finalFeePaise)}, a{" "}
        {formatINR(selected.discountPaise)} discount on {formatINR(selected.baseFeePaise)}.
      </p>
      {/* Re-keyed per course so the figures fade in instead of silently swapping. */}
      <div key={selected.slug} className="grid animate-in gap-4 p-5 duration-300 fade-in">
        <dl className="grid gap-2.5 text-sm">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">Course fee</dt>
            <dd className="tabular-nums">{formatINR(selected.baseFeePaise)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">
              ClassRefer discount ({formatPercentFromBps(discountBps)})
            </dt>
            <dd className="font-medium text-success tabular-nums">
              −{formatINR(selected.discountPaise)}
            </dd>
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-border pt-3">
            <dt className="font-medium">You pay the class</dt>
            <dd className="font-display text-3xl font-semibold tracking-tight tabular-nums">
              {formatINR(selected.finalFeePaise)}
            </dd>
          </div>
        </dl>

        <div aria-hidden className="h-2 overflow-hidden rounded-full bg-success/20">
          <div
            className="h-full rounded-full bg-brand transition-[width] duration-500 ease-out-quint"
            style={{ width: `${paidShare}%` }}
          />
        </div>
        <p className="-mt-2 flex justify-between text-xs text-muted-foreground">
          <span>You pay {paidShare}%</span>
          <span className="font-medium text-success">
            You keep {formatINR(selected.discountPaise)}
          </span>
        </p>

        {selected.durationMonths > 1 ? (
          <p className="rounded-lg bg-muted/60 px-3 py-2.5 text-meta text-muted-foreground">
            About{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {formatINR(perMonthPaise)}
            </span>{" "}
            a month over {selected.durationMonths} months.
          </p>
        ) : null}
      </div>

      <div className="grid gap-3 border-t border-border p-5">
        {children}
        <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <CalendarClockIcon className="mt-px size-3.5 shrink-0" aria-hidden />
          Free. The coupon locks this fee for {validityDays} days. You pay the class directly.
        </p>
      </div>
    </section>
  )
}
