import { siteConfig } from "@/config/site"
import { cn } from "@/lib/utils"

/** Ticket-shaped mark: the coupon is the product. */
function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-6", className)}>
      <path
        className="fill-brand"
        d="M5 5h14a3 3 0 0 1 3 3v1.5a2.5 2.5 0 0 0 0 5V16a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-1.5a2.5 2.5 0 0 0 0-5V8a3 3 0 0 1 3-3Z"
      />
      <path
        className="stroke-brand-foreground/55"
        d="M15.5 7.75v8.5"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeDasharray="1.2 2.1"
        fill="none"
      />
      <path
        className="stroke-brand-foreground"
        d="m6.9 12.1 1.7 1.7 3.2-3.6"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}

function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className="font-display text-[1.15rem] leading-none font-semibold tracking-tight">
        {siteConfig.name}
      </span>
    </span>
  )
}

export { Logo, LogoMark }
