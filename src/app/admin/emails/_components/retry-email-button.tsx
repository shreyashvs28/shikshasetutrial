"use client"

import { RotateCwIcon } from "lucide-react"

import { useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import { retryEmailAction } from "@/server/admin/email-actions"

/** Queues a failed email again. Errors show next to the button. */
export function RetryEmailButton({ deliveryId }: { deliveryId: string }) {
  const [state, formAction, pending] = useToastAction(retryEmailAction)
  return (
    <form action={formAction} className="grid justify-items-end gap-1">
      <input type="hidden" name="deliveryId" value={deliveryId} />
      <Button type="submit" size="sm" variant="outline" loading={pending}>
        <RotateCwIcon aria-hidden />
        Retry
      </Button>
      {state.status === "error" && state.message ? (
        <p role="alert" className="max-w-56 text-right text-xs text-destructive">
          {state.message}
        </p>
      ) : null}
    </form>
  )
}
