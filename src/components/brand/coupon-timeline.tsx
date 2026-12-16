import { CheckIcon, MinusIcon, XIcon } from "lucide-react"

import {
  COUPON_JOURNEY,
  COUPON_STATUS_META,
  type CouponStatus,
  journeyPosition,
} from "@/lib/coupon-status"
import { formatShortDate } from "@/lib/format"
import { cn } from "@/lib/utils"

type StepState = "complete" | "current" | "halted" | "upcoming"

const SR_STATE: Record<StepState, string> = {
  complete: "Done",
  current: "Next",
  halted: "Stopped",
  upcoming: "Not yet",
}

/**
 * Compact Coupon issued -> Applied -> Admitted -> Fee paid timeline for lists of
 * enrollments. Always horizontal (four short columns fit a phone), rendered on the
 * server with no client JavaScript. Dates come from the audit log.
 */
export function CouponTimeline({
  status,
  history,
  expiredAt,
  className,
}: {
  /** Status to show (a lapsed unused coupon is passed as EXPIRED). */
  status: CouponStatus
  history: readonly { toStatus: CouponStatus; createdAt: Date }[]
  /** When a lapsed coupon expired, if the audit log doesn't say yet. */
  expiredAt?: Date
  className?: string
}) {
  const { current, halted } = journeyPosition(
    status,
    history.map((event) => event.toStatus),
  )
  const at = (target: CouponStatus) =>
    history.findLast((event) => event.toStatus === target)?.createdAt ??
    (target === "EXPIRED" ? expiredAt : undefined)
  const haltTone = halted === "REJECTED" ? "danger" : "neutral"

  return (
    <ol aria-label="Progress" className={cn("grid grid-cols-4", className)}>
      {COUPON_JOURNEY.map((step, index) => {
        const state: StepState =
          index < current
            ? "complete"
            : index === current
              ? halted
                ? "halted"
                : "current"
              : "upcoming"
        const shown: CouponStatus = state === "halted" && halted ? halted : step
        const date = state === "complete" || state === "halted" ? at(shown) : undefined
        const isLast = index === COUPON_JOURNEY.length - 1

        return (
          <li
            key={step}
            aria-current={state === "current" ? "step" : undefined}
            className={cn(
              "relative grid min-w-0 content-start gap-2 pr-1",
              state === "upcoming" && halted && "opacity-45",
            )}
          >
            {!isLast ? (
              <span
                aria-hidden
                className={cn(
                  "absolute top-3 right-0 left-7 h-0.5 -translate-y-1/2 rounded-full",
                  index < current ? "bg-primary" : "bg-border",
                )}
              />
            ) : null}
            <span
              aria-hidden
              className={cn(
                "relative grid size-6 place-items-center rounded-full text-xs font-semibold",
                state === "complete" && "bg-primary text-primary-foreground",
                state === "current" && "bg-card text-brand-ink ring-2 ring-brand",
                state === "upcoming" && "bg-card text-muted-foreground ring-1 ring-input",
                state === "halted" &&
                  (haltTone === "danger"
                    ? "bg-destructive/12 text-destructive ring-1 ring-destructive/25"
                    : "bg-muted text-muted-foreground ring-1 ring-border"),
              )}
            >
              {state === "complete" ? (
                <CheckIcon className="size-3.5" strokeWidth={2.75} />
              ) : state === "halted" ? (
                haltTone === "danger" ? (
                  <XIcon className="size-3.5" strokeWidth={2.75} />
                ) : (
                  <MinusIcon className="size-3.5" strokeWidth={2.75} />
                )
              ) : state === "current" ? (
                <span className="size-1.5 rounded-full bg-brand" />
              ) : (
                index + 1
              )}
            </span>
            <span className="grid min-w-0 gap-0.5">
              <span
                className={cn(
                  "truncate text-xs leading-tight font-medium",
                  state === "upcoming" ? "text-muted-foreground" : "text-foreground",
                  state === "halted" && haltTone === "danger" && "text-destructive",
                )}
              >
                <span className="sr-only">{SR_STATE[state]}: </span>
                {COUPON_STATUS_META[shown].stepLabel}
              </span>
              <span className="truncate text-xs leading-tight text-muted-foreground tabular-nums">
                {date ? formatShortDate(date) : state === "current" ? "Next" : "\u00a0"}
              </span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
