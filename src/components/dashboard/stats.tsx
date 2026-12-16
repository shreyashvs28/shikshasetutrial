import { type LucideIcon } from "lucide-react"
import { type ReactNode } from "react"

import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/** A row of headline numbers. Renders a <dl> so each value is tied to its label. */
export function StatGrid({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4", className)}>{children}</dl>
  )
}

export function StatCard({
  label,
  value,
  detail,
  icon: Icon,
  emphasis = false,
}: {
  label: string
  value: ReactNode
  detail?: ReactNode
  icon?: LucideIcon
  /** Brand-tinted card for the one number that matters most on the page. */
  emphasis?: boolean
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-xl border p-4 shadow-xs sm:gap-3 sm:p-5",
        emphasis ? "border-brand/30 bg-brand/8" : "border-border bg-card",
      )}
    >
      <dt className="flex items-start justify-between gap-2 text-meta leading-snug font-medium text-muted-foreground">
        {label}
        {Icon ? (
          <Icon className={cn("mt-px size-4 shrink-0", emphasis && "text-brand-ink")} aria-hidden />
        ) : null}
      </dt>
      <dd className="font-display text-2xl leading-none font-semibold tracking-tight break-words tabular-nums sm:text-[1.75rem]">
        {value}
      </dd>
      {detail ? <dd className="text-meta leading-snug text-muted-foreground">{detail}</dd> : null}
    </div>
  )
}

/** Placeholder for a page with a header, a stat row and two panels. */
export function DashboardSkeleton({
  label = "Loading dashboard",
  stats = 4,
}: {
  label?: string
  stats?: number
}) {
  return (
    <LoadingRegion label={label} className="grid grid-cols-1 gap-8">
      <div className="grid gap-3">
        <Skeleton className="h-9 w-64 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div
        className={cn(
          "grid grid-cols-2 gap-3 sm:gap-4",
          stats >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3",
        )}
      >
        {Array.from({ length: stats }, (_, index) => (
          <Skeleton key={index} className="h-[7.5rem] rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </LoadingRegion>
  )
}
