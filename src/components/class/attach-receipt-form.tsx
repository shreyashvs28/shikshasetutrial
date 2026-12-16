"use client"

import { UploadIcon } from "lucide-react"
import { useActionState, useEffect, useRef } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { attachReceiptAction, type LeadActionState } from "@/server/class/actions"

import { ReceiptInput } from "./receipt-input"

const INITIAL: LeadActionState = { status: "idle" }

/** Adds a receipt file to a fee-paid admission. */
export function AttachReceiptForm({ enrollmentId }: { enrollmentId: string }) {
  const [state, formAction, pending] = useActionState(attachReceiptAction, INITIAL)
  const handled = useRef(0)

  useEffect(() => {
    if (state.status !== "success" || handled.current === state.submittedAt) return
    handled.current = state.submittedAt
    toast.success(state.message)
  }, [state])

  return (
    <form
      key={state.status === "idle" ? "initial" : state.submittedAt}
      action={formAction}
      className="grid gap-3"
    >
      <input type="hidden" name="enrollmentId" value={enrollmentId} />
      <ReceiptInput
        optional={false}
        error={state.status === "error" ? state.fieldErrors?.receipt : undefined}
      />
      <Button type="submit" variant="outline" loading={pending} className="w-fit">
        <UploadIcon aria-hidden />
        Attach receipt
      </Button>
    </form>
  )
}
