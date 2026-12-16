import { type ReactNode } from "react"

import { cn } from "@/lib/utils"

/*
 * Small spot illustrations for empty, error and not-found states. Inline SVG drawn with
 * the theme's tokens (card, muted foreground, brand), so they follow light and dark mode
 * and need no image requests. All decorative: the state's title says what it means.
 */

export type IllustrationName =
  | "coupons"
  | "notifications"
  | "referrals"
  | "wallet"
  | "search"
  | "inbox"
  | "charts"
  | "all-clear"
  | "error"
  | "lost"
  | "locked"

/** Outline colour of the drawn objects. */
const LINE = "stroke-muted-foreground/45"
/** Placeholder text lines inside cards. */
const TEXT = "fill-muted-foreground/20"

function Sparkle({ x, y, size = 5 }: { x: number; y: number; size?: number }) {
  const s = size
  return (
    <path
      d={`M${x} ${y - s}q${s * 0.2} ${s * 0.8} ${s} ${s}q-${s * 0.8} ${s * 0.2}-${s} ${s}q-${s * 0.2}-${s * 0.8}-${s}-${s}q${s * 0.8}-${s * 0.2} ${s}-${s}z`}
      className="fill-brand/70"
      stroke="none"
    />
  )
}

const DRAWINGS: Record<IllustrationName, ReactNode> = {
  coupons: (
    <>
      <rect
        x="34"
        y="30"
        width="84"
        height="46"
        rx="8"
        transform="rotate(-8 76 53)"
        className={cn("fill-card", LINE)}
      />
      <rect x="44" y="42" width="88" height="50" rx="8" className={cn("fill-card", LINE)} />
      <path d="M52 42h72a8 8 0 0 1 8 8H44a8 8 0 0 1 8-8z" className="fill-brand" stroke="none" />
      <path d="M106 54v32" strokeDasharray="3 4" className={LINE} />
      <rect x="54" y="58" width="36" height="4" rx="2" className={TEXT} stroke="none" />
      <rect x="54" y="67" width="24" height="4" rx="2" className={TEXT} stroke="none" />
      <rect
        x="54"
        y="77"
        width="30"
        height="7"
        rx="3.5"
        className="fill-muted-foreground/35"
        stroke="none"
      />
      <circle cx="119" cy="70" r="9" className="fill-brand/15 stroke-brand/70" />
      <path d="M115.5 74.5l7-9" className="stroke-brand-ink" />
      <circle cx="115.8" cy="66.2" r="1.3" className="fill-brand-ink" stroke="none" />
      <circle cx="122.2" cy="73.8" r="1.3" className="fill-brand-ink" stroke="none" />
      <Sparkle x={138} y={30} />
      <Sparkle x={28} y={84} size={4} />
    </>
  ),
  notifications: (
    <>
      <path d="M44 46a34 34 0 0 0-6 18M116 46a34 34 0 0 1 6 18" className="stroke-brand/60" />
      <path
        d="M80 30c-13 0-22 10-22 23v14l-7 10h58l-7-10V53c0-13-9-23-22-23z"
        className={cn("fill-card", LINE)}
      />
      <path d="M72 82a8 8 0 0 0 16 0" className={LINE} />
      <circle cx="80" cy="27" r="3" className={cn("fill-card", LINE)} />
      <path d="M66 58c0-6 4-11 9-13" className="stroke-muted-foreground/25" />
      <circle cx="99" cy="38" r="7" className="fill-brand stroke-card" strokeWidth="3" />
      <Sparkle x={130} y={30} size={4} />
    </>
  ),
  referrals: (
    <>
      <path d="M64 46q16-16 32 0" strokeDasharray="3 4" className="stroke-brand/70" />
      <rect
        x="71"
        y="18"
        width="18"
        height="15"
        rx="2.5"
        className="fill-brand/15 stroke-brand/70"
      />
      <rect x="69" y="14" width="22" height="6" rx="2" className="fill-brand" stroke="none" />
      <path d="M80 14v19" className="stroke-brand-ink/60" />
      <circle cx="52" cy="58" r="13" className={cn("fill-card", LINE)} />
      <path d="M32 94a20 18 0 0 1 40 0" className={cn("fill-card", LINE)} />
      <circle cx="108" cy="58" r="13" className="fill-brand/15 stroke-brand/70" />
      <path d="M88 94a20 18 0 0 1 40 0" className="fill-brand/15 stroke-brand/70" />
      <Sparkle x={132} y={34} size={4} />
    </>
  ),
  wallet: (
    <>
      <rect
        x="50"
        y="30"
        width="52"
        height="20"
        rx="4"
        transform="rotate(-7 76 40)"
        className="fill-brand/15 stroke-brand/70"
      />
      <rect x="40" y="42" width="78" height="52" rx="10" className={cn("fill-card", LINE)} />
      <path d="M40 56h78" className={LINE} />
      <rect x="96" y="62" width="28" height="18" rx="6" className={cn("fill-card", LINE)} />
      <circle cx="106" cy="71" r="2.6" className="fill-brand" stroke="none" />
      <circle cx="132" cy="38" r="9" className="fill-brand stroke-card" strokeWidth="2" />
      <circle cx="132" cy="38" r="5" className="stroke-brand-foreground/45" strokeWidth="1.2" />
    </>
  ),
  search: (
    <>
      <rect x="32" y="30" width="72" height="60" rx="8" className={cn("fill-card", LINE)} />
      <rect x="42" y="42" width="40" height="4" rx="2" className={TEXT} stroke="none" />
      <rect x="42" y="52" width="28" height="4" rx="2" className={TEXT} stroke="none" />
      <rect x="42" y="66" width="36" height="4" rx="2" className={TEXT} stroke="none" />
      <rect x="42" y="76" width="22" height="4" rx="2" className={TEXT} stroke="none" />
      <path d="M118 84l14 14" className="stroke-brand" strokeWidth="6" />
      <circle cx="104" cy="70" r="19" className={cn("fill-card", LINE)} strokeWidth="2.5" />
      <path d="M98 64l12 12M110 64l-12 12" className="stroke-muted-foreground/55" />
    </>
  ),
  inbox: (
    <>
      <rect
        x="58"
        y="22"
        width="44"
        height="40"
        rx="4"
        transform="rotate(4 80 42)"
        className={cn("fill-card", LINE)}
      />
      <rect
        x="64"
        y="30"
        width="24"
        height="4"
        rx="2"
        className="fill-brand/70"
        stroke="none"
        transform="rotate(4 80 42)"
      />
      <rect
        x="64"
        y="39"
        width="30"
        height="4"
        rx="2"
        className={TEXT}
        stroke="none"
        transform="rotate(4 80 42)"
      />
      <path
        d="M38 70l11-26h62l11 26v18a6 6 0 0 1-6 6H44a6 6 0 0 1-6-6z"
        className={cn("fill-card", LINE)}
      />
      <path d="M38 70h24l4 8h28l4-8h24" className={LINE} />
      <Sparkle x={128} y={30} size={4} />
    </>
  ),
  charts: (
    <>
      <rect x="32" y="28" width="96" height="66" rx="8" className={cn("fill-card", LINE)} />
      <path d="M44 82h72" className={LINE} />
      <rect
        x="48"
        y="66"
        width="10"
        height="16"
        rx="2"
        className="fill-muted-foreground/25"
        stroke="none"
      />
      <rect
        x="64"
        y="56"
        width="10"
        height="26"
        rx="2"
        className="fill-muted-foreground/25"
        stroke="none"
      />
      <rect
        x="80"
        y="62"
        width="10"
        height="20"
        rx="2"
        className="fill-muted-foreground/25"
        stroke="none"
      />
      <rect x="96" y="44" width="10" height="38" rx="2" className="fill-brand" stroke="none" />
      <path d="M52 58l17-10 16 6 16-16" strokeDasharray="3 4" className="stroke-brand-ink/60" />
      <Sparkle x={134} y={24} size={4} />
    </>
  ),
  "all-clear": (
    <>
      <path
        d="M80 24l30 11v21c0 21-13 33-30 40-17-7-30-19-30-40V35z"
        className={cn("fill-card", LINE)}
      />
      <path d="M67 60l9 9 18-18" className="stroke-brand" strokeWidth="3.5" />
      <circle cx="38" cy="40" r="3" className="fill-success/60" stroke="none" />
      <circle cx="124" cy="84" r="3" className="fill-brand/70" stroke="none" />
      <Sparkle x={126} y={32} />
      <Sparkle x={34} y={82} size={4} />
    </>
  ),
  error: (
    <>
      <rect x="36" y="30" width="88" height="62" rx="10" className={cn("fill-card", LINE)} />
      <path d="M36 44h88" className={LINE} />
      <circle cx="46" cy="37" r="2" className="fill-muted-foreground/30" stroke="none" />
      <circle cx="53" cy="37" r="2" className="fill-muted-foreground/30" stroke="none" />
      <path d="M80 52l18 31H62z" className="fill-brand/15 stroke-brand" />
      <path d="M80 63v9" className="stroke-brand-ink" strokeWidth="2.5" />
      <circle cx="80" cy="77.5" r="1.6" className="fill-brand-ink" stroke="none" />
    </>
  ),
  lost: (
    <>
      <circle cx="80" cy="60" r="32" className={cn("fill-card", LINE)} />
      <circle cx="80" cy="60" r="23" strokeDasharray="2 5" className="stroke-muted-foreground/35" />
      <path d="M80 38l8 22H72z" className="fill-brand" stroke="none" />
      <path d="M80 82l8-22H72z" className="fill-muted-foreground/30" stroke="none" />
      <circle cx="80" cy="60" r="3" className={cn("fill-card", LINE)} />
      <path d="M80 22v4M80 94v4M42 60h4M114 60h4" className={LINE} />
      <Sparkle x={124} y={28} size={4} />
    </>
  ),
  locked: (
    <>
      <path d="M67 58V46a13 13 0 0 1 26 0v12" className={LINE} strokeWidth="3" />
      <rect x="56" y="56" width="48" height="38" rx="9" className={cn("fill-card", LINE)} />
      <circle cx="80" cy="72" r="4.5" className="fill-brand" stroke="none" />
      <path d="M80 75v8" className="stroke-brand" strokeWidth="3" />
      <Sparkle x={122} y={36} size={4} />
    </>
  ),
}

/** One spot illustration, sized by its height (the width follows). */
export function Illustration({ name, className }: { name: IllustrationName; className?: string }) {
  return (
    <svg
      aria-hidden
      focusable="false"
      data-illustration={name}
      viewBox="0 0 160 120"
      fill="none"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("h-28 w-auto shrink-0", className)}
    >
      {/* Soft halo and ground shadow shared by every drawing */}
      <circle cx="80" cy="60" r="50" className="fill-brand/8" stroke="none" />
      <ellipse cx="80" cy="104" rx="46" ry="5" className="fill-foreground/6" stroke="none" />
      {DRAWINGS[name]}
    </svg>
  )
}
