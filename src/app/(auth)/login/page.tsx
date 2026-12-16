import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton"
import { AuthHeading } from "@/components/auth/auth-showcase"
import { LoginForm, type LoginNotice } from "@/components/auth/login-form"
import { isSignInError, sanitizeNextPath, SIGN_IN_ERRORS } from "@/lib/auth-routes"
import { firstParam, type SearchParams } from "@/lib/search-params"
import { isGoogleEnabled } from "@/server/auth"

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false },
}

function noticeFor(error: string | null): LoginNotice | null {
  if (!error) return null
  if (isSignInError(error)) {
    const tone = error === "expired" || error === "admin_reauth" ? "info" : "error"
    return { tone, message: SIGN_IN_ERRORS[error] }
  }
  // Anything else comes back from the Google redirect (cancelled, state mismatch...).
  return { tone: "error", message: SIGN_IN_ERRORS.google_failed }
}

async function LoginFormWithParams({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams
  const next = sanitizeNextPath(firstParam(params.next))
  return (
    <>
      <LoginForm
        googleEnabled={isGoogleEnabled}
        next={next}
        notice={noticeFor(firstParam(params.error))}
      />
      <div className="mt-8 grid gap-2 border-t border-border pt-6 text-sm text-muted-foreground">
        <p>
          New to ClassRefer?{" "}
          <Link
            href={(next ? `/signup?${new URLSearchParams({ next })}` : "/signup") as Route}
            className="rounded-sm font-medium text-foreground underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            Create a student account
          </Link>
        </p>
        <p>Running a coaching class? Class logins are set up by the ClassRefer team.</p>
      </div>
    </>
  )
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <AuthHeading
        title="Welcome back"
        description="Sign in to see your coupons, admissions and wallet."
      />
      <Suspense fallback={<AuthFormSkeleton fields={2} label="Loading sign-in form" />}>
        <LoginFormWithParams searchParams={searchParams} />
      </Suspense>
    </>
  )
}
