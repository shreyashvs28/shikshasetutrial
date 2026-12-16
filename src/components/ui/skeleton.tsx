import { cn } from "@/lib/utils"

/**
 * Placeholder block with a soft light sweep. Hidden from assistive tech: the
 * loading region that contains skeletons should set `aria-busy` and carry
 * screen-reader text (see `LoadingRegion`).
 */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden
      data-slot="skeleton"
      className={cn(
        "relative overflow-hidden rounded-md bg-muted",
        "before:absolute before:inset-0 before:-translate-x-full before:animate-shimmer before:bg-linear-to-r before:from-transparent before:via-foreground/6 before:to-transparent",
        className,
      )}
      {...props}
    />
  )
}

const LINE_WIDTHS = ["w-full", "w-11/12", "w-4/5", "w-2/3", "w-3/4"]

/** A paragraph-shaped stack of skeleton lines. */
function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden className={cn("flex flex-col gap-2", className)}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          className={cn("h-3.5", index === lines - 1 ? "w-1/2" : LINE_WIDTHS[index % 5])}
        />
      ))}
    </div>
  )
}

/** Wraps skeletons so screen readers hear one "Loading" message instead of nothing. */
function LoadingRegion({
  label = "Loading",
  className,
  children,
}: {
  label?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  )
}

export { LoadingRegion, Skeleton, SkeletonText }
