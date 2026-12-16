import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import {
  ActiveCoupons,
  EnrollmentListSkeleton,
  Greeting,
  GreetingSkeleton,
  NotificationsPanel,
  NotificationsPanelSkeleton,
  PastEnrollments,
  ReferralsPanel,
  ReferralsPanelSkeleton,
  SectionHeading,
  SummaryStats,
  SummaryStatsSkeleton,
  WalletPanel,
  WalletPanelSkeleton,
} from "./_components/dashboard-sections"

export const metadata: Metadata = { title: "Overview" }

const linkClass =
  "rounded-sm text-sm font-medium text-brand-ink underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"

/**
 * The student dashboard. Headings and layout are static; every section streams in on
 * its own behind a skeleton of the same shape.
 */
export default function StudentHomePage() {
  return (
    <div className="stack-8">
      <Suspense fallback={<GreetingSkeleton />}>
        <Greeting />
      </Suspense>

      <Suspense fallback={<SummaryStatsSkeleton />}>
        <SummaryStats />
      </Suspense>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-6">
        <div className="grid min-w-0 grid-cols-1 content-start gap-8">
          <section aria-labelledby="active-coupons" className="grid grid-cols-1 gap-4">
            <SectionHeading
              id="active-coupons"
              title="Active coupons"
              action={
                <Link href="/student/coupons" className={linkClass}>
                  All coupons
                </Link>
              }
            />
            <Suspense fallback={<EnrollmentListSkeleton label="Loading active coupons" />}>
              <ActiveCoupons />
            </Suspense>
          </section>

          <section aria-labelledby="past-coupons" className="grid grid-cols-1 gap-4">
            <SectionHeading id="past-coupons" title="Recently finished" />
            <Suspense
              fallback={<EnrollmentListSkeleton count={1} label="Loading finished coupons" />}
            >
              <PastEnrollments />
            </Suspense>
          </section>
        </div>

        <div className="grid min-w-0 grid-cols-1 content-start gap-4">
          <div id="notifications">
            <Suspense fallback={<NotificationsPanelSkeleton />}>
              <NotificationsPanel />
            </Suspense>
          </div>
          <div id="wallet">
            <Suspense fallback={<WalletPanelSkeleton />}>
              <WalletPanel />
            </Suspense>
          </div>
          <div id="referrals">
            <Suspense fallback={<ReferralsPanelSkeleton />}>
              <ReferralsPanel />
            </Suspense>
          </div>
        </div>
      </div>
    </div>
  )
}
