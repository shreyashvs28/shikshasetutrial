"use client"

import { MailIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { authClient, authErrorMessage } from "@/lib/auth-client"
import { continuePath } from "@/lib/auth-routes"

/** Reminder shown until the student confirms their email address. */
export function VerifyEmailBanner({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(null)

  async function resend() {
    setState("sending")
    setError(null)
    const { error: requestError } = await authClient.sendVerificationEmail({
      email,
      callbackURL: continuePath(),
    })
    if (requestError) {
      setState("idle")
      setError(
        authErrorMessage(requestError, "We couldn't send the email right now. Try again later."),
      )
      return
    }
    setState("sent")
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-info/25 bg-info/8 px-4 py-3.5 text-sm sm:flex-row sm:items-center">
      <MailIcon className="hidden size-4 shrink-0 text-info sm:block" aria-hidden />
      <div className="grid flex-1 gap-0.5">
        <p className="font-medium">Confirm your email address</p>
        <p className="text-foreground/80">
          We sent a link to <span className="font-medium break-all">{email}</span>. Until you
          confirm it, we show your coupon, reward and wallet updates in the app only, not by email.
        </p>
        {error ? (
          <p role="alert" className="font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      {state === "sent" ? (
        <p role="status" className="font-medium text-info">
          Sent. Check your inbox.
        </p>
      ) : (
        <Button
          size="sm"
          variant="outline"
          loading={state === "sending"}
          onClick={resend}
          className="self-start sm:self-auto"
        >
          Resend link
        </Button>
      )}
    </div>
  )
}
