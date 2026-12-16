"use client"

import { TriangleAlertIcon } from "lucide-react"
import Link from "next/link"
import { useEffect } from "react"

import { SiteHeader } from "@/components/layout/site-header"
import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"
import { reportClientError } from "@/lib/client-errors"

export default function ErrorBoundary({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
    reportClientError(error, "boundary")
  }, [error])

  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined

  return (
    <>
      <SiteHeader />
      <main id="main" className="page-container grid min-h-[70dvh] place-items-center py-16">
        <EmptyState
          icon={TriangleAlertIcon}
          titleAs="h1"
          title="Something went wrong"
          description={
            <>
              <p>We couldn’t load this page. Your data is safe. Try again in a moment.</p>
              {digest ? (
                <p className="mt-2 font-mono text-xs">
                  Reference: <span className="select-all">{digest}</span>
                </p>
              ) : null}
            </>
          }
          action={
            <>
              <Button onClick={() => retry()}>Try again</Button>
              <Button variant="outline" nativeButton={false} render={<Link href="/" />}>
                Go home
              </Button>
            </>
          }
        />
      </main>
    </>
  )
}
