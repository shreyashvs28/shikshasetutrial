import { cva, type VariantProps } from "class-variance-authority"

import { COUPON_STATUS_META, type CouponStatus, type StatusTone } from "@/lib/coupon-status"
import { cn } from "@/lib/utils"

const pillVariants = cva(
  "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full font-medium whitespace-nowrap ring-1 transition-colors duration-300 ring-inset",
  {
    variants: {
      tone: {
        brand: "bg-brand/12 text-brand-ink ring-brand/25",
        info: "bg-info/12 text-info ring-info/20",
        progress: "bg-progress/12 text-progress ring-progress/20",
        success: "bg-success/12 text-success ring-success/20",
        danger: "bg-destructive/12 text-destructive ring-destructive/20",
        neutral: "bg-muted text-muted-foreground ring-border",
      } satisfies Record<StatusTone, string>,
      size: {
        sm: "h-5 px-2 text-xs",
        md: "h-6 px-2.5 text-xs",
      },
    },
    defaultVariants: { size: "md" },
  },
)

type StatusPillProps = Omit<React.ComponentProps<"span">, "children"> &
  Pick<VariantProps<typeof pillVariants>, "size"> & {
    status: CouponStatus
    /** Adds a soft pulse to the dot. Use sparingly, e.g. for the one item awaiting action. */
    pulse?: boolean
  }

/**
 * Coupon status label. The text always names the status, so color is never the
 * only signal; the full description is available as a tooltip.
 */
function StatusPill({ status, size, pulse = false, className, ...props }: StatusPillProps) {
  const meta = COUPON_STATUS_META[status]

  return (
    <span
      data-slot="status-pill"
      data-status={status}
      title={meta.description}
      className={cn(pillVariants({ tone: meta.tone, size }), className)}
      {...props}
    >
      <span aria-hidden className="relative flex size-1.5">
        {pulse && !meta.terminal ? (
          <span className="absolute inset-0 animate-live rounded-full bg-current" />
        ) : null}
        <span className="relative size-1.5 rounded-full bg-current" />
      </span>
      {meta.label}
    </span>
  )
}

export { StatusPill }
