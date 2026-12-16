import { ArrowRightIcon, FlagIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"

import { CouponTimeline } from "@/components/brand/coupon-timeline"
import { StatusPill } from "@/components/brand/status-pill"
import { NAV_FORWARD } from "@/components/motion/transitions"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { type CouponStatus, isLapsed } from "@/lib/coupon-status"
import { DISPUTE_STATUS_META } from "@/lib/disputes"
import { formatDate, formatDateTime, formatINR } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { EnrollmentCardData } from "@/server/queries/student-dashboard"

const DAY_MS = 24 * 60 * 60 * 1000

function eventAt(enrollment: EnrollmentCardData, status: CouponStatus) {
  return enrollment.history.findLast((event) => event.toStatus === status)?.createdAt
}

/** One line on where the journey is and what happens next. */
function statusLine(enrollment: EnrollmentCardData, status: CouponStatus, now: number): string {
  const { coupon } = enrollment
  const on = (target: CouponStatus) => {
    const at = eventAt(enrollment, target)
    return at ? ` on ${formatDate(at)}` : ""
  }
  switch (status) {
    case "COUPON_ISSUED": {
      if (!coupon) return "Coupon issued."
      const days = Math.floor((coupon.expiresAt.getTime() - now) / DAY_MS)
      const left = days >= 2 ? `${days} days left` : days === 1 ? "1 day left" : "expires today"
      return `Valid until ${formatDateTime(coupon.expiresAt)}, ${left}. Show it at the front desk.`
    }
    case "APPLIED":
      return `Verified at the class${on("APPLIED")}. They confirm your admission next.`
    case "ADMITTED":
      return coupon
        ? `Admitted${on("ADMITTED")}. Pay ${formatINR(coupon.finalFeePaise)} at the class to finish.`
        : `Admitted${on("ADMITTED")}.`
    case "FEE_PAID":
      return coupon
        ? `Fee paid${on("FEE_PAID")}. You saved ${formatINR(coupon.discountPaise)}.`
        : `Fee paid${on("FEE_PAID")}.`
    case "EXPIRED":
      return coupon
        ? `Expired unused on ${formatDate(coupon.expiresAt)}. You can get a new one.`
        : "Expired unused."
    case "REJECTED":
      return `The class declined this application${on("REJECTED")}.`
    case "CANCELLED":
      return `Cancelled${on("CANCELLED")}.`
  }
}

/**
 * A student's enrollment: class, course, coupon, its timeline and next step, with
 * "Open coupon" and "Report a problem". Used on the dashboard and /student/coupons.
 */
export function EnrollmentCard({
  enrollment,
  now,
  headingLevel: Heading = "h3",
}: {
  enrollment: EnrollmentCardData
  /** Request time (ms), so every card on a page agrees on what has expired. */
  now: number
  headingLevel?: "h2" | "h3"
}) {
  const { coupon, course, partner } = enrollment
  const lapsed = isLapsed(enrollment, now)
  const status: CouponStatus = lapsed ? "EXPIRED" : enrollment.status
  const usable = status === "COUPON_ISSUED"
  const href = `/student/coupons/${enrollment.id}` as Route
  const dispute = enrollment.disputes[0]
  const openReport = dispute?.status === "OPEN" ? dispute : null

  return (
    <article
      aria-labelledby={`enrollment-${enrollment.id}`}
      className={cn(
        "grid min-w-0 grid-cols-1 gap-4 rounded-xl border bg-card p-4 shadow-xs sm:p-5",
        usable ? "border-brand/30" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="truncate text-eyebrow font-medium text-muted-foreground uppercase">
            {partner.name} · {partner.locality}
          </p>
          <Heading id={`enrollment-${enrollment.id}`} className="mt-1 font-semibold text-balance">
            <Link
              href={href}
              transitionTypes={NAV_FORWARD}
              className="rounded-sm outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              {course.title}
            </Link>
          </Heading>
          {coupon ? (
            <p className="mt-1 text-meta text-muted-foreground">
              <span className="font-mono tracking-wide">{coupon.code}</span> ·{" "}
              <span className="tabular-nums">
                {formatINR(coupon.finalFeePaise)}{" "}
                <span className="line-through decoration-muted-foreground/60">
                  {formatINR(coupon.baseFeePaise)}
                </span>
              </span>
            </p>
          ) : null}
        </div>
        <StatusPill status={status} size="sm" pulse={usable} />
      </div>

      <CouponTimeline
        status={status}
        history={enrollment.history}
        expiredAt={lapsed ? coupon?.expiresAt : undefined}
      />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-border/70 pt-3">
        <p className="min-w-0 flex-1 basis-60 text-meta leading-snug text-pretty text-muted-foreground">
          {statusLine(enrollment, status, now)}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {openReport ? (
            <Link
              href={`${href}#problem-reports` as Route}
              className="rounded-full outline-hidden focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Badge variant={DISPUTE_STATUS_META.OPEN.tone}>
                <FlagIcon aria-hidden />
                Problem reported · {DISPUTE_STATUS_META.OPEN.studentLabel}
              </Badge>
            </Link>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              nativeButton={false}
              render={<Link href={`${href}/report` as Route} />}
            >
              <FlagIcon aria-hidden />
              Report a problem
              <span className="sr-only"> with {course.title}</span>
            </Button>
          )}
          <Button
            size="sm"
            variant={usable ? "brand" : "outline"}
            nativeButton={false}
            render={<Link href={href} />}
          >
            {usable ? "Open coupon" : "Details"}
            <span className="sr-only"> for {course.title}</span>
            <ArrowRightIcon aria-hidden />
          </Button>
        </div>
      </div>
    </article>
  )
}
