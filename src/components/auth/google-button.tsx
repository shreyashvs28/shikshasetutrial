"use client"

import { Button } from "@/components/ui/button"
import { usePending } from "@/hooks/use-pending"
import { authClient, authErrorMessage } from "@/lib/auth-client"
import {
  continuePath,
  LOGIN_PATH,
  REFERRAL_COOKIE,
  REFERRAL_COOKIE_MAX_AGE_SECONDS,
} from "@/lib/auth-routes"

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4">
      <path
        fill="#4285F4"
        d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.81Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.72-4.95H1.27v3.11A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.61H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.39l4.01-3.11Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.27 6.61l4.01 3.11C6.22 6.88 8.87 4.77 12 4.77Z"
      />
    </svg>
  )
}

/**
 * Google sign-in (students only; class and admin accounts are refused on the server).
 * Rendered only when Google keys are configured.
 */
export function GoogleButton({
  label = "Continue with Google",
  next,
  referralCode,
  onError,
}: {
  label?: string
  next?: string | null
  /** Carried through the Google redirect in a short-lived cookie (sign-up only). */
  referralCode?: () => string | undefined
  onError: (message: string) => void
}) {
  const [pending, setPending] = usePending()

  async function start() {
    setPending(true)
    const code = referralCode?.()
    const secure = location.protocol === "https:" ? "; Secure" : ""
    document.cookie = code
      ? `${REFERRAL_COOKIE}=${encodeURIComponent(code)}; Path=/; Max-Age=${REFERRAL_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`
      : `${REFERRAL_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`

    const { error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: continuePath(next),
      newUserCallbackURL: continuePath(),
      errorCallbackURL: LOGIN_PATH,
    })
    // On success the browser is already leaving for Google.
    if (error) {
      setPending(false)
      onError(
        authErrorMessage(
          error,
          "Google sign-in isn't available right now. Use email and password.",
        ),
      )
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      className="w-full"
      loading={pending}
      onClick={start}
    >
      <GoogleMark />
      {label}
    </Button>
  )
}

export function OrDivider() {
  return (
    <div aria-hidden className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      or
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}
