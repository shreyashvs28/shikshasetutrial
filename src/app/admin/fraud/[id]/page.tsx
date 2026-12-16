import type { Metadata, Route } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { type ReactNode, Suspense } from "react"

import { AuditChanges } from "@/components/admin/audit-changes"
import { BackLink, DetailList, linkClass } from "@/components/admin/link-tabs"
import { StatusPill } from "@/components/brand/status-pill"
import { FormAlert } from "@/components/forms/form-alert"
import { PageHeader } from "@/components/layout/app-shell"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { CLASS_STATUS_META, PAYOUT_STATUS_META } from "@/lib/admin-labels"
import { formatDateTime, formatINR } from "@/lib/format"
import { FRAUD_FLAG_STATUS_LABEL, FRAUD_SIGNAL_META } from "@/lib/fraud"
import { formatIndianMobile } from "@/lib/phone"
import { firstParam } from "@/lib/search-params"
import { requireAdmin } from "@/server/auth/session"
import { availableFixes } from "@/server/fraud/review"
import { flagDecision, getFraudFlag } from "@/server/fraud/queries"

import { ReviewFlagForm } from "../_components/review-flag-form"

export const metadata: Metadata = { title: "Fraud flag" }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default function FraudFlagPage(props: PageProps<"/admin/fraud/[id]">) {
  return (
    <>
      <BackLink href="/admin/fraud">Fraud queue</BackLink>
      <Suspense
        fallback={
          <LoadingRegion label="Loading flag" className="grid gap-6">
            <Skeleton className="h-9 w-72 max-w-full" />
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Skeleton className="h-80 rounded-xl" />
              <Skeleton className="h-80 rounded-xl" />
            </div>
          </LoadingRegion>
        }
      >
        <FlagView {...props} />
      </Suspense>
    </>
  )
}

async function FlagView({ params, searchParams }: PageProps<"/admin/fraud/[id]">) {
  await requireAdmin()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const flag = await getFraudFlag(id)
  if (!flag) notFound()
  const query = await searchParams
  const meta = FRAUD_SIGNAL_META[flag.signal]
  const [fixes, decision] = await Promise.all([
    flag.status === "OPEN" ? availableFixes(flag) : null,
    flag.status === "OPEN" ? null : flagDecision(flag.id),
  ])

  const subject: { label: string; value: ReactNode }[] = []
  if (flag.partner) {
    subject.push({
      label: "Class",
      value: (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Link href={`/admin/classes/${flag.partner.id}` as Route} className={linkClass}>
            {flag.partner.name}
          </Link>
          <Badge size="sm" variant={CLASS_STATUS_META[flag.partner.status].tone}>
            {CLASS_STATUS_META[flag.partner.status].label}
          </Badge>
        </span>
      ),
    })
  }
  if (flag.enrollment) {
    subject.push({
      label: "Admission",
      value: (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Link href={`/admin/enrollments/${flag.enrollment.id}` as Route} className={linkClass}>
            {flag.enrollment.course.title}
            {flag.enrollment.coupon ? ` (${flag.enrollment.coupon.code})` : ""}
          </Link>
          <StatusPill status={flag.enrollment.status} size="sm" />
        </span>
      ),
    })
  }
  if (flag.student) {
    subject.push({
      label: "Student",
      value: `${flag.student.user.name} · ${flag.student.user.email}${flag.student.phone ? ` · ${formatIndianMobile(flag.student.phone)}` : ""} · wallet ${formatINR(flag.student.walletBalancePaise)}`,
    })
  }
  if (flag.referral) {
    subject.push({
      label: "Referral",
      value: `Friend: ${flag.referral.referee.user.name} · ${flag.referral.status === "VOID" ? "void" : flag.referral.status === "QUALIFIED" ? "rewarded" : flag.referral.status.toLowerCase().replace("_", " ")}`,
    })
  }
  if (flag.payout) {
    subject.push({
      label: "Payout",
      value: (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Link href="/admin/payouts" className={linkClass}>
            {formatINR(-flag.payout.amountPaise)} to {flag.payout.payoutUpiId}
          </Link>
          {flag.payout.payoutStatus ? (
            <Badge size="sm" variant={PAYOUT_STATUS_META[flag.payout.payoutStatus].tone}>
              {PAYOUT_STATUS_META[flag.payout.payoutStatus].label}
            </Badge>
          ) : null}
        </span>
      ),
    })
  }

  return (
    <div className="stack-6">
      <PageHeader
        title={meta.label}
        description={meta.description}
        actions={
          <Badge
            variant={
              flag.status === "OPEN"
                ? "warning"
                : flag.status === "CONFIRMED"
                  ? "danger"
                  : "neutral"
            }
          >
            {FRAUD_FLAG_STATUS_LABEL[flag.status]}
          </Badge>
        }
      />
      {firstParam(query.raised) ? (
        <FormAlert tone="success">Flag raised. It&apos;s in the queue for review.</FormAlert>
      ) : null}
      {firstParam(query.reviewed) ? <FormAlert tone="success">Decision saved.</FormAlert> : null}

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>What was found</h2>
              </CardTitle>
              <CardDescription>
                {flag.signal === "MANUAL"
                  ? `Raised by ${flag.raisedBy?.name ?? "an admin"} on ${formatDateTime(flag.createdAt)}`
                  : `Found by the automatic checks on ${formatDateTime(flag.createdAt)}`}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              <p className="text-sm leading-relaxed">{flag.summary}</p>
              {subject.length > 0 ? (
                <DetailList items={subject.map((item) => ({ ...item, wide: true }))} />
              ) : null}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{flag.status === "OPEN" ? "Review" : "Decision"}</h2>
            </CardTitle>
            {flag.status !== "OPEN" ? (
              <CardDescription>
                {FRAUD_FLAG_STATUS_LABEL[flag.status]} by {flag.reviewedBy?.name ?? "an admin"}
                {flag.reviewedAt ? ` on ${formatDateTime(flag.reviewedAt)}` : ""}
              </CardDescription>
            ) : null}
          </CardHeader>
          <CardContent className="grid gap-3">
            {flag.status === "OPEN" && fixes ? (
              <ReviewFlagForm flagId={flag.id} fixes={fixes} />
            ) : (
              <>
                <p className="text-sm leading-relaxed">“{flag.reviewNote}”</p>
                {decision ? (
                  <AuditChanges
                    before={null}
                    after={{ fixes: (decision.after as { fixes?: string[] } | null)?.fixes ?? [] }}
                  />
                ) : null}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
