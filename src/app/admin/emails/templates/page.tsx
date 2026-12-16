import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { BackLink } from "@/components/admin/link-tabs"
import { PageHeader } from "@/components/layout/app-shell"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { CATEGORY_META, NOTIFICATION_CATEGORY } from "@/lib/notifications"
import { firstParam } from "@/lib/search-params"
import { cn } from "@/lib/utils"
import { requireAdmin } from "@/server/auth/session"
import { EMAIL_SAMPLES, renderSample } from "@/server/email/samples"

export const metadata: Metadata = { title: "Email templates" }

export default function EmailTemplatesPage(props: PageProps<"/admin/emails/templates">) {
  return (
    <>
      <BackLink href="/admin/emails">Emails</BackLink>
      <PageHeader
        title="Email templates"
        description="Every notification email with sample data, rendered by the same code that sends them. Links in the previews point at this app."
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading previews" className="grid gap-4 lg:grid-cols-[14rem_1fr]">
            <Skeleton className="h-96 rounded-xl" />
            <Skeleton className="h-[40rem] rounded-xl" />
          </LoadingRegion>
        }
      >
        <Previews {...props} />
      </Suspense>
    </>
  )
}

async function Previews({ searchParams }: PageProps<"/admin/emails/templates">) {
  await requireAdmin()
  const wanted = firstParam((await searchParams).email)
  const sample = EMAIL_SAMPLES.find((item) => item.id === wanted) ?? EMAIL_SAMPLES[0]!
  const email = renderSample(sample)
  const category = NOTIFICATION_CATEGORY[sample.type]

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <nav aria-label="Email templates">
        <ul className="grid gap-0.5">
          {EMAIL_SAMPLES.map((item) => {
            const current = item.id === sample.id
            return (
              <li key={item.id}>
                <Link
                  href={`/admin/emails/templates?email=${item.id}` as Route}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "flex h-9 items-center rounded-lg px-3 text-sm font-medium outline-hidden transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                    current
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                  )}
                >
                  {item.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
      <div className="grid min-w-0 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{email.subject}</h2>
            </CardTitle>
            <p className="text-meta text-muted-foreground">
              {category ? `Category: ${CATEGORY_META[category].label}` : null}
            </p>
          </CardHeader>
          <CardContent>
            {/* Sandboxed with no permissions: the email's HTML can't run scripts or navigate this page. */}
            <iframe
              title={`Preview: ${email.subject}`}
              srcDoc={email.html}
              sandbox=""
              className="h-[46rem] w-full rounded-lg border border-border bg-white"
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Plain-text version</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-lg bg-muted p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
              {email.text}
            </pre>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
