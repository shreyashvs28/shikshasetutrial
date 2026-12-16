"use client"

import Link from "next/link"
import { type FormEvent, useRef, useState } from "react"

import { FormAlert } from "@/components/forms/form-alert"
import { focusFirstInvalid, TextField } from "@/components/forms/fields"
import { Button } from "@/components/ui/button"
import { usePending } from "@/hooks/use-pending"
import { authClient, authErrorMessage } from "@/lib/auth-client"
import { continuePath, loginPath } from "@/lib/auth-routes"
import { backupCodeField, totpCodeField } from "@/lib/validation/auth"

type Mode = "totp" | "backup"

export function TwoFactorForm({ next }: { next: string | null }) {
  const formRef = useRef<HTMLFormElement>(null)
  const [mode, setMode] = useState<Mode>("totp")
  const [code, setCode] = useState("")
  const [fieldError, setFieldError] = useState<string | undefined>()
  const [formError, setFormError] = useState<{ message: string; restart: boolean } | null>(null)
  const [pending, setPending] = usePending()

  function switchMode(nextMode: Mode) {
    setMode(nextMode)
    setCode("")
    setFieldError(undefined)
    setFormError(null)
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const parsed = (mode === "totp" ? totpCodeField : backupCodeField).safeParse(code)
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message)
      focusFirstInvalid(formRef.current)
      return
    }

    setFieldError(undefined)
    setFormError(null)
    setPending(true)
    // trustDevice stays off: admins confirm a code on every sign-in.
    const { error } =
      mode === "totp"
        ? await authClient.twoFactor.verifyTotp({ code: parsed.data, trustDevice: false })
        : await authClient.twoFactor.verifyBackupCode({ code: parsed.data, trustDevice: false })
    if (error) {
      setPending(false)
      setCode("")
      setFormError({
        message: authErrorMessage(error),
        restart:
          error.code === "INVALID_TWO_FACTOR_COOKIE" || error.code === "ACCOUNT_TEMPORARILY_LOCKED",
      })
      return
    }
    window.location.assign(continuePath(next))
  }

  return (
    <div className="grid gap-6">
      {formError ? (
        <FormAlert>
          {formError.message}{" "}
          {formError.restart ? (
            <Link
              href={loginPath({ next })}
              className="font-medium text-foreground underline underline-offset-4"
            >
              Back to sign in
            </Link>
          ) : null}
        </FormAlert>
      ) : null}

      <form ref={formRef} method="post" noValidate onSubmit={onSubmit} className="grid gap-5">
        {mode === "totp" ? (
          <TextField
            key="totp"
            label="Authentication code"
            name="code"
            value={code}
            onChange={(event) => {
              const value = event.target.value.replace(/[^\d\s]/g, "").slice(0, 7)
              setCode(value)
              // Submit as soon as six digits are in, like most authenticator prompts.
              if (value.replace(/\s/g, "").length === 6) {
                requestAnimationFrame(() => formRef.current?.requestSubmit())
              }
            }}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            placeholder="123 456"
            inputClassName="h-12 text-center font-mono text-lg tracking-[0.3em] md:text-lg"
            hint="Open your authenticator app and enter the 6-digit code for ClassRefer."
            error={fieldError}
          />
        ) : (
          <TextField
            key="backup"
            label="Backup code"
            name="code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            inputClassName="h-12 font-mono text-base tracking-wider"
            hint="Each backup code works once. You saved them when you set up two-step verification."
            error={fieldError}
          />
        )}
        <Button type="submit" size="lg" className="w-full" loading={pending}>
          Verify
        </Button>
      </form>

      <Button
        type="button"
        variant="link"
        className="justify-self-center text-meta"
        onClick={() => switchMode(mode === "totp" ? "backup" : "totp")}
      >
        {mode === "totp" ? "Use a backup code instead" : "Use your authenticator app instead"}
      </Button>
    </div>
  )
}
