"use client"

import dynamic from "next/dynamic"
import { type ReactNode } from "react"

import { MotionProvider } from "@/components/motion/motion-provider"
import { ThemeProvider } from "@/components/theme/theme-provider"

// Toasts only appear after a user action, so the outlet loads after the page.
const Toaster = dynamic(() => import("@/components/ui/sonner").then((module) => module.Toaster), {
  ssr: false,
})

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <MotionProvider>
        {children}
        <Toaster />
      </MotionProvider>
    </ThemeProvider>
  )
}
