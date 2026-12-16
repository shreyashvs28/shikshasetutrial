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

export const metadata: Metadata = { title: "Edit course" }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default function EditCoursePage(props: PageProps<"/admin/classes/[id]/courses/[courseId]">) {
  return (
    <Suspense
      fallback={
        <LoadingRegion label="Loading course">
          <Skeleton className="h-[34rem] max-w-3xl rounded-xl" />
        </LoadingRegion>
      }
    >
      <EditCourse {...props} />
    </Suspense>
  )
}

async function EditCourse({ params }: PageProps<"/admin/classes/[id]/courses/[courseId]">) {
  await requireAdmin()
  const { id, courseId } = await params
  if (!UUID.test(id) || !UUID.test(courseId)) notFound()
  const course = await db.course.findFirst({
    where: { id: courseId, partnerId: id },
    include: { partner: { select: { id: true, name: true } } },
  })
  if (!course) notFound()
  return (
    <div className="page-narrow stack-6">
      <BackLink href={`/admin/classes/${course.partner.id}#courses` as Route}>
        {course.partner.name}
      </BackLink>
      <PageHeader
        title="Edit course"
        description={`${course.title}. Open or close it for coupons from the class page.`}
      />
      <Card>
        <CardContent>
          <CourseForm
            mode="edit"
            partnerId={course.partner.id}
            courseId={course.id}
            initial={{
              title: course.title,
              description: course.description ?? "",
              examTrack: course.examTrack,
              mode: course.mode,
              durationMonths: String(course.durationMonths),
              baseFeePaise: String(course.baseFeePaise / 100),
              batchStartsOn: course.batchStartsOn
                ? course.batchStartsOn.toISOString().slice(0, 10)
                : "",
            }}
          />
        </CardContent>
      </Card>
    </div>
  )
}
