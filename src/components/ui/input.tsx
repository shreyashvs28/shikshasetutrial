import { Input as InputPrimitive } from "@base-ui/react/input"
import * as React from "react"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-1 text-base shadow-xs outline-hidden transition-[border-color,box-shadow] placeholder:text-muted-foreground md:text-sm dark:bg-input/20",
        // `focus-within`, not `focus-visible`: text fields show the ring however they were
        // focused, and a date field keeps it while moving between its day/month/year parts
        // (focus is then inside the browser's own parts, so :focus no longer matches).
        "focus-within:border-ring focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ring",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-destructive aria-invalid:focus-within:outline-destructive/50",
        "file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
        className,
      )}
      {...props}
    />
  )
}

export { Input }
