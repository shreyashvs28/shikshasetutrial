import { type ReactNode } from "react"

import { cn } from "@/lib/utils"

/**
 * Paper-ticket frame used for coupons: a top section, a perforated divider with
 * punched notches, and a bottom section. Purely visual; content is passed in.
 */
export function CouponTicket({
  top,
  bottom,
  className,
  tone = "default",
}: {
  top: ReactNode
  bottom: ReactNode
  className?: string
  /** "muted" for coupons that can no longer be used. */
  tone?: "default" | "muted"
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-2xl border bg-card shadow-lg",
        tone === "muted" ? "border-border opacity-80 shadow-xs" : "border-brand/35",
        className,
      )}
    >
      {tone === "default" ? (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-brand" />
      ) : null}
      <div className="p-5 sm:p-6">{top}</div>
      <div aria-hidden className="relative mx-5 border-t border-dashed border-border sm:mx-6">
        <span className="absolute -top-2.5 -left-7.5 size-5 rounded-full border border-border bg-background sm:-left-8.5" />
        <span className="absolute -top-2.5 -right-7.5 size-5 rounded-full border border-border bg-background sm:-right-8.5" />
      </div>
      <div className="p-5 sm:p-6">{bottom}</div>
    </div>
  )
}
