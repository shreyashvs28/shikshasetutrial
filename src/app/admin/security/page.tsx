import { ShieldAlertIcon, ShieldCheckIcon } from "lucide-react"
import type { Metadata } from "next"
import { Suspense } from "react"

import { RegenerateBackupCodes } from "@/components/auth/regenerate-backup-codes"
import { TwoFactorSetup } from "@/components/auth/two-factor-setup"
import { FormAlert } from "@/components/forms/form-alert"
import { PageHeader } from "@/components/layout/app-shell"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { requireAdmin } from "@/server/auth/session"

export const metadata: Metadata = { title: "Security" }

export default function AdminSecurityPage() {
  return (
    <div className="page-narrow stack-6">
      <PageHeader
        title="Security"
        description="Admin accounts must use two-step verification. Each sign-in needs your password and a code from your authenticator app."
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading security settings">
            <Skeleton className="h-80 rounded-xl" />
          </LoadingRegion>
        }
      >
        <SecuritySettings />
      </Suspense>
    </div>
  )
}

async function SecuritySettings() {
  // The one admin page open before 2FA is on: it's where 2FA gets turned on.
  const { user } = await requireAdmin({ allowWithoutTwoFactor: true })

  if (!user.twoFactorEnabled) {
    return (
      <div className="stack-6">
        <FormAlert tone="info" title="Turn on two-step verification to continue">
          The rest of the admin area opens once your authenticator app is set up.
        </FormAlert>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlertIcon className="size-4 text-warning" aria-hidden />
              <h2>Set up an authenticator app</h2>
            </CardTitle>
            <CardDescription>Takes about a minute. You’ll need your phone.</CardDescription>
          </CardHeader>
          <CardContent>
            <TwoFactorSetup email={user.email} />
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheckIcon className="size-4 text-success" aria-hidden />
            <h2>Two-step verification is on</h2>
          </CardTitle>
          <CardDescription>
            Your authenticator app is linked to {user.email}. Two-step verification can’t be turned
            off for admin accounts.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed text-muted-foreground">
          Lost your phone? Sign in with a backup code. Moving to a new authenticator app needs a
          reset by the technical team.
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Backup codes</h2>
          </CardTitle>
          <CardDescription>
            Used or lost some? Create a new set. The old codes stop working straight away.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RegenerateBackupCodes email={user.email} />
        </CardContent>
      </Card>
    </div>
  )
}
