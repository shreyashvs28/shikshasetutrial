"use client"

import { MailCheckIcon } from "lucide-react"
import Link from "next/link"
import { type FormEvent, useRef, useState } from "react"

import { FormAlert } from "@/components/forms/form-alert"
import { focusFirstInvalid, TextField } from "@/components/forms/fields"
import { Button } from "@/components/ui/button"
import { authClient, authErrorMessage } from "@/lib/auth-client"
import { fieldErrors, forgotPasswordSchema } from "@/lib/validation/auth"

export function ForgotPasswordForm() {
  const formRef = useRef<HTMLFormElement>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const parsed = forgotPasswordSchema.safeParse(
      Object.fromEntries(new FormData(event.currentTarget)),
    )
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      setFormError(null)
      focusFirstInvalid(formRef.current)
      return
    }

    setErrors({})
    setFormError(null)
    setPending(true)
    const { error } = await authClient.requestPasswordReset({
      email: parsed.data.email,
      redirectTo: "/reset-password",
    })
    setPending(false)
    // The server answers the same way whether or not the account exists, so only
    // rate limits and outages are errors here.
    if (error) {
      setFormError(
        authErrorMessage(error, "We couldn't send the email right now. Try again in a minute."),
      )
      return
    }
    setSentTo(parsed.data.email)
  }

  if (sentTo) {
    return (
      <div className="grid gap-6">
        <div
          className="flex gap-4 rounded-xl border border-border bg-card p-5 shadow-xs"
          role="status"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand/12 text-brand-ink">
            <MailCheckIcon className="size-5" aria-hidden />
          </span>
          <div className="grid gap-1.5 text-sm">
            <p className="font-semibold tracking-tight">Check your inbox</p>
            <p className="leading-relaxed text-muted-foreground">
              If an account exists for{" "}
              <span className="font-medium break-all text-foreground">{sentTo}</span>, we’ve sent a
              link to reset the password. It works for 1 hour.
            </p>
            {process.env.NODE_ENV === "development" ? (
              <p className="leading-relaxed text-muted-foreground">
                Development: the link is also printed in the server terminal.
              </p>
            ) : null}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          Nothing after a few minutes? Check your spam folder, or{" "}
          <button
            type="button"
            onClick={() => setSentTo(null)}
            className="rounded-sm font-medium text-foreground underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            try a different email
          </button>
          .
        </p>
        <Button
          variant="outline"
          size="lg"
          className="w-full"
          nativeButton={false}
          render={<Link href="/login" />}
        >
          Back to sign in
        </Button>
      </div>
    )
  }

  return (
    <div className="grid gap-6">
      {formError ? <FormAlert>{formError}</FormAlert> : null}
      <form ref={formRef} method="post" noValidate onSubmit={onSubmit} className="grid gap-5">
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
          error={errors.email}
        />
        <Button type="submit" size="lg" className="mt-1 w-full" loading={pending}>
          Send reset link
        </Button>
      </form>
    </div>
  )
}
