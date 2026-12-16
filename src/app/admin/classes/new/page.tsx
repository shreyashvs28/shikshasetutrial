import type { Metadata } from "next"
import { Suspense } from "react"

import { BackLink } from "@/components/admin/link-tabs"
import { PageHeader } from "@/components/layout/app-shell"
import { Card, CardContent } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { requireAdmin } from "@/server/auth/session"

import { ClassForm } from "../_components/class-form"

export const metadata: Metadata = { title: "Add a class" }

export default function NewClassPage() {
  return (
    <div className="page-narrow stack-6">
      <BackLink href="/admin/classes">All classes</BackLink>
      <PageHeader
        title="Add a class"
        description="The class starts as pending review: students can't see it until you approve it. Add its courses and logins from its page."
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading form">
            <Skeleton className="h-[40rem] max-w-3xl rounded-xl" />
          </LoadingRegion>
        }
      >
        <NewClass />
      </Suspense>
    </div>
  )
}

async function NewClass() {
  await requireAdmin()
  return (
    <Card>
      <CardContent>
        <ClassForm mode="create" />
      </CardContent>
    </Card>
  )
}
