import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full font-medium whitespace-nowrap ring-1 transition-colors ring-inset [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        neutral: "bg-muted text-muted-foreground ring-border",
        solid: "bg-primary text-primary-foreground ring-transparent",
        outline: "bg-transparent text-foreground ring-border",
        brand: "bg-brand/12 text-brand-ink ring-brand/25",
        success: "bg-success/12 text-success ring-success/20",
        info: "bg-info/12 text-info ring-info/20",
        progress: "bg-progress/12 text-progress ring-progress/20",
        warning: "bg-warning/12 text-warning ring-warning/20",
        danger: "bg-destructive/12 text-destructive ring-destructive/20",
      },
      size: {
        sm: "h-5 px-1.5 text-xs",
        md: "h-6 px-2.5 text-xs",
      },
    },
    defaultVariants: {
      variant: "neutral",
      size: "md",
    },
  },
)

function Badge({
  className,
  variant,
  size,
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      { className: cn(badgeVariants({ variant, size }), className) },
      props,
    ),
    render,
    state: { slot: "badge", variant },
  })
}

export { Badge, badgeVariants }
