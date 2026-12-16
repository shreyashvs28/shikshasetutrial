import { type ReactNode } from "react"

import { cn } from "@/lib/utils"

export function DesignSection({
  id,
  title,
  description,
  children,
}: {
  id: string
  title: string
  description?: ReactNode
  children: ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="border-t border-border/70 py-14 first:border-t-0 first:pt-0"
    >
      <div className="mb-8 max-w-2xl">
        <h2 id={`${id}-title`} className="font-display text-heading font-medium">
          {title}
        </h2>
        {description ? (
          <p className="mt-2 text-sm leading-relaxed text-pretty text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-6">{children}</div>
    </section>
  )
}

/** A labelled canvas for showing one group of examples. */
export function Specimen({
  label,
  children,
  canvas = false,
  className,
}: {
  label: string
  children: ReactNode
  /** Dotted backdrop for floating components (buttons, badges). */
  canvas?: boolean
  className?: string
}) {
  return (
    <figure className="overflow-hidden rounded-xl border border-border bg-card">
      <figcaption className="border-b border-border/70 px-4 py-2.5 text-eyebrow font-medium text-muted-foreground uppercase">
        {label}
      </figcaption>
      <div
        className={cn(
          "p-5 sm:p-6",
          canvas &&
            "[background-image:radial-gradient(color-mix(in_oklch,var(--foreground)_9%,transparent)_1px,transparent_1px)] [background-size:14px_14px]",
          className,
        )}
      >
        {children}
      </div>
    </figure>
  )
}
