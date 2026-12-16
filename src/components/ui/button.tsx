import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  [
    "group/button relative inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent bg-clip-padding font-medium whitespace-nowrap select-none",
    "transition-[color,background-color,border-color,box-shadow,scale] duration-150 ease-snappy",
    "outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    "active:scale-[0.98]",
    "disabled:pointer-events-none not-data-loading:disabled:opacity-50 data-disabled:pointer-events-none not-data-loading:data-disabled:opacity-50",
    "aria-invalid:border-destructive",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-xs hover:bg-primary/88",
        brand:
          "bg-brand text-brand-foreground shadow-sm inset-shadow-highlight hover:bg-[color-mix(in_oklch,var(--brand)_90%,var(--foreground))]",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary)_92%,var(--foreground))]",
        outline:
          "border-border bg-card text-foreground shadow-xs hover:bg-accent dark:border-input/50 dark:bg-transparent dark:hover:bg-accent",
        ghost: "text-foreground hover:bg-accent",
        destructive:
          "bg-destructive/10 text-destructive hover:border-destructive/30 hover:bg-destructive/12",
        link: "h-auto! px-0! text-brand-ink underline-offset-4 hover:underline",
      },
      size: {
        xs: "touch-target h-7 gap-1.5 rounded-md px-2.5 text-xs [&_svg:not([class*='size-'])]:size-3.5",
        sm: "touch-target h-8 gap-1.5 rounded-md px-3 text-meta [&_svg:not([class*='size-'])]:size-3.5",
        default: "h-10 px-4 text-sm",
        lg: "h-11 rounded-xl px-5 text-[0.9375rem]",
        icon: "size-10",
        "icon-sm": "touch-target size-8 rounded-md",
        "icon-lg": "size-11 rounded-xl",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

type ButtonProps = ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & {
    /** Shows a spinner, keeps the button's width, and blocks repeat clicks. */
    loading?: boolean
  }

/**
 * Base UI button with design-system variants.
 * To render a link, pass `render={<Link href="..." />}` and `nativeButton={false}`.
 */
function Button({
  className,
  variant,
  size,
  loading = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="button"
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      // Keep focus on the button while it is busy, e.g. after submitting a form.
      focusableWhenDisabled={loading}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {loading ? (
        <span className="absolute inset-0 grid place-items-center">
          <Spinner />
        </span>
      ) : null}
      {/* opacity (not visibility) keeps the label in the accessibility tree while loading */}
      <span
        className={cn(
          "inline-flex items-center justify-center gap-[inherit]",
          loading && "opacity-0",
        )}
      >
        {children}
      </span>
    </ButtonPrimitive>
  )
}

export { Button, buttonVariants }
