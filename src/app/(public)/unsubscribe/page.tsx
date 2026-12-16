import { MailXIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { UnsubscribeForm } from "@/components/notifications/unsubscribe-form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { CATEGORY_META, EMAIL_SETTINGS_PATH } from "@/lib/notifications"
import { firstParam } from "@/lib/search-params"
import { readUnsubscribeToken } from "@/server/notifications/unsubscribe"

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
}

/** Where an email's "Stop … emails" link goes. Works without signing in. */
export default function UnsubscribePage(props: PageProps<"/unsubscribe">) {
  return (
    <div className="page-container grid justify-items-center py-16 sm:py-24">
      <Card className="w-full max-w-lg">
        <Suspense
          fallback={
            <LoadingRegion label="Loading">
              <CardContent>
                <Skeleton className="h-40 rounded-lg" />
              </CardContent>
            </LoadingRegion>
          }
        >
          <Unsubscribe {...props} />
        </Suspense>
      </Card>
    </div>
  )
}

async function Unsubscribe({ searchParams }: PageProps<"/unsubscribe">) {
  const token = firstParam((await searchParams).t) ?? ""
  const scope = readUnsubscribeToken(token)

  if (!scope) {
    return (
      <>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MailXIcon className="size-5 text-muted-foreground" aria-hidden />
            <h1>This link doesn&apos;t work</h1>
          </CardTitle>
          <CardDescription>
            It may have been cut short when it was copied. Use the link at the bottom of one of our
            emails, or sign in and change your{" "}
            <Link
              href={EMAIL_SETTINGS_PATH}
              className="font-medium text-brand-ink underline-offset-4 hover:underline"
            >
              email settings
            </Link>
            .
          </CardDescription>
        </CardHeader>
      </>
    )
  }

  const category = CATEGORY_META[scope.category]
  return (
    <>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MailXIcon className="size-5 text-muted-foreground" aria-hidden />
          <h1>Stop these emails?</h1>
        </CardTitle>
        <CardDescription>
          {category.label}: {category.description}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <UnsubscribeForm token={token} categoryLabel={category.label} />
      </CardContent>
    </>
  )
}
