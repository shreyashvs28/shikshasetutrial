"use client"

import { ClockIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect } from "react"

import { useNow } from "@/hooks/use-now"
import { formatDateTime } from "@/lib/format"
import { cn } from "@/lib/utils"

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

type Unit = { value: number; short: string; long: string }

/** Days, hours and minutes; minutes and seconds in the last hour. */
function unitsLeft(ms: number): Unit[] {
  const days = Math.floor(ms / DAY)
  const hours = Math.floor((ms % DAY) / HOUR)
  const minutes = Math.floor((ms % HOUR) / MINUTE)
  const seconds = Math.floor((ms % MINUTE) / SECOND)
  const unit = (value: number, short: string, long: string): Unit => ({
    value,
    short,
    long: `${value} ${long}${value === 1 ? "" : "s"}`,
  })
  if (ms >= HOUR) {
    return [
      ...(days > 0 ? [unit(days, "days", "day")] : []),
      unit(hours, "hrs", "hour"),
      unit(minutes, "min", "minute"),
    ]
  }
  return [unit(minutes, "min", "minute"), unit(seconds, "sec", "second")]
}

/**
 * Live time left on a coupon. When it reaches zero the page is refreshed, so the
 * server re-renders it as expired.
 */
export function ExpiryCountdown({
  expiresAt,
  serverNow,
  className,
}: {
  /** ISO timestamp. */
  expiresAt: string
  /** When the server rendered the page, so the HTML and first client render agree. */
  serverNow: number
  className?: string
}) {
  const router = useRouter()
  const now = useNow(serverNow)
  const msLeft = Math.max(0, new Date(expiresAt).getTime() - now)
  const expired = msLeft === 0
  const urgent = msLeft < DAY

  useEffect(() => {
    if (expired) router.refresh()
  }, [expired, router])

  if (expired) {
    return (
      <p className={cn("flex items-center gap-1.5 text-sm font-medium", className)}>
        <ClockIcon className="size-4" aria-hidden />
        This coupon has expired.
      </p>
    )
  }

  const units = unitsLeft(msLeft)
  return (
    <div className={cn("grid gap-2", className)}>
      <p
        className={cn(
          "flex items-center gap-1.5 text-meta",
          urgent ? "font-medium text-warning" : "text-muted-foreground",
        )}
      >
        <ClockIcon className="size-3.5" aria-hidden />
        {urgent ? "Expires soon" : "Expires in"}
      </p>
      <div role="timer" aria-label="Time left on this coupon" className="flex gap-2">
        <span className="sr-only">{units.map((unit) => unit.long).join(", ")} left</span>
        {units.map((unit) => (
          <span
            key={unit.short}
            aria-hidden
            className={cn(
              "grid min-w-14 justify-items-center rounded-lg bg-background px-2 py-1.5 ring-1 ring-border",
              urgent && "ring-warning/40",
            )}
          >
            <span className="font-display text-xl leading-none font-semibold tabular-nums">
              {String(unit.value).padStart(2, "0")}
            </span>
            <span className="mt-1 text-xs text-muted-foreground uppercase">{unit.short}</span>
          </span>
        ))}
      </div>
      <p className="text-meta text-muted-foreground">Valid until {formatDateTime(expiresAt)}</p>
    </div>
  )
}
