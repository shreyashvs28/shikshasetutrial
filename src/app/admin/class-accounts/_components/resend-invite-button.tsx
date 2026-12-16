"use client"

import { SendIcon } from "lucide-react"
import { useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { resendClassInvite } from "../actions"

export function ResendInviteButton({ userId, name }: { userId: string; name: string }) {
  const [pending, startTransition] = useTransition()

  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      loading={pending}
      aria-label={`Resend invite to ${name}`}
      onClick={() =>
        startTransition(async () => {
          const result = await resendClassInvite(userId)
          if (result.ok) toast.success(result.message)
          else toast.error(result.message)
        })
      }
    >
      <SendIcon aria-hidden />
      Resend invite
    </Button>
  )
}
