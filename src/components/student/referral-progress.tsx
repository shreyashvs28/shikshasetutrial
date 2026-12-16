import { REFERRAL_TIER_THRESHOLDS } from "@/lib/referrals"
import { cn } from "@/lib/utils"

/**
 * "x of 10 friends" as ten segments, one per reward slot, with the tier milestones
 * (3, 5, 10) marked underneath.
 */
export function ReferralProgress({
  rewarded,
  limit,
  className,
}: {
  rewarded: number
  limit: number
  className?: string
}) {
  const filled = Math.min(rewarded, limit)
  return (
    <div className={cn("grid gap-2", className)}>
      <div
        role="progressbar"
        aria-label="Friends rewarded"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={filled}
        aria-valuetext={`${filled} of ${limit} friends rewarded`}
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${limit}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: limit }, (_, index) => (
          <span
            key={index}
            className={cn(
              "h-2.5 rounded-full",
              index < filled ? "animate-fill-x bg-brand" : "bg-muted ring-1 ring-border ring-inset",
            )}
            style={index < filled ? { animationDelay: `${150 + index * 70}ms` } : undefined}
          />
        ))}
      </div>
      <div aria-hidden className="relative h-4 text-xs text-muted-foreground tabular-nums">
        {REFERRAL_TIER_THRESHOLDS.map((tier) => (
          <span
            key={tier}
            className={cn(
              "absolute -translate-x-full pr-0.5",
              filled >= tier && "font-semibold text-brand-ink",
            )}
            style={{ left: `${(tier / limit) * 100}%` }}
          >
            {tier}
          </span>
        ))}
      </div>
    </div>
  )
}
