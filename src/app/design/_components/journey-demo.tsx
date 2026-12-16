"use client"

import { useState } from "react"

import { CouponJourney } from "@/components/brand/coupon-journey"
import { StatusPill } from "@/components/brand/status-pill"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { COUPON_STATUS_META, COUPON_STATUSES, type CouponStatus } from "@/lib/coupon-status"
import { cn } from "@/lib/utils"

const TIMESTAMPS: Partial<Record<CouponStatus, string>> = {
  COUPON_ISSUED: "2026-11-02T05:10:00Z",
  APPLIED: "2026-11-05T09:40:00Z",
  ADMITTED: "2026-11-07T06:15:00Z",
  FEE_PAID: "2026-11-12T10:30:00Z",
  REJECTED: "2026-11-06T08:00:00Z",
  EXPIRED: "2026-11-16T18:29:00Z",
  CANCELLED: "2026-11-04T11:00:00Z",
}

/** Pick any status and watch the pill and the journey update together. */
export function JourneyDemo() {
  const [status, setStatus] = useState<CouponStatus>("APPLIED")

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-wrap gap-1.5">
        <legend className="mb-2 text-xs text-muted-foreground">Set the coupon status</legend>
        {COUPON_STATUSES.map((option) => (
          <label
            key={option}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-medium transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
              status === option
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            <input
              type="radio"
              name="journey-status"
              value={option}
              checked={status === option}
              onChange={() => setStatus(option)}
              className="sr-only"
            />
            {COUPON_STATUS_META[option].label}
          </label>
        ))}
      </fieldset>

      <Card>
        <CardHeader>
          <CardTitle>Aarav Sharma</CardTitle>
          <CardDescription>JEE Main 2027 · Vidya Academy, Pune</CardDescription>
          <CardAction>
            <StatusPill status={status} pulse />
          </CardAction>
        </CardHeader>
        <CardContent>
          <CouponJourney status={status} timestamps={TIMESTAMPS} />
        </CardContent>
      </Card>
    </div>
  )
}
