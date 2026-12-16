import { LinkIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton"
import { AuthHeading } from "@/components/auth/auth-showcase"
import { ResetPasswordForm } from "@/components/auth/reset-password-form"
import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"
import { firstParam, type SearchParams } from "@/lib/search-params"

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false },
  // The URL carries a one-time token; never leak it in the Referer header.
  referrer: "no-referrer",
}

async function ResetPasswordContent({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams
  const token = firstParam(params.token)
  const isInvite = firstParam(params.mode) === "invite"
  // Better Auth redirects here with ?error=INVALID_TOKEN for expired or used links.
  const invalid = !token || firstParam(params.error) !== null

  if (invalid) {
    return (
      <EmptyState
        icon={LinkIcon}
        variant="dashed"
        titleAs="h1"
        title={isInvite ? "This invite link has expired" : "This link has expired"}
        description={
          isInvite
            ? "Invite links work for 1 hour and only once. Ask the ClassRefer team to send a new invite, or reset your password with your work email."
            : "Reset links work for 1 hour and only once. Request a new one and use the latest email."
        }
        action={
          <Button nativeButton={false} render={<Link href="/forgot-password" />}>
            Request a new link
          </Button>
        }
      />
    )
  }

  return (
    <>
      <AuthHeading
        title={isInvite ? "Activate your class account" : "Choose a new password"}
        description={
          isInvite
            ? "You’ve been invited to manage admissions on ClassRefer. Choose a password to finish setting up."
            : "Pick something you don’t use on other sites."
        }
      />
      <ResetPasswordForm token={token} isInvite={isInvite} />
    </>
  )
}

export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <Suspense fallback={<AuthFormSkeleton fields={2} label="Loading password form" />}>
      <ResetPasswordContent searchParams={searchParams} />
    </Suspense>
  )
}
