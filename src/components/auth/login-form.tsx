"use client"

import Link from "next/link"
import { type FormEvent, useRef, useState } from "react"

import { GoogleButton, OrDivider } from "@/components/auth/google-button"
import { FormAlert } from "@/components/forms/form-alert"
import { focusFirstInvalid, PasswordField, TextField } from "@/components/forms/fields"
import { Button } from "@/components/ui/button"
import { usePending } from "@/hooks/use-pending"
import { authClient, authErrorMessage } from "@/lib/auth-client"
import { continuePath, TWO_FACTOR_PATH } from "@/lib/auth-routes"
import { fieldErrors, signInSchema } from "@/lib/validation/auth"

export type LoginNotice = { tone: "error" | "info"; message: string }

export function LoginForm({
  googleEnabled,
  next,
  notice,
}: {
  googleEnabled: boolean
  next: string | null
  notice: LoginNotice | null
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = usePending()

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const parsed = signInSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)))
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      setFormError(null)
      focusFirstInvalid(formRef.current)
      return
    }

    setErrors({})
    setFormError(null)
    setPending(true)
    const { data, error } = await authClient.signIn.email({ ...parsed.data, rememberMe: true })
    if (error) {
      setPending(false)
      setFormError(authErrorMessage(error))
      return
    }
    // Full navigations, so nothing from this form (like the typed password) is kept
    // in the client router's page cache.
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      const query = next ? `?${new URLSearchParams({ next })}` : ""
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full load (see above)
      window.location.assign(`${TWO_FACTOR_PATH}${query}`)
      return
    }
    // /auth/continue picks the destination for this account's role.
    window.location.assign(continuePath(next))
  }

  const alert = formError ? { tone: "error" as const, message: formError } : notice

  return (
    <div className="grid gap-6">
      {alert ? <FormAlert tone={alert.tone}>{alert.message}</FormAlert> : null}

      {googleEnabled ? (
        <div>
          <GoogleButton next={next} onError={setFormError} />
          <OrDivider />
        </div>
      ) : null}

      <form ref={formRef} method="post" noValidate onSubmit={onSubmit} className="grid gap-5">
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          error={errors.email}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          required
          error={errors.password}
          labelAside={
            <Link
              href="/forgot-password"
              className="rounded-sm text-meta font-medium text-brand-ink underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              Forgot password?
            </Link>
          }
        />
        <Button type="submit" size="lg" className="mt-1 w-full" loading={pending}>
          Sign in
        </Button>
      </form>
    </div>
  )
}
