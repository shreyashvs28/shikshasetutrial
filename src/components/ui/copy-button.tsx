"use client"

import { CheckIcon, CopyIcon } from "lucide-react"
import { AnimatePresence, m } from "motion/react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

/** Copies `value` to the clipboard and confirms it in place and with a toast. */
export function CopyButton({
  value,
  label = "Copy",
  copiedMessage = "Copied to clipboard",
  ...props
}: Omit<React.ComponentProps<typeof Button>, "onClick" | "children"> & {
  value: string
  label?: string
  copiedMessage?: string
}) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      toast.success(copiedMessage)
    } catch {
      toast.error("Couldn't copy. Select the text and copy it manually.")
    }
  }

  return (
    <Button type="button" variant="outline" size="sm" onClick={copy} {...props}>
      <span className="relative grid size-3.5 place-items-center">
        <AnimatePresence initial={false} mode="popLayout">
          <m.span
            key={copied ? "copied" : "copy"}
            className="grid place-items-center"
            initial={{ scale: 0.4, opacity: 0, rotate: copied ? -30 : 0 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            exit={{ scale: 0.4, opacity: 0 }}
            transition={{ type: "spring", duration: 0.35, bounce: 0.35 }}
          >
            {copied ? <CheckIcon aria-hidden className="text-success" /> : <CopyIcon aria-hidden />}
          </m.span>
        </AnimatePresence>
      </span>
      {copied ? "Copied" : label}
    </Button>
  )
}
