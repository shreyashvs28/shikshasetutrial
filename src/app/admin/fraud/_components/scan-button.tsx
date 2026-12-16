"use client"

import { RefreshCwIcon } from "lucide-react"
import { useActionState, useEffect } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { IDLE } from "@/lib/form-state"
import { scanFraudAction } from "@/server/admin/actions"

/** Runs the automatic checks now, instead of waiting for the daily job. */
export function ScanButton() {
  const [state, formAction, pending] = useActionState(scanFraudAction, IDLE)
  useEffect(() => {
    if (state.status === "success") toast.success(state.message)
    if (state.status === "error") toast.error(state.message ?? "The check didn't run.")
  }, [state])
  return (
    <form action={formAction}>
      <Button type="submit" variant="outline" loading={pending}>
        <RefreshCwIcon aria-hidden />
        Check now
      </Button>
    </form>
  )
}
