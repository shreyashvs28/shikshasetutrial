"use client"

import { inferAdditionalFields, twoFactorClient } from "better-auth/client/plugins"
import { createAuthClient } from "better-auth/react"

import type { auth } from "@/server/auth"

/**
 * Browser client for /api/auth. Same origin, so no baseURL is needed.
 * The login form handles the two-factor step itself (to keep `next`), so the
 * plugin's automatic redirect is not configured.
 */
export const authClient = createAuthClient({
  plugins: [inferAdditionalFields<typeof auth>(), twoFactorClient()],
})

type AuthClientError = {
  code?: string | undefined
  message?: string | undefined
  status: number
  statusText?: string
}

/** User-facing text for a failed auth request. Never reveals whether an email exists. */
export function authErrorMessage(
  error: AuthClientError,
  fallback = "Something went wrong. Try again.",
): string {
  if (error.status === 429) {
    return error.code === "EMAIL_RATE_LIMITED"
      ? "Too many attempts for this email. Wait a few minutes, then try again."
      : "Too many attempts. Wait a minute, then try again."
  }
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
    case "INVALID_PASSWORD":
    case "USER_NOT_FOUND":
    case "CREDENTIAL_ACCOUNT_NOT_FOUND":
      return "That email and password don't match. Check them, or reset your password."
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Sign in, or reset your password."
    case "PASSWORD_TOO_SHORT":
      return "Use at least 10 characters for your password."
    case "PASSWORD_TOO_LONG":
      return "Use at most 128 characters for your password."
    case "INVALID_EMAIL":
      return "Enter a valid email address."
    case "INVALID_TOKEN":
    case "TOKEN_EXPIRED":
      return "This link has expired or was already used. Request a new one."
    case "INVALID_CODE":
      return "That code didn't work. Check your authenticator app and try again."
    case "INVALID_TWO_FACTOR_COOKIE":
      return "This sign-in attempt timed out. Sign in with your password again."
    case "INVALID_BACKUP_CODE":
      return "That backup code didn't work. Each code can be used once."
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
    case "ACCOUNT_TEMPORARILY_LOCKED":
      return "Too many wrong codes. Wait a few minutes, then sign in again."
    case "TOTP_ALREADY_ENABLED":
      return "Two-factor authentication is already on for this account."
    case "INVALID_NAME":
    case "INVALID_REFERRAL_CODE":
      return error.message ?? fallback
    default:
      return fallback
  }
}
