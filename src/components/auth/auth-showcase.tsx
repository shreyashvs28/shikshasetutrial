import { CheckIcon } from "lucide-react"
import Link from "next/link"

import { Logo } from "@/components/brand/logo"
import { siteConfig } from "@/config/site"

const POINTS = [
  "Single-use coupons that lock in your discounted fee",
  "Pay the class directly. Nothing is charged online",
  "Earn wallet credit when friends join with your code",
]

/** Sample coupon, drawn in CSS. Decorative: the same facts are in the copy around it. */
function SampleCoupon() {
  return (
    <div
      aria-hidden
      className="relative w-full max-w-sm rotate-[-2deg] overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
    >
      <div className="flex items-start justify-between gap-4 p-5">
        <div>
          <p className="text-eyebrow font-medium text-muted-foreground uppercase">
            Partner class · Kothrud
          </p>
          <p className="mt-2 text-base font-semibold tracking-tight">
            JEE Main + Advanced, 2 years
          </p>
        </div>
        <span className="rounded-full bg-brand/12 px-2.5 py-1 text-xs font-semibold text-brand-ink ring-1 ring-brand/25 ring-inset">
          15% off
        </span>
      </div>
      {/* Perforation with punched notches, like a paper ticket */}
      <div className="relative mx-5 border-t border-dashed border-border">
        <span className="absolute -top-2.5 -left-7.5 size-5 rounded-full border border-border bg-sidebar" />
        <span className="absolute -top-2.5 -right-7.5 size-5 rounded-full border border-border bg-sidebar" />
      </div>
      <div className="flex items-end justify-between gap-4 p-5">
        <div>
          <p className="text-xs text-muted-foreground tabular-nums line-through">₹1,40,000</p>
          <p className="font-display text-2xl font-semibold tracking-tight tabular-nums">
            ₹1,19,000
          </p>
        </div>
        <div className="text-right">
          <p className="font-mono text-sm font-medium tracking-wider">CR-7KQ4M-9XT2B</p>
          <p className="mt-1 text-xs text-muted-foreground">Valid for 14 days</p>
        </div>
      </div>
    </div>
  )
}

/** Brand panel beside the auth forms on large screens. */
export function AuthShowcase() {
  return (
    <aside className="relative hidden flex-col justify-between gap-12 overflow-hidden border-r border-border bg-sidebar p-10 lg:flex xl:p-14">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 -right-32 size-[34rem] rounded-full bg-brand/14 blur-3xl dark:bg-brand/8"
      />
      <Link
        href="/"
        aria-label={`${siteConfig.name} home`}
        className="relative w-fit rounded-md outline-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <Logo />
      </Link>

      <div className="relative grid gap-10">
        <div className="max-w-md">
          <p className="text-eyebrow font-medium text-brand-ink uppercase">
            Coaching classes in Pune
          </p>
          <p className="mt-4 font-display text-title font-medium text-balance">
            Better coaching, <em className="text-brand-ink">for less.</em>
          </p>
        </div>
        <SampleCoupon />
      </div>

      <ul className="relative grid max-w-md gap-3 text-sm text-muted-foreground">
        {POINTS.map((point) => (
          <li key={point} className="flex gap-3">
            <CheckIcon className="mt-0.5 size-4 shrink-0 text-brand-ink" aria-hidden />
            {point}
          </li>
        ))}
      </ul>
    </aside>
  )
}

/** Page title block used at the top of every auth form. */
export function AuthHeading({
  title,
  description,
}: {
  title: string
  description?: React.ReactNode
}) {
  return (
    <div className="mb-8">
      <h1 className="font-display text-heading font-medium text-balance">{title}</h1>
      {description ? (
        <p className="mt-2.5 text-sm leading-relaxed text-pretty text-muted-foreground">
          {description}
        </p>
      ) : null}
    </div>
  )
}
