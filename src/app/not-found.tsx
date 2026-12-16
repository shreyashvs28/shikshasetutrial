import { CompassIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { SiteHeader } from "@/components/layout/site-header"
import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false },
}

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page-container grid min-h-[70dvh] place-items-center py-16">
        <EmptyState
          icon={CompassIcon}
          titleAs="h1"
          title="This page doesn’t exist"
          description="The link may be old or mistyped. Head back home and pick up from there."
          action={
            <Button nativeButton={false} render={<Link href="/" />}>
              Back to home
            </Button>
          }
        />
      </main>
    </>
  )
}
