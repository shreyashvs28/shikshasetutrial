"use client"

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

import { useTheme } from "@/components/theme/theme-provider"

/**
 * App-wide toast outlet. Trigger toasts with `toast()` from "sonner".
 * Styling comes from design tokens so toasts follow the active theme.
 */
function Toaster(props: ToasterProps) {
  const { resolvedTheme } = useTheme()

  return (
    <Sonner
      theme={resolvedTheme}
      position="bottom-right"
      gap={10}
      offset={20}
      mobileOffset={12}
      containerAriaLabel="Notifications"
      icons={{
        success: <CircleCheckIcon className="size-4 text-success" />,
        info: <InfoIcon className="size-4 text-info" />,
        warning: <TriangleAlertIcon className="size-4 text-warning" />,
        error: <OctagonXIcon className="size-4 text-destructive" />,
        loading: <Loader2Icon className="size-4 animate-spin text-muted-foreground" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "calc(var(--radius) * 1.2)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "shadow-lg! gap-3! px-4! py-3.5! font-sans",
          title: "text-sm! font-medium!",
          description: "text-meta! text-muted-foreground!",
          actionButton:
            "h-7! rounded-md! bg-primary! px-2.5! text-xs! font-medium! text-primary-foreground!",
          cancelButton:
            "h-7! rounded-md! bg-secondary! px-2.5! text-xs! text-secondary-foreground!",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
