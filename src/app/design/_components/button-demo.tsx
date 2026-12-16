"use client"

import { SaveIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

/** Demonstrates the loading state: width stays fixed, focus stays put, repeat clicks are blocked. */
export function LoadingButtonDemo() {
  const [saving, setSaving] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  function save() {
    setSaving(true)
    timer.current = window.setTimeout(() => {
      setSaving(false)
      toast.success("Changes saved")
    }, 1600)
  }

  return (
    <Button onClick={save} loading={saving}>
      <SaveIcon />
      Save changes
    </Button>
  )
}
