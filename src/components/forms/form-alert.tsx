import { CircleAlertIcon, CircleCheckIcon, InfoIcon, type LucideIcon } from "lucide-react"
import { type ReactNode } from "react"

import { cn } from "@/lib/utils"

const TONES = {
  error: {
    icon: CircleAlertIcon,
    className: "border-destructive/25 bg-destructive/8 text-destructive",
  },
  success: { icon: CircleCheckIcon, className: "border-success/25 bg-success/8 text-success" },
  info: { icon: InfoIcon, className: "border-info/25 bg-info/8 text-info" },
} satisfies Record<string, { icon: LucideIcon; className: string }>

/**
 * Form-level message. Errors use role="alert" so they're announced as soon as they
 * appear; success and info use role="status" (polite). Pass `announce={false}` when the
 * alert sits inside a live region of its own, so it isn't announced twice.
 */
export function FormAlert({
  tone = "error",
  title,
  children,
  className,
  announce = true,
}: {
  tone?: keyof typeof TONES
  announce?: boolean
  title?: ReactNode
  children?: ReactNode
  className?: string
}) {
  const { icon: Icon, className: toneClass } = TONES[tone]
  return (
    <div
      role={announce ? (tone === "error" ? "alert" : "status") : undefined}
      className={cn("flex gap-3 rounded-lg border px-3.5 py-3 text-sm", toneClass, className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="grid gap-1 leading-snug">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className="text-foreground/80">{children}</div> : null}
      </div>
    </div>
  )
}
