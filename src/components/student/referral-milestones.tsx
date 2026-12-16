import { CheckIcon, LockIcon, MedalIcon } from "lucide-react"

import { formatDate, formatINR } from "@/lib/format"
import { REFERRAL_REWARD_LIMIT, REFERRAL_TIERS, type ReferralTier } from "@/lib/referrals"
import { cn } from "@/lib/utils"

import { ReferralProgress } from "./referral-progress"

/**
 * The referral progress visual: ten segments (one per rewarded friend) and a card per
 * tier with its badge and bonus, marked earned, next or locked.
 */
export function ReferralMilestones({
  rewarded,
  badges,
}: {
  rewarded: number
  /** Tiers whose bonus the student holds, with when it was earned. */
  badges: { tier: ReferralTier; at: Date }[]
}) {
  const earned = new Map(badges.map((badge) => [badge.tier, badge.at]))
  const next = REFERRAL_TIERS.find((tier) => !earned.has(tier.tier) && tier.tier > rewarded)
  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="grid gap-3">
        <p className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-display text-3xl leading-none font-semibold tabular-nums">
            {rewarded}
            <span className="ml-1.5 font-sans text-base font-normal text-muted-foreground">
              of {REFERRAL_REWARD_LIMIT} friends rewarded
            </span>
          </span>
          {next ? (
            <span className="text-sm text-muted-foreground">
              {next.tier - rewarded} more for the {next.badge} badge
            </span>
          ) : (
            <span className="text-sm font-medium text-success">Every badge earned</span>
          )}
        </p>
        <ReferralProgress rewarded={rewarded} limit={REFERRAL_REWARD_LIMIT} />
      </div>
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {REFERRAL_TIERS.map((tier) => {
          const at = earned.get(tier.tier)
          const state = at ? "earned" : tier === next ? "next" : "locked"
          return (
            <li
              key={tier.tier}
              className={cn(
                "grid gap-2 rounded-xl border p-4",
                state === "earned"
                  ? "border-brand/35 bg-brand/8"
                  : state === "next"
                    ? "border-border bg-card"
                    : "border-dashed border-border bg-muted/30",
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-medium">
                  <MedalIcon
                    className={cn(
                      "size-5",
                      state === "earned" ? "text-brand-ink" : "text-muted-foreground",
                    )}
                    aria-hidden
                  />
                  {tier.badge}
                </span>
                {state === "earned" ? (
                  <CheckIcon className="size-4 text-success" aria-label="Earned" />
                ) : state === "locked" ? (
                  <LockIcon className="size-4 text-muted-foreground" aria-label="Not yet" />
                ) : null}
              </span>
              <span className="text-sm">
                {tier.tier} friends paid ·{" "}
                <span className="font-semibold tabular-nums">
                  +{formatINR(tier.bonusPaise)} bonus
                </span>
              </span>
              <span className="text-meta text-muted-foreground">
                {at
                  ? `Earned ${formatDate(at)}`
                  : state === "next"
                    ? `${tier.tier - rewarded} more friend${tier.tier - rewarded === 1 ? "" : "s"} to go`
                    : "After the badge before it"}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
