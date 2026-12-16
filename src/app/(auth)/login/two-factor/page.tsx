import type { Metadata } from "next"
import { Suspense } from "react"

import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton"
import { AuthHeading } from "@/components/auth/auth-showcase"
import { TwoFactorForm } from "@/components/auth/two-factor-form"
import { sanitizeNextPath } from "@/lib/auth-routes"
import { firstParam, type SearchParams } from "@/lib/search-params"

export const metadata: Metadata = {
  title: "Two-step verification",
  robots: { index: false },
}

async function TwoFactorFormWithParams({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams
  return <TwoFactorForm next={sanitizeNextPath(firstParam(params.next))} />
}

export default function TwoFactorPage({ searchParams }: PageProps<"/login/two-factor">) {
  return (
    <>
      <AuthHeading
        title="Two-step verification"
        description="Your password was right. Confirm it's you with a code from your authenticator app."
      />
      <Suspense fallback={<AuthFormSkeleton fields={1} label="Loading verification form" />}>
        <TwoFactorFormWithParams searchParams={searchParams} />
      </Suspense>
    </>
  )
}
