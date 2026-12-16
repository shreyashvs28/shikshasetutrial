import { ScanLineIcon, TicketIcon } from "lucide-react"
import { BackLink } from "@/components/layout/back-link"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { CouponGuide, type GuideStatus } from "@/components/brand/coupon-guide"
import { CouponJourney } from "@/components/brand/coupon-journey"
import { CouponTicket } from "@/components/brand/coupon-ticket"
import { ExpiryCountdown } from "@/components/brand/expiry-countdown"
import { QrCode } from "@/components/brand/qr-code"
import { StatusPill } from "@/components/brand/status-pill"
import { FormAlert } from "@/components/forms/form-alert"
import { ProblemReports } from "@/components/student/problem-reports"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { CopyButton } from "@/components/ui/copy-button"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { clientEnv } from "@/env/client"
import { examLabel, modeLabel } from "@/lib/catalog"
import {
  COUPON_JOURNEY,
  type CouponStatus,
  isJourneyStatus,
  isLapsed,
  type JourneyStatus,
} from "@/lib/coupon-status"
import { formatDate, formatDateTime, formatINR, formatPercentFromBps } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import { requireStudent } from "@/server/auth/session"
import { getStudentCoupon, type StudentCoupon } from "@/server/queries/student-coupon"

export const metadata: Metadata = { title: "Your coupon", robots: { index: false } }

export default function CouponPage(props: PageProps<"/student/coupons/[id]">) {
  return (
    <Suspense
      fallback={
        <LoadingRegion label="Loading your coupon" className="page-narrow stack-6">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-96 rounded-2xl" />
          <Skeleton className="h-80 rounded-xl" />
        </LoadingRegion>
      }
    >
      <CouponView {...props} />
    </Suspense>
  )
}

function timestamps(coupon: StudentCoupon) {
  const result: Partial<Record<CouponStatus, string>> = {}
  for (const event of coupon.history) result[event.toStatus] = event.createdAt.toISOString()
  return result
}

/** The last happy-path status reached before the journey stopped. */
function stoppedAfter(coupon: StudentCoupon): JourneyStatus | undefined {
  const reached = coupon.history.map((event) => event.toStatus).filter(isJourneyStatus)
  return reached.at(-1) ?? COUPON_JOURNEY[0]
}

/** Where the QR code points: the class's verification screen for this code. */
function verifyUrl(code: string) {
  return `${clientEnv.NEXT_PUBLIC_APP_URL}/class/verify?${new URLSearchParams({ code })}`
}

async function CouponView({ params, searchParams }: PageProps<"/student/coupons/[id]">) {
  const { user, profile } = await requireStudent()
  const [{ id }, query] = await Promise.all([params, searchParams])
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const enrollment = await getStudentCoupon(profile.id, id)
  if (!enrollment?.coupon) notFound()

  const { coupon, course, partner } = enrollment
  const now = new Date().getTime()
  // Unused coupons past their date are expired even before the daily job marks them.
  const lapsed = isLapsed(enrollment, now)
  const status: CouponStatus = lapsed ? "EXPIRED" : enrollment.status
  const usable = status === "COUPON_ISSUED"
  const guideStatus: GuideStatus | null =
    status === "COUPON_ISSUED" || status === "APPLIED" || status === "ADMITTED" ? status : null
  const classHref =
    `/classes/${partner.slug}?${new URLSearchParams({ course: course.slug })}` as Route
  const address = [
    partner.addressLine,
    partner.locality,
    `${partner.city} ${partner.pincode}`,
  ].join(", ")
  const rejection = enrollment.history.find((event) => event.toStatus === "REJECTED")?.note

  return (
    <div className="page-narrow stack-6">
      <BackLink href="/student">Back to overview</BackLink>

      {firstParam(query.new) && usable ? (
        <FormAlert tone="success" title="Your coupon is ready">
          Show it at {partner.name}’s front desk before {formatDateTime(coupon.expiresAt)}. The
          steps below walk you through the visit.
        </FormAlert>
      ) : null}
      {firstParam(query.existing) && usable ? (
        <FormAlert tone="info" title="You already have a coupon for this course">
          Each course allows one coupon at a time. Here it is.
        </FormAlert>
      ) : null}
      {firstParam(query.reported) ? (
        <FormAlert tone="success" title="Report sent">
          The ClassRefer team will look into it and reply below and in your notifications.
        </FormAlert>
      ) : null}
      {firstParam(query.open) ? (
        <FormAlert tone="info" title="You’ve already reported a problem with this coupon">
          You can send another report once the team has replied to this one.
        </FormAlert>
      ) : null}

      <h1 className="sr-only">
        Coupon {coupon.code} for {course.title} at {partner.name}
      </h1>
      <CouponTicket
        tone={
          usable || status === "APPLIED" || status === "ADMITTED" || status === "FEE_PAID"
            ? "default"
            : "muted"
        }
        top={
          <div className="grid gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-eyebrow font-medium text-muted-foreground uppercase">
                  {partner.name} · {partner.locality}
                </p>
                <p className="mt-1.5 text-lg font-semibold tracking-tight text-balance">
                  {course.title}
                </p>
                <p className="mt-1 text-meta text-muted-foreground">
                  {examLabel(course.examTrack)} · {modeLabel(course.mode)} · {course.durationMonths}{" "}
                  months
                  {course.batchStartsOn
                    ? ` · ${course.batchStartsOn.getTime() < now ? "batch started" : "batch starts"} ${formatDate(course.batchStartsOn)}`
                    : ""}
                </p>
              </div>
              <StatusPill status={status} />
            </div>
            <div
              className={
                usable
                  ? "grid items-center gap-5 rounded-xl bg-muted/60 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:p-5"
                  : "rounded-xl bg-muted/60 p-4"
              }
            >
              <div className="grid min-w-0 gap-4">
                <div>
                  <p className="text-meta text-muted-foreground">Coupon code</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <p
                      className={`font-mono text-xl font-semibold tracking-[0.12em] break-all select-all min-[400px]:text-2xl sm:text-3xl sm:tracking-[0.14em] ${usable ? "" : "text-muted-foreground line-through decoration-2"}`}
                    >
                      {coupon.code}
                    </p>
                    {usable ? (
                      <CopyButton
                        value={coupon.code}
                        label="Copy code"
                        copiedMessage="Coupon code copied"
                      />
                    ) : null}
                  </div>
                </div>
                {usable ? (
                  <ExpiryCountdown expiresAt={coupon.expiresAt.toISOString()} serverNow={now} />
                ) : null}
              </div>
              {usable ? (
                <figure className="grid justify-items-center gap-2">
                  <QrCode
                    value={verifyUrl(coupon.code)}
                    label={`QR code for coupon ${coupon.code}. Class staff scan it to verify the coupon.`}
                    className="size-44 shadow-xs ring-1 ring-border sm:size-40"
                  />
                  <figcaption className="flex items-center gap-1.5 text-meta text-muted-foreground">
                    <ScanLineIcon className="size-3.5" aria-hidden />
                    Front desk scans this
                  </figcaption>
                </figure>
              ) : null}
            </div>
          </div>
        }
        bottom={
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <div>
              <dt className="text-meta text-muted-foreground">Course fee</dt>
              <dd className="mt-1 tabular-nums line-through decoration-muted-foreground/60">
                {formatINR(coupon.baseFeePaise)}
              </dd>
            </div>
            <div>
              <dt className="text-meta text-muted-foreground">
                Discount ({formatPercentFromBps(coupon.discountBps)})
              </dt>
              <dd className="mt-1 font-medium text-success tabular-nums">
                −{formatINR(coupon.discountPaise)}
              </dd>
            </div>
            <div>
              <dt className="text-meta text-muted-foreground">You pay the class</dt>
              <dd className="mt-1 font-display text-xl font-semibold tabular-nums">
                {formatINR(coupon.finalFeePaise)}
              </dd>
            </div>
            <div>
              <dt className="text-meta text-muted-foreground">
                {usable ? "Valid until" : "Expiry date"}
              </dt>
              <dd className="mt-1">{formatDate(coupon.expiresAt)}</dd>
            </div>
          </dl>
        }
      />

      {status === "EXPIRED" ? (
        <FormAlert tone="info" title="This coupon has expired">
          It wasn’t used before {formatDateTime(coupon.expiresAt)}. You can get a new one for the
          same course.{" "}
          <Link
            href={classHref}
            className="font-medium text-foreground underline underline-offset-4"
          >
            Get a new coupon
          </Link>
        </FormAlert>
      ) : null}
      {status === "REJECTED" && rejection ? (
        <FormAlert tone="error" title={`${partner.name} declined this application`}>
          Reason given: {rejection}
        </FormAlert>
      ) : null}

      {guideStatus ? (
        <CouponGuide
          status={guideStatus}
          studentName={user.name}
          code={coupon.code}
          expiresAt={coupon.expiresAt}
          finalFeePaise={coupon.finalFeePaise}
          discountPaise={coupon.discountPaise}
          courseTitle={course.title}
          partner={{ name: partner.name, phone: partner.phone, address }}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Progress</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <CouponJourney
            status={status}
            stoppedAfter={isJourneyStatus(status) ? undefined : stoppedAfter(enrollment)}
            timestamps={
              lapsed
                ? { ...timestamps(enrollment), EXPIRED: coupon.expiresAt.toISOString() }
                : timestamps(enrollment)
            }
            orientation="responsive"
          />
        </CardContent>
      </Card>

      <ProblemReports
        reports={enrollment.disputes}
        reportHref={`/student/coupons/${enrollment.id}/report` as Route}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" nativeButton={false} render={<Link href={classHref} />}>
          <TicketIcon aria-hidden />
          View {partner.name}
        </Button>
        <p className="text-meta text-muted-foreground">Issued {formatDateTime(coupon.issuedAt)}</p>
      </div>
    </div>
  )
}
