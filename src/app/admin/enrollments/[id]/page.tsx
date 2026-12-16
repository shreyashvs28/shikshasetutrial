import { FileTextIcon, FlagIcon, ShieldAlertIcon, ShieldCheckIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { BackLink, DetailList, linkClass } from "@/components/admin/link-tabs"
import { RaiseFlagForm } from "@/components/admin/raise-flag-form"
import { StatusPill } from "@/components/brand/status-pill"
import { FormAlert } from "@/components/forms/form-alert"
import { PageHeader } from "@/components/layout/app-shell"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { COUPON_STATUS_META, isLapsed } from "@/lib/coupon-status"
import { DISPUTE_CATEGORY_META, DISPUTE_STATUS_META } from "@/lib/disputes"
import { formatDateTime, formatINR, formatPercentFromBps } from "@/lib/format"
import { FRAUD_FLAG_STATUS_LABEL, FRAUD_SIGNAL_META } from "@/lib/fraud"
import { formatIndianMobile } from "@/lib/phone"
import { getAdminEnrollment } from "@/server/admin/enrollments"
import { requireAdmin } from "@/server/auth/session"
import { nextStatusesFor } from "@/server/coupons/state-machine"
import { isReceiptStorageConfigured } from "@/server/storage/receipts"

import { AdminStatusForm } from "../_components/admin-status-form"

export const metadata: Metadata = { title: "Enrollment" }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ACTOR_LABEL = { STUDENT: "Student", CLASS: "Class", ADMIN: "Admin", SYSTEM: "System" }
const REFERRAL_STATUS_LABEL = {
  PENDING: "not paid yet",
  QUALIFIED: "rewarded",
  CAP_REACHED: "paid, over the reward limit",
  VOID: "void",
}

export default function AdminEnrollmentPage(props: PageProps<"/admin/enrollments/[id]">) {
  return (
    <>
      <BackLink href="/admin/enrollments">All enrollments</BackLink>
      <Suspense
        fallback={
          <LoadingRegion label="Loading enrollment" className="grid gap-6">
            <Skeleton className="h-9 w-72 max-w-full" />
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Skeleton className="h-96 rounded-xl" />
              <Skeleton className="h-96 rounded-xl" />
            </div>
          </LoadingRegion>
        }
      >
        <EnrollmentView {...props} />
      </Suspense>
    </>
  )
}

async function EnrollmentView({ params }: PageProps<"/admin/enrollments/[id]">) {
  await requireAdmin()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const enrollment = await getAdminEnrollment(id)
  if (!enrollment) notFound()

  const now = new Date().getTime()
  const lapsed = isLapsed(enrollment, now)
  const status = lapsed ? "EXPIRED" : enrollment.status
  // A lapsed coupon can't be applied any more (the database refuses), only cancelled.
  const next = nextStatusesFor(enrollment.status, "ADMIN").filter(
    (to) => !(lapsed && to === "APPLIED"),
  )
  const { coupon, student, partner } = enrollment
  const referredBy = student.referredBy
  const storageEnabled = isReceiptStorageConfigured()

  return (
    <div className="stack-6">
      <PageHeader
        title={student.user.name}
        description={
          <>
            <Link href={`/admin/classes/${partner.id}` as Route} className={linkClass}>
              {partner.name}
            </Link>{" "}
            · {enrollment.course.title}
            {coupon ? <span className="font-mono"> · {coupon.code}</span> : null}
          </>
        }
        actions={<StatusPill status={status} />}
      />

      {enrollment.firstTamperedSeq !== null ? (
        <FormAlert title="This coupon's history doesn't verify">
          Row {enrollment.firstTamperedSeq} of its status history was changed or removed outside the
          app. Treat the history from that row on as unreliable, and check the database logs.
        </FormAlert>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Coupon and fees</h2>
              </CardTitle>
              <CardDescription>
                The price was fixed when the coupon was issued. Later changes to the class&apos;s
                terms or the course fee don&apos;t affect it.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {coupon ? (
                <DetailList
                  items={[
                    { label: "Issued", value: formatDateTime(coupon.issuedAt) },
                    {
                      label: lapsed || enrollment.status === "EXPIRED" ? "Expired" : "Valid until",
                      value: formatDateTime(coupon.expiresAt),
                    },
                    { label: "Course fee", value: formatINR(coupon.baseFeePaise) },
                    {
                      label: "Discount",
                      value: `${formatINR(coupon.discountPaise)} (${formatPercentFromBps(coupon.discountBps)})`,
                    },
                    { label: "Fee to pay", value: formatINR(coupon.finalFeePaise) },
                    {
                      label: "Commission",
                      value: `${formatINR(coupon.commissionPaise)} (${formatPercentFromBps(coupon.commissionBps)})${enrollment.status === "FEE_PAID" ? "" : enrollment.feePaidAt ? ", reversed" : ", owed once the fee is paid"}`,
                    },
                    ...(enrollment.amountCollectedPaise !== null
                      ? [
                          {
                            label: "Collected",
                            value: (
                              <span
                                className={
                                  enrollment.amountCollectedPaise !== coupon.finalFeePaise
                                    ? "font-medium text-warning"
                                    : undefined
                                }
                              >
                                {formatINR(enrollment.amountCollectedPaise)} · receipt{" "}
                                {enrollment.feeReceiptNumber}
                              </span>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              ) : (
                <p className="text-sm text-muted-foreground">No coupon on this enrollment.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Status history</h2>
              </CardTitle>
              <CardDescription className="flex items-center gap-1.5">
                {enrollment.firstTamperedSeq === null ? (
                  <>
                    <ShieldCheckIcon className="size-4 text-success" aria-hidden />
                    Hash chain verified: no row has been changed since it was written.
                  </>
                ) : (
                  <>
                    <ShieldAlertIcon className="size-4 text-destructive" aria-hidden />
                    Broken at row {enrollment.firstTamperedSeq}.
                  </>
                )}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="grid gap-4">
                {enrollment.history.map((event) => (
                  <li key={event.id} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
                    <span
                      className={
                        enrollment.firstTamperedSeq !== null &&
                        event.seq >= enrollment.firstTamperedSeq
                          ? "grid size-7 place-items-center rounded-full bg-destructive/12 text-xs font-semibold text-destructive tabular-nums"
                          : "grid size-7 place-items-center rounded-full bg-muted text-xs font-semibold text-muted-foreground tabular-nums"
                      }
                    >
                      {event.seq}
                    </span>
                    <div className="grid gap-0.5">
                      <p className="text-sm font-medium">
                        {COUPON_STATUS_META[event.toStatus].label}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(event.createdAt)} · {ACTOR_LABEL[event.actorRole]}
                        {event.actor ? `: ${event.actor.name}` : ""}
                      </p>
                      {event.amountCollectedPaise !== null ? (
                        <p className="text-meta">
                          {formatINR(event.amountCollectedPaise)} collected · receipt{" "}
                          {event.receiptNumber}
                        </p>
                      ) : null}
                      {event.note ? (
                        <p className="text-meta leading-snug text-foreground/80">“{event.note}”</p>
                      ) : null}
                      <p className="font-mono text-xs text-muted-foreground" title={event.hash}>
                        {event.hash.slice(0, 16)}…
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          {enrollment.receipts.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Receipt files</h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-2">
                  {enrollment.receipts.map((receipt) => (
                    <li key={receipt.id} className="flex items-center gap-2 text-sm">
                      <FileTextIcon className="size-4 text-muted-foreground" aria-hidden />
                      {storageEnabled ? (
                        <a
                          href={`/admin/enrollments/${enrollment.id}/receipts/${receipt.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className={linkClass}
                        >
                          {receipt.fileName}
                        </a>
                      ) : (
                        <span>{receipt.fileName}</span>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {receipt.uploadedBy.name} · {formatDateTime(receipt.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {enrollment.disputes.length > 0 || enrollment.fraudFlags.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Reports and flags</h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-3">
                  {enrollment.disputes.map((dispute) => (
                    <li key={dispute.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge size="sm" variant={DISPUTE_STATUS_META[dispute.status].tone}>
                        Dispute · {DISPUTE_STATUS_META[dispute.status].label}
                      </Badge>
                      <Link href={`/admin/disputes/${dispute.id}` as Route} className={linkClass}>
                        {DISPUTE_CATEGORY_META[dispute.category].label}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {formatDateTime(dispute.createdAt)}
                      </span>
                    </li>
                  ))}
                  {enrollment.fraudFlags.map((flag) => (
                    <li key={flag.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge size="sm" variant={flag.status === "OPEN" ? "warning" : "neutral"}>
                        <FlagIcon className="size-3" aria-hidden />
                        {FRAUD_FLAG_STATUS_LABEL[flag.status]}
                      </Badge>
                      <Link href={`/admin/fraud/${flag.id}` as Route} className={linkClass}>
                        {FRAUD_SIGNAL_META[flag.signal].label}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {formatDateTime(flag.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Change status</h2>
              </CardTitle>
              <CardDescription>
                {next.length > 0
                  ? "An admin override. Use it to fix mistakes, for refunds and for fraud."
                  : "No changes are possible from here."}
              </CardDescription>
            </CardHeader>
            {next.length > 0 && coupon ? (
              <CardContent>
                <AdminStatusForm
                  enrollmentId={enrollment.id}
                  status={enrollment.status}
                  next={next}
                  finalFeePaise={coupon.finalFeePaise}
                />
              </CardContent>
            ) : null}
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Student</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                className="sm:grid-cols-1"
                items={[
                  { label: "Email", value: student.user.email },
                  {
                    label: "Phone",
                    value: student.phone ? formatIndianMobile(student.phone) : "No phone on file",
                  },
                  { label: "Signed up", value: formatDateTime(student.user.createdAt) },
                  { label: "Wallet", value: formatINR(student.walletBalancePaise) },
                  {
                    label: "Referred by",
                    value: referredBy
                      ? `${referredBy.referrer.user.name} (${REFERRAL_STATUS_LABEL[referredBy.status]}${referredBy.qualifyingEnrollmentId === enrollment.id ? ", by this admission" : ""})`
                      : "Nobody",
                  },
                ]}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Flag for review</h2>
              </CardTitle>
              <CardDescription>Something about this admission looks wrong?</CardDescription>
            </CardHeader>
            <CardContent>
              <RaiseFlagForm subjectType="ENROLLMENT" subjectId={enrollment.id} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
