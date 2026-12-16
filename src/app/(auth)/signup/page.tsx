import type { Metadata, Route } from "next"
import { cookies } from "next/headers"
import Link from "next/link"
import { Suspense } from "react"

import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton"
import { AuthHeading } from "@/components/auth/auth-showcase"
import { SignupForm } from "@/components/auth/signup-form"
import { loginPath, REFERRAL_COOKIE, sanitizeNextPath } from "@/lib/auth-routes"
import { firstParam, type SearchParams } from "@/lib/search-params"
import { normalizeReferralCode } from "@/lib/validation/auth"
import { isGoogleEnabled } from "@/server/auth"

export const metadata: Metadata = {
  title: "Create a student account",
  description: "Join ClassRefer to get discounted coupons for partner coaching classes in Pune.",
  alternates: { canonical: "/signup" },
}

async function SignupFormWithParams({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams
  const next = sanitizeNextPath(firstParam(params.next))
  // ?ref= from a link, else the code a /r/CODE link kept in the browser.
  const fromLink = (await cookies()).get(REFERRAL_COOKIE)?.value
  const referralCode =
    normalizeReferralCode(firstParam(params.ref)) ?? normalizeReferralCode(fromLink) ?? ""
  return (
    <>
      <SignupForm googleEnabled={isGoogleEnabled} initialReferralCode={referralCode} next={next} />
      <p className="mt-8 border-t border-border pt-6 text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href={loginPath({ next }) as Route}
          className="rounded-sm font-medium text-foreground underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Sign in
        </Link>
      </p>
    </>
  )
}

export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  return (
    <>
      <AuthHeading
        title="Create your account"
        description="Free for students. Get coupons for partner classes and pay a lower fee."
      />
      <Suspense fallback={<AuthFormSkeleton fields={4} label="Loading sign-up form" />}>
        <SignupFormWithParams searchParams={searchParams} />
      </Suspense>
    </>
  )
}
