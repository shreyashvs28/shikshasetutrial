import type { Metadata } from "next"
import { Suspense } from "react"

import { BackLink } from "@/components/admin/link-tabs"
import { VerifyEmailBanner } from "@/components/auth/verify-email-banner"
import { PageHeader } from "@/components/layout/app-shell"
import { EmailSettingsForm } from "@/components/notifications/email-settings-form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { requireStudent } from "@/server/auth/session"
import { channelPreferences } from "@/server/notifications/preferences"

export const metadata: Metadata = { title: "Email settings" }

export default function EmailSettingsPage() {
  return (
    <div className="page-narrow stack-6">
      <BackLink href="/student/notifications">Notifications</BackLink>
      <PageHeader
        title="Email settings"
        description="Choose which updates also come by email. Everything always shows up under the bell, in the app."
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading your settings">
            <Skeleton className="h-80 rounded-xl" />
          </LoadingRegion>
        }
      >
        <Settings />
      </Suspense>
    </div>
  )
}

async function Settings() {
  const { user } = await requireStudent()
  const values = await channelPreferences(user.id, "EMAIL")
  return (
    <div className="grid gap-6">
      {!user.emailVerified ? <VerifyEmailBanner email={user.email} /> : null}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Email</h2>
          </CardTitle>
          <CardDescription>
            {user.emailVerified ? (
              <>
                Sent to <span className="font-medium break-all text-foreground">{user.email}</span>.
              </>
            ) : (
              <>
                Not sent yet:{" "}
                <span className="font-medium break-all text-foreground">{user.email}</span>{" "}
                isn&apos;t confirmed, so we only show updates in the app.
              </>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EmailSettingsForm values={values} disabled={!user.emailVerified} />
        </CardContent>
      </Card>
    </div>
  )
}
