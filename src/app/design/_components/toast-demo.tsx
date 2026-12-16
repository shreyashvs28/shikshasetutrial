"use client"

import { toast } from "sonner"

import { Button } from "@/components/ui/button"

function wait(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms))
}

export function ToastDemo() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          toast.success("Coupon issued", {
            description: "CR-7KQ4M-9XT2B · valid until 8 Dec 2026",
          })
        }
      >
        Success
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          toast.error("Couldn’t update the status", {
            description: "Check your connection and try again.",
            action: { label: "Retry", onClick: () => toast("Retrying…") },
          })
        }
      >
        Error
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          toast.info("Fee changes need approval", {
            description: "Increases go to the admin team before they apply.",
          })
        }
      >
        Info
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          toast.warning("Coupon expires tomorrow", {
            description: "Visit the class before 8 Dec to keep your discount.",
          })
        }
      >
        Warning
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          toast.promise(wait(1800), {
            loading: "Marking fee as paid…",
            success: "Fee marked as paid",
            error: "Couldn’t mark the fee as paid",
          })
        }
      >
        Async
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          toast("Staff member removed", {
            action: { label: "Undo", onClick: () => toast.success("Staff member restored") },
          })
        }
      >
        With action
      </Button>
    </div>
  )
}
