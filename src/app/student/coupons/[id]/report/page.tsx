import { ShieldCheckIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { StatusPill } from "@/components/brand/status-pill"
import { FormAlert } from "@/components/forms/form-alert"
import { BackLink } from "@/components/layout/back-link"
import { PageHeader } from "@/components/layout/app-shell"
import { Card, CardContent } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { type CouponStatus, isLapsed } from "@/lib/coupon-status"
import { DISPUTE_CATEGORY_META } from "@/lib/disputes"
import { formatDateTime } from "@/lib/format"
import { requireStudent } from "@/server/auth/session"
import { getStudentCoupon } from "@/server/queries/student-coupon"

import { ReportProblemForm } from "./_components/report-problem-form"

export const metadata: Metadata = { title: "Report a problem", robots: { index: false } }

export default function ReportProblemPage(props: PageProps<"/student/coupons/[id]/report">) {
  return (
    <div className="page-narrow stack-6">
      <Suspense
        fallback={
          <LoadingRegion label="Loading" className="grid gap-6">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-9 w-64" />
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-96 rounded-xl" />
          </LoadingRegion>
        }
      >
        <ReportView {...props} />
      </Suspense>
    </div>
  )
}

async function ReportView({ params }: PageProps<"/student/coupons/[id]/report">) {
  const { profile } = await requireStudent()
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const enrollment = await getStudentCoupon(profile.id, id)
  if (!enrollment?.coupon) notFound()

  const { coupon, course, partner } = enrollment
  const status: CouponStatus = isLapsed(enrollment, new Date().getTime())
    ? "EXPIRED"
    : enrollment.status
  const couponHref = `/student/coupons/${enrollment.id}` as Route
  const open = enrollment.disputes.find((dispute) => dispute.status === "OPEN")

  return (
    <>
      <BackLink href={couponHref}>Back to the coupon</BackLink>

      <PageHeader
        title="Report a problem"
        description="Tell the ClassRefer team what went wrong. We look into every report and reply to you."
      />

      <Card size="sm">
        <CardContent className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-eyebrow font-medium text-muted-foreground uppercase">
              {partner.name} · {partner.locality}
            </p>
            <p className="mt-1 font-semibold text-balance">{course.title}</p>
            <p className="mt-0.5 font-mono text-meta tracking-wide text-muted-foreground">
              {coupon.code}
            </p>
          </div>
          <StatusPill status={status} size="sm" />
        </CardContent>
      </Card>

      {open ? (
        <FormAlert tone="info" title="You’ve already reported a problem with this coupon">
          <p>
            “{DISPUTE_CATEGORY_META[open.category].label}”, sent {formatDateTime(open.createdAt)}.
            The team is looking into it and will reply on the coupon page. You can send another
            report once this one is closed.
          </p>
          <p className="mt-2">
            <Link
              href={`${couponHref}#problem-reports` as Route}
              className="font-medium text-foreground underline underline-offset-4"
            >
              See your report
            </Link>
          </p>
        </FormAlert>
      ) : (
        <>
          <div className="flex gap-3 rounded-lg border border-border bg-muted/50 px-3.5 py-3 text-sm">
            <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <p className="leading-snug text-muted-foreground">
              This goes only to the ClassRefer team, not to {partner.name}. Reporting doesn’t change
              your coupon or its status. We reply on the coupon page and in your notifications.
            </p>
          </div>
          <ReportProblemForm enrollmentId={enrollment.id} cancelHref={couponHref} />
        </>
      )}
    </>
  )
}
