import { TicketIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { EnrollmentCard } from "@/components/student/enrollment-card"
import { Button } from "@/components/ui/button"
import { Pager, parsePage } from "@/components/ui/pager"
import { firstParam } from "@/lib/search-params"
import { requireStudent } from "@/server/auth/session"
import { listStudentEnrollments, requestTime } from "@/server/queries/student-dashboard"

import { EnrollmentListSkeleton } from "../_components/dashboard-sections"

export const metadata: Metadata = { title: "Your coupons" }

const pageHref = (page: number) =>
  (page > 1 ? `/student/coupons?page=${page}` : "/student/coupons") as Route

/** Every coupon the student has had, newest first, each with its timeline. */
export default function StudentCouponsPage(props: PageProps<"/student/coupons">) {
  return (
    <div className="stack-6">
      <PageHeader
        title="Your coupons"
        description="Every coupon you’ve had, newest first, with where each one has got to. Report a problem on any of them."
        actions={
          <Button variant="brand" nativeButton={false} render={<Link href="/classes" />}>
            <TicketIcon aria-hidden />
            Find classes
          </Button>
        }
      />
      <Suspense fallback={<EnrollmentListSkeleton count={3} label="Loading your coupons" />}>
        <CouponHistory {...props} />
      </Suspense>
    </div>
  )
}

async function CouponHistory({ searchParams }: PageProps<"/student/coupons">) {
  const { profile } = await requireStudent()
  const page = parsePage(firstParam((await searchParams).page))
  const now = requestTime()
  const { items, total, pages } = await listStudentEnrollments(profile.id, page)

  if (total === 0) {
    return (
      <EmptyState
        icon={TicketIcon}
        variant="dashed"
        title="No coupons yet"
        description="Find a partner class, pick a course and get a coupon. It appears here with its progress."
        action={
          <Button variant="brand" nativeButton={false} render={<Link href="/classes" />}>
            Browse classes
          </Button>
        }
      />
    )
  }
  if (items.length === 0) {
    return (
      <EmptyState
        icon={TicketIcon}
        variant="muted"
        size="sm"
        title="No coupons on this page"
        description={`You have ${total} coupon${total === 1 ? "" : "s"} in total.`}
        action={
          <Button variant="outline" nativeButton={false} render={<Link href={pageHref(1)} />}>
            Go to the first page
          </Button>
        }
      />
    )
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {total} coupon{total === 1 ? "" : "s"}
      </p>
      <ul className="grid grid-cols-1 gap-3">
        {items.map((enrollment) => (
          <li key={enrollment.id}>
            <EnrollmentCard enrollment={enrollment} now={now.getTime()} headingLevel="h2" />
          </li>
        ))}
      </ul>
      <Pager page={page} pages={pages} href={pageHref} className="mt-2" />
    </div>
  )
}
