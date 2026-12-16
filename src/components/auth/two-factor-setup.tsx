"use client"

import QRCode from "qrcode"
import { type FormEvent, useEffect, useId, useRef, useState } from "react"

import { BackupCodes } from "@/components/auth/backup-codes"
import { FormAlert } from "@/components/forms/form-alert"
import { focusFirstInvalid, PasswordField, TextField } from "@/components/forms/fields"
import { Button } from "@/components/ui/button"
import { Stepper } from "@/components/ui/stepper"
import { authClient, authErrorMessage } from "@/lib/auth-client"
import { ROLE_HOME } from "@/lib/auth-routes"
import { totpCodeField } from "@/lib/validation/auth"

type Step =
  | { name: "password" }
  | { name: "scan"; totpURI: string; backupCodes: string[] }
  | { name: "codes"; backupCodes: string[] }

const STEPS = [
  { id: "password", label: "Confirm password" },
  { id: "scan", label: "Scan and verify" },
  { id: "codes", label: "Save backup codes" },
]

/** The secret in a TOTP URI, grouped in fours for typing into an app by hand. */
function readableSecret(totpURI: string): string {
  try {
    const secret = new URL(totpURI).searchParams.get("secret") ?? ""
    return secret.replace(/(.{4})/g, "$1 ").trim()
  } catch {
    return ""
  }
}

function QrCode({ value }: { value: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    // Generated in the browser: the secret never goes to a third-party QR service.
    QRCode.toDataURL(value, { errorCorrectionLevel: "M", margin: 1, width: 400 })
      .then((url) => {
        if (!cancelled) setSrc(url)
      })
      .catch(() => setSrc(null))
    return () => {
      cancelled = true
    }
  }, [value])

  return (
    <div className="grid size-44 shrink-0 place-items-center rounded-xl border border-border bg-white p-2 shadow-xs">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- local data: URL, nothing to optimise
        <img src={src} alt="QR code for your authenticator app" className="size-full" />
      ) : (
        <span className="text-xs text-neutral-500">Generating…</span>
      )}
    </div>
  )
}

/** Three-step authenticator setup: password, scan + confirm a code, save backup codes. */
export function TwoFactorSetup({ email }: { email: string }) {
  const formRef = useRef<HTMLFormElement>(null)
  const savedId = useId()
  const [step, setStep] = useState<Step>({ name: "password" })
  const [fieldError, setFieldError] = useState<string | undefined>()
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(false)

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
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
    const { data, error } = await authClient.twoFactor.enable({ password })
    setPending(false)
    if (error || !data || !("totpURI" in data) || !data.totpURI) {
      setFormError(
        error?.code === "INVALID_PASSWORD"
          ? "That password isn't right."
          : error
            ? authErrorMessage(error)
            : "Something went wrong. Try again.",
      )
      return
    }
    setStep({ name: "scan", totpURI: data.totpURI, backupCodes: data.backupCodes ?? [] })
  }

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || step.name !== "scan") return
    const parsed = totpCodeField.safeParse(
      String(new FormData(event.currentTarget).get("code") ?? ""),
    )
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message)
      focusFirstInvalid(formRef.current)
      return
    }
    setFieldError(undefined)
    setFormError(null)
    setPending(true)
    const { error } = await authClient.twoFactor.verifyTotp({ code: parsed.data })
    setPending(false)
    if (error) {
      setFormError(
        error.code === "INVALID_CODE"
          ? "That code didn't match. Codes change every 30 seconds; enter the current one."
          : authErrorMessage(error),
      )
      return
    }
    setStep({ name: "codes", backupCodes: step.backupCodes })
  }

  const current = STEPS.findIndex((item) => item.id === step.name)

  return (
    <div className="grid gap-6">
      <Stepper
        aria-label="Setup progress"
        steps={STEPS}
        current={current}
        orientation="horizontal"
      />

      {formError ? <FormAlert>{formError}</FormAlert> : null}

      {step.name === "password" ? (
        <form
          ref={formRef}
          method="post"
          noValidate
          onSubmit={submitPassword}
          className="grid max-w-sm gap-5"
        >
          <input
            type="email"
            name="username"
            autoComplete="username"
            value={email}
            readOnly
            hidden
          />
          <PasswordField
            label="Your password"
            name="password"
            autoComplete="current-password"
            autoFocus
            required
            hint="We ask again before changing security settings."
            error={fieldError}
          />
          <Button type="submit" loading={pending} className="w-fit">
            Continue
          </Button>
        </form>
      ) : null}

      {step.name === "scan" ? (
        <div className="grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
          <QrCode value={step.totpURI} />
          <div className="grid gap-5">
            <ol className="grid list-decimal gap-2 pl-5 text-sm leading-relaxed text-muted-foreground">
              <li>
                Open an authenticator app such as Google Authenticator, Microsoft Authenticator or
                1Password.
              </li>
              <li>Scan the QR code, or enter this key by hand:</li>
            </ol>
            <p className="w-fit rounded-md bg-muted px-3 py-2 font-mono text-sm tracking-wider break-all select-all">
              {readableSecret(step.totpURI)}
            </p>
            <form
              ref={formRef}
              method="post"
              noValidate
              onSubmit={submitCode}
              className="grid max-w-xs gap-4"
            >
              <TextField
                label="6-digit code from the app"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={7}
                placeholder="123 456"
                inputClassName="font-mono tracking-[0.25em]"
                error={fieldError}
              />
              <Button type="submit" loading={pending} className="w-fit">
                Verify and turn on
              </Button>
            </form>
          </div>
        </div>
      ) : null}

      {step.name === "codes" ? (
        <div className="grid max-w-xl gap-5">
          <FormAlert tone="success" title="Two-step verification is on">
            Save these backup codes now. If you lose your phone, each one lets you sign in once. You
            won’t see them again.
          </FormAlert>
          <BackupCodes codes={step.backupCodes} account={email} />
          <label htmlFor={savedId} className="flex items-center gap-2.5 text-sm">
            <input
              id={savedId}
              type="checkbox"
              checked={saved}
              onChange={(event) => setSaved(event.target.checked)}
              className="size-4 accent-(--brand)"
            />
            I’ve saved my backup codes somewhere safe
          </label>
          <Button
            className="w-fit"
            disabled={!saved}
            // Full navigation so every server component sees the new session.
            onClick={() => window.location.assign(ROLE_HOME.ADMIN)}
          >
            Continue to admin
          </Button>
        </div>
      ) : null}
    </div>
  )
}
