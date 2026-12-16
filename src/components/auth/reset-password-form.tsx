"use client"

import { CircleCheckIcon } from "lucide-react"
import Link from "next/link"
import { type FormEvent, useRef, useState } from "react"

import { FormAlert } from "@/components/forms/form-alert"
import { focusFirstInvalid, PasswordField } from "@/components/forms/fields"
import { Button } from "@/components/ui/button"
import { authClient, authErrorMessage } from "@/lib/auth-client"
import { fieldErrors, PASSWORD_RULES, resetPasswordSchema } from "@/lib/validation/auth"

export function ResetPasswordForm({ token, isInvite }: { token: string; isInvite: boolean }) {
  const formRef = useRef<HTMLFormElement>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<{ message: string; expired: boolean } | null>(null)
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const parsed = resetPasswordSchema.safeParse(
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
    const { error } = await authClient.resetPassword({ newPassword: parsed.data.password, token })
    setPending(false)
    if (error) {
      setFormError({
        message: authErrorMessage(error),
        expired: error.code === "INVALID_TOKEN" || error.code === "TOKEN_EXPIRED",
      })
      return
    }
    setDone(true)
  }

  if (done) {
    return (
      <div className="grid gap-6">
        <div
          className="flex gap-4 rounded-xl border border-border bg-card p-5 shadow-xs"
          role="status"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-success/12 text-success">
            <CircleCheckIcon className="size-5" aria-hidden />
          </span>
          <div className="grid gap-1.5 text-sm">
            <p className="font-semibold tracking-tight">
              {isInvite ? "Your account is ready" : "Password updated"}
            </p>
            <p className="leading-relaxed text-muted-foreground">
              {isInvite
                ? "Sign in with your email and the password you just chose."
                : "For your security, every device that was signed in has been signed out. Sign in with your new password."}
            </p>
          </div>
        </div>
        <Button size="lg" className="w-full" nativeButton={false} render={<Link href="/login" />}>
          Sign in
        </Button>
      </div>
    )
  }

  return (
    <div className="grid gap-6">
      {formError ? (
        <FormAlert>
          {formError.message}{" "}
          {formError.expired ? (
            <Link
              href="/forgot-password"
              className="font-medium text-foreground underline underline-offset-4"
            >
              Get a new link
            </Link>
          ) : null}
        </FormAlert>
      ) : null}
      <form ref={formRef} method="post" noValidate onSubmit={onSubmit} className="grid gap-5">
        <PasswordField
          label={isInvite ? "Choose a password" : "New password"}
          name="password"
          autoComplete="new-password"
          minLength={PASSWORD_RULES.min}
          maxLength={PASSWORD_RULES.max}
          autoFocus
          required
          hint={`At least ${PASSWORD_RULES.min} characters.`}
          error={errors.password}
        />
        <PasswordField
          label="Confirm password"
          name="confirmPassword"
          autoComplete="new-password"
          required
          error={errors.confirmPassword}
        />
        <Button type="submit" size="lg" className="mt-1 w-full" loading={pending}>
          {isInvite ? "Activate account" : "Update password"}
        </Button>
      </form>
    </div>
  )
}
