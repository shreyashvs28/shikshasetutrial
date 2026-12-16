"use client"

import { type FormEvent, useRef, useState } from "react"

import { BackupCodes } from "@/components/auth/backup-codes"
import { FormAlert } from "@/components/forms/form-alert"
import { focusFirstInvalid, PasswordField } from "@/components/forms/fields"
import { Button } from "@/components/ui/button"
import { authClient, authErrorMessage } from "@/lib/auth-client"

/** Replaces all backup codes (old ones stop working). Needs the password again. */
export function RegenerateBackupCodes({ email }: { email: string }) {
  const formRef = useRef<HTMLFormElement>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [fieldError, setFieldError] = useState<string | undefined>()
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const password = String(new FormData(event.currentTarget).get("password") ?? "")
    if (!password) {
      setFieldError("Enter your password.")
      focusFirstInvalid(formRef.current)
      return
    }
    setFieldError(undefined)
    setFormError(null)
    setPending(true)
    const { data, error } = await authClient.twoFactor.generateBackupCodes({ password })
    setPending(false)
    if (error || !data) {
      setFormError(
        error?.code === "INVALID_PASSWORD"
          ? "That password isn't right."
          : authErrorMessage(error ?? { status: 500 }),
      )
      return
    }
    setCodes(data.backupCodes)
  }

  if (codes) {
    return (
      <div className="grid max-w-xl gap-5">
        <FormAlert tone="success" title="New backup codes created">
          Your previous codes no longer work. Save these now; you won’t see them again.
        </FormAlert>
        <BackupCodes codes={codes} account={email} />
        <Button type="button" variant="outline" className="w-fit" onClick={() => setCodes(null)}>
          Done
        </Button>
      </div>
    )
  }

  return (
    <div className="grid max-w-sm gap-5">
      {formError ? <FormAlert>{formError}</FormAlert> : null}
      <form ref={formRef} method="post" noValidate onSubmit={onSubmit} className="grid gap-5">
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <PasswordField
          label="Your password"
          name="password"
          autoComplete="current-password"
          required
          error={fieldError}
        />
        <Button type="submit" variant="outline" loading={pending} className="w-fit">
          Create new backup codes
        </Button>
      </form>
    </div>
  )
}
