"use client"

import { CheckIcon, MinusIcon, XIcon } from "lucide-react"
import { m } from "motion/react"
import { type ReactNode } from "react"

import { transitions } from "@/lib/motion"
import { cn } from "@/lib/utils"

export type StepperStep = {
  id: string
  label: string
  description?: ReactNode
}

export type StepperHalt = {
  label: string
  description?: ReactNode
  tone?: "danger" | "neutral"
}

type StepState = "complete" | "current" | "halted" | "upcoming"

type StepperProps = {
  steps: readonly StepperStep[]
  /**
   * Index of the step in progress. Earlier steps are complete.
   * Use `steps.length` when every step is complete.
   */
  current: number
  /** The journey stopped at `current` (e.g. rejected or expired). */
  halted?: StepperHalt
  /** "responsive" stacks vertically on small screens and runs horizontally from `sm` up. */
  orientation?: "horizontal" | "vertical" | "responsive"
  className?: string
  "aria-label"?: string
}

const SR_STATE: Record<StepState, string> = {
  complete: "Completed",
  current: "Current step",
  halted: "Stopped",
  upcoming: "Not started",
}

const layout = {
  vertical: {
    list: "flex-col",
    item: "flex-row gap-3 pb-7 last:pb-0",
    connector:
      "top-[calc(var(--marker)+0.375rem)] bottom-1.5 left-[calc(var(--marker)/2-1px)] w-0.5",
    text: "pt-1.5",
  },
  horizontal: {
    list: "flex-row",
    item: "flex-1 flex-col gap-3 last:flex-none",
    connector: "top-[calc(var(--marker)/2-1px)] right-2 left-[calc(var(--marker)+0.5rem)] h-0.5",
    text: "pr-4",
  },
  responsive: {
    list: "flex-col sm:flex-row",
    item: "flex-row gap-3 pb-7 last:pb-0 sm:flex-1 sm:flex-col sm:pb-0 sm:last:flex-none",
    connector:
      "top-[calc(var(--marker)+0.375rem)] bottom-1.5 left-[calc(var(--marker)/2-1px)] w-0.5 sm:top-[calc(var(--marker)/2-1px)] sm:right-2 sm:bottom-auto sm:left-[calc(var(--marker)+0.5rem)] sm:h-0.5 sm:w-auto",
    text: "pt-1.5 sm:pt-0 sm:pr-4",
  },
} as const

const HALT_TONE = {
  danger: {
    marker: "bg-destructive/12 text-destructive ring-1 ring-destructive/25",
    label: "text-destructive",
  },
  neutral: {
    marker: "bg-muted text-muted-foreground ring-1 ring-border",
    label: "text-muted-foreground",
  },
} as const

function stateOf(index: number, current: number, halted: boolean): StepState {
  if (index < current) return "complete"
  if (index === current) return halted ? "halted" : "current"
  return "upcoming"
}

function Marker({
  state,
  index,
  haltTone,
}: {
  state: StepState
  index: number
  haltTone: keyof typeof HALT_TONE
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative z-10 grid size-(--marker) shrink-0 place-items-center rounded-full text-xs font-semibold transition-[background-color,color,box-shadow] duration-300",
        state === "complete" && "bg-primary text-primary-foreground",
        state === "current" && "bg-card text-brand-ink ring-2 ring-brand",
        state === "upcoming" && "bg-card text-muted-foreground ring-1 ring-input",
        state === "halted" && HALT_TONE[haltTone].marker,
      )}
    >
      {state === "complete" ? (
        <CheckIcon className="size-4" strokeWidth={2.5} />
      ) : state === "halted" ? (
        haltTone === "danger" ? (
          <XIcon className="size-4" strokeWidth={2.5} />
        ) : (
          <MinusIcon className="size-4" strokeWidth={2.5} />
        )
      ) : state === "current" ? (
        <span className="relative flex size-2">
          <span className="absolute inset-0 animate-live rounded-full bg-brand" />
          <span className="relative size-2 rounded-full bg-brand" />
        </span>
      ) : (
        index + 1
      )}
    </span>
  )
}

/**
 * Ordered progress indicator. Connectors fill when a step completes; the
 * animation only runs on change (never on first render), so server-rendered
 * HTML already shows the final state.
 */
function Stepper({
  steps,
  current,
  halted,
  orientation = "responsive",
  className,
  "aria-label": ariaLabel = "Progress",
}: StepperProps) {
  const styles = layout[orientation]
  const haltTone = halted?.tone ?? "danger"

  return (
    <ol
      aria-label={ariaLabel}
      data-slot="stepper"
      className={cn("flex [--marker:2rem]", styles.list, className)}
    >
      {steps.map((step, index) => {
        const state = stateOf(index, current, Boolean(halted))
        const isLast = index === steps.length - 1
        const label = state === "halted" && halted ? halted.label : step.label
        const description = state === "halted" && halted ? halted.description : step.description
        const dimmed = state === "upcoming" && halted

        return (
          <li
            key={step.id}
            aria-current={state === "current" ? "step" : undefined}
            className={cn("relative flex min-w-0", styles.item, dimmed && "opacity-45")}
          >
            {!isLast ? (
              <span
                aria-hidden
                className={cn("absolute overflow-hidden rounded-full bg-border", styles.connector)}
              >
                <m.span
                  className="absolute inset-0 origin-top-left rounded-full bg-primary"
                  initial={false}
                  animate={{ scale: index < current ? 1 : 0 }}
                  transition={{ ...transitions.slow, delay: index < current ? index * 0.08 : 0 }}
                />
              </span>
            ) : null}

            <Marker state={state} index={index} haltTone={haltTone} />

            <div className={cn("min-w-0", styles.text)}>
              <p
                className={cn(
                  "text-sm leading-tight font-medium",
                  state === "upcoming" ? "text-muted-foreground" : "text-foreground",
                  state === "halted" && HALT_TONE[haltTone].label,
                )}
              >
                <span className="sr-only">{SR_STATE[state]}: </span>
                {label}
              </p>
              {description ? (
                <div className="mt-1 text-xs leading-snug text-muted-foreground">{description}</div>
              ) : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export { Stepper }
