import type { Metadata, Route } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { BackLink } from "@/components/admin/link-tabs"
import { PageHeader } from "@/components/layout/app-shell"
import { Card, CardContent } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { requireAdmin } from "@/server/auth/session"
import { db } from "@/server/db"

import { CourseForm } from "../../../_components/course-form"

export const metadata: Metadata = { title: "Add a course" }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default function NewCoursePage(props: PageProps<"/admin/classes/[id]/courses/new">) {
  return (
    <Suspense
      fallback={
        <LoadingRegion label="Loading form">
          <Skeleton className="h-[34rem] max-w-3xl rounded-xl" />
        </LoadingRegion>
      }
    >
      <NewCourse {...props} />
    </Suspense>
  )
}

async function NewCourse({ params }: PageProps<"/admin/classes/[id]/courses/new">) {
  await requireAdmin()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const partner = await db.classPartner.findUnique({
    where: { id },
    select: { id: true, name: true },
  })
  if (!partner) notFound()
  return (
    <div className="page-narrow stack-6">
      <BackLink href={`/admin/classes/${partner.id}#courses` as Route}>{partner.name}</BackLink>
      <PageHeader
        title="Add a course"
        description={`For ${partner.name}. Students see the fee with the class's discount taken off.`}
      />
      <Card>
        <CardContent>
          <CourseForm mode="create" partnerId={partner.id} />
        </CardContent>
      </Card>
    </div>
  )
}
