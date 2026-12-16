"use client"

import { type FormEvent, useRef, useState } from "react"

import { GoogleButton, OrDivider } from "@/components/auth/google-button"
import { FormAlert } from "@/components/forms/form-alert"
import { focusFirstInvalid, PasswordField, TextField } from "@/components/forms/fields"
import { Button } from "@/components/ui/button"
import { usePending } from "@/hooks/use-pending"
import { authClient, authErrorMessage } from "@/lib/auth-client"
import { continuePath, REFERRAL_COOKIE } from "@/lib/auth-routes"
import {
  fieldErrors,
  NAME_MAX_LENGTH,
  normalizeReferralCode,
  PASSWORD_RULES,
  signUpSchema,
} from "@/lib/validation/auth"

export function SignupForm({
  googleEnabled,
  initialReferralCode,
  next,
}: {
  googleEnabled: boolean
  initialReferralCode: string
  /** Where to go after sign-up, e.g. the class page the student came from. */
  next: string | null
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const referralRef = useRef<HTMLInputElement>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = usePending()

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const parsed = signUpSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)))
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      setFormError(null)
      focusFirstInvalid(formRef.current)
      return
    }

    setErrors({})
    setFormError(null)
    setPending(true)
    // Includes referralCode, which is not a user column: the server validates it in a
    // before-hook and records the referral once the account exists. It is always sent,
    // empty when the field was cleared, so the field wins over a code a /r/ link kept.
    // callbackURL is where the email-verification link lands after confirming.
    const body = {
      ...parsed.data,
      referralCode: parsed.data.referralCode ?? "",
      callbackURL: continuePath(),
    }
    const { error } = await authClient.signUp.email(body)
    if (error) {
      setPending(false)
      if (error.code === "INVALID_REFERRAL_CODE") {
        setErrors({ referralCode: authErrorMessage(error) })
        focusFirstInvalid(formRef.current)
      } else {
        setFormError(authErrorMessage(error))
      }
      return
    }
    // The code a /r/ link kept has been used (or replaced by what was typed).
    document.cookie = `${REFERRAL_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
    window.location.assign(continuePath(next))
  }

  return (
    <div className="grid gap-6">
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      {googleEnabled ? (
        <div>
          <GoogleButton
            label="Sign up with Google"
            next={next}
            referralCode={() => normalizeReferralCode(referralRef.current?.value) ?? undefined}
            onError={setFormError}
          />
          <OrDivider />
        </div>
      ) : null}

      <form ref={formRef} method="post" noValidate onSubmit={onSubmit} className="grid gap-5">
        <TextField
          label="Full name"
          name="name"
          autoComplete="name"
          maxLength={NAME_MAX_LENGTH}
          required
          error={errors.name}
        />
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
          autoComplete="new-password"
          minLength={PASSWORD_RULES.min}
          maxLength={PASSWORD_RULES.max}
          required
          hint={`At least ${PASSWORD_RULES.min} characters. A short phrase is easy to remember.`}
          error={errors.password}
        />
        <TextField
          ref={referralRef}
          label={
            <>
              Referral code <span className="font-normal text-muted-foreground">(optional)</span>
            </>
          }
          name="referralCode"
          defaultValue={initialReferralCode}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          inputClassName="font-mono uppercase placeholder:normal-case placeholder:font-sans"
          placeholder="From a friend, e.g. AARAV7K2Q"
          error={errors.referralCode}
        />
        <Button type="submit" size="lg" className="mt-1 w-full" loading={pending}>
          Create account
        </Button>
        <p className="text-center text-xs leading-snug text-muted-foreground">
          To keep referral rewards fair, we note an ID for this device when you sign up and sign in.
          We store only a scrambled version of it.
        </p>
      </form>
    </div>
  )
}
