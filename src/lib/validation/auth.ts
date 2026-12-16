/**
 * Validation shared by the auth forms (browser) and the server (hooks, actions).
 * Messages are written for the person filling in the form.
 */
import "@/lib/zod-config"

import { z } from "zod"

import { REFERRAL_CODE_PATTERN } from "@/lib/codes"

export const PASSWORD_RULES = { min: 10, max: 128 } as const
export const NAME_MAX_LENGTH = 120
export const EMAIL_MAX_LENGTH = 254

/** Accepts "aarav-7k2q", " AARAV7K2Q " etc. Returns null if it can't be a code. */
export function normalizeReferralCode(input: unknown): string | null {
  if (typeof input !== "string") return null
  const code = input.toUpperCase().replace(/[\s-]/g, "")
  return REFERRAL_CODE_PATTERN.test(code) ? code : null
}

export const emailField = z
  .string()
  .trim()
  .min(1, { error: "Enter your email address." })
  .max(EMAIL_MAX_LENGTH, { error: "That email address is too long." })
  .pipe(z.email({ error: "Enter a valid email address, like name@example.com." }))
  .transform((email) => email.toLowerCase())

/**
 * Control characters, zero-width characters and text-direction overrides. Names are
 * shown to classes, admins and in emails and CSV files, where these could hide or
 * reorder text.
 */
// U+200C and U+200D (zero-width non-joiner and joiner) are allowed: names written in
// Devanagari and other Indic scripts use them.
export const INVISIBLE_CHARACTERS =
  /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/

export const nameField = z
  .string({ error: "Enter your full name." })
  .trim()
  .min(1, { error: "Enter your full name." })
  .max(NAME_MAX_LENGTH, { error: `Use at most ${NAME_MAX_LENGTH} characters.` })
  .refine((name) => !INVISIBLE_CHARACTERS.test(name), {
    error: "Use only letters, spaces and ordinary punctuation in the name.",
  })

/** A password being chosen (sign-up, reset). Signing in only checks it isn't empty. */
export const newPasswordField = z
  .string()
  .min(PASSWORD_RULES.min, { error: `Use at least ${PASSWORD_RULES.min} characters.` })
  .max(PASSWORD_RULES.max, { error: `Use at most ${PASSWORD_RULES.max} characters.` })

export const signInSchema = z.object({
  email: emailField,
  password: z.string().min(1, { error: "Enter your password." }),
})

export const signUpSchema = z.object({
  name: nameField,
  email: emailField,
  password: newPasswordField,
  referralCode: z
    .string()
    .trim()
    .optional()
    .transform((value, ctx) => {
      if (!value) return undefined
      const code = normalizeReferralCode(value)
      if (!code) {
        ctx.addIssue({
          code: "custom",
          message: "Referral codes look like AARAV7K2Q. Check it, or leave it empty.",
        })
        return z.NEVER
      }
      return code
    }),
})

export const forgotPasswordSchema = z.object({ email: emailField })

export const resetPasswordSchema = z
  .object({ password: newPasswordField, confirmPassword: z.string() })
  .refine((values) => values.password === values.confirmPassword, {
    path: ["confirmPassword"],
    error: "The passwords don't match.",
  })

/** 6-digit code from an authenticator app. Spaces are allowed ("123 456"). */
export const totpCodeField = z
  .string()
  .transform((value) => value.replace(/\s/g, ""))
  .pipe(
    z.string().regex(/^\d{6}$/, { error: "Enter the 6-digit code from your authenticator app." }),
  )

export const backupCodeField = z
  .string()
  .trim()
  .min(1, { error: "Enter one of your backup codes." })
  .max(64, { error: "That doesn't look like a backup code." })

/** First message per field, for showing next to each input. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const flat = z.flattenError(error).fieldErrors as Record<string, string[] | undefined>
  const result: Record<string, string> = {}
  for (const [field, messages] of Object.entries(flat)) {
    if (messages?.[0]) result[field] = messages[0]
  }
  return result
}
