import * as React from "react"

import { cn } from "@/lib/utils"

/** Multi-line text input, styled to match Input. */
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "field-sizing-content min-h-28 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-base shadow-xs outline-hidden transition-[border-color,box-shadow] placeholder:text-muted-foreground md:text-sm dark:bg-input/20",
        "focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-destructive aria-invalid:focus-visible:outline-destructive/50",
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
