import { FileIcon, FileTextIcon, PhoneIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { CouponJourney } from "@/components/brand/coupon-journey"
import { StatusPill } from "@/components/brand/status-pill"
import { AttachReceiptForm } from "@/components/class/attach-receipt-form"
import { StatusActions } from "@/components/class/status-actions"
import { FormAlert } from "@/components/forms/form-alert"
import { BackLink } from "@/components/layout/back-link"
import { PageHeader } from "@/components/layout/app-shell"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { examLabel, modeLabel } from "@/lib/catalog"
import {
  COUPON_JOURNEY,
  COUPON_STATUS_META,
  type CouponStatus,
  isJourneyStatus,
} from "@/lib/coupon-status"
import { formatDateTime, formatINR, formatPercentFromBps } from "@/lib/format"
import { formatIndianMobile } from "@/lib/phone"
import { getLead, type Lead, shownStatus } from "@/server/class/leads"
import { getClassScope } from "@/server/class/scope"
import { nextStatusesFor } from "@/server/coupons/state-machine"
import { isReceiptStorageConfigured, RECEIPTS_PER_ADMISSION } from "@/server/storage/receipts"

export const metadata: Metadata = { title: "Lead" }

const ACTOR_LABEL = { STUDENT: "Student", CLASS: "Class", ADMIN: "ClassRefer", SYSTEM: "System" }

export default function LeadPage(props: PageProps<"/class/admissions/[id]">) {
  return (
    <Suspense
      fallback={
        <LoadingRegion label="Loading lead" className="stack-6">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-9 w-72 max-w-full" />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Skeleton className="h-96 rounded-xl" />
            <Skeleton className="h-96 rounded-xl" />
          </div>
        </LoadingRegion>
      }
    >
      <LeadView {...props} />
    </Suspense>
  )
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function timestamps(lead: Lead) {
  const result: Partial<Record<CouponStatus, string>> = {}
  for (const event of lead.history) result[event.toStatus] = event.createdAt.toISOString()
  return result
}

function stoppedAfter(lead: Lead) {
  return (
    lead.history
      .map((event) => event.toStatus)
      .filter(isJourneyStatus)
      .at(-1) ?? COUPON_JOURNEY[0]
  )
}

const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`

async function LeadView({ params }: PageProps<"/class/admissions/[id]">) {
  const scope = await getClassScope()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  // Another class's lead is simply not found.
  const lead = await getLead(scope, id)
  if (!lead) notFound()

  const now = new Date().getTime()
  const status = shownStatus(lead, now)
  const lapsed = status === "EXPIRED" && lead.status === "COUPON_ISSUED"
  const next = lapsed ? [] : nextStatusesFor(lead.status, "CLASS")
  const storageEnabled = isReceiptStorageConfigured()
  const name = lead.student.user.name
  const { coupon } = lead

  return (
    <div className="stack-6">
      <BackLink href="/class">All leads</BackLink>

      <PageHeader
        title={name}
        description={`${lead.course.title}${coupon ? ` · ${coupon.code}` : ""}`}
        actions={<StatusPill status={status} />}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-cols-1 content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Coupon</h2>
              </CardTitle>
              <CardDescription>
                {examLabel(lead.course.examTrack)} · {modeLabel(lead.course.mode)} ·{" "}
                {lead.course.durationMonths} months
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-meta text-muted-foreground">Student</dt>
                  <dd className="mt-1 font-medium">{name}</dd>
                  <dd className="mt-0.5 text-sm">
                    {lead.student.phone ? (
                      <a
                        href={`tel:${lead.student.phone}`}
                        className="inline-flex items-center gap-1.5 rounded-sm tabular-nums underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <PhoneIcon className="size-3.5" aria-hidden />
                        {formatIndianMobile(lead.student.phone)}
                      </a>
                    ) : (
                      <span className="text-muted-foreground">No phone on file</span>
                    )}
                  </dd>
                </div>
                {coupon ? (
                  <div>
                    <dt className="text-meta text-muted-foreground">Coupon</dt>
                    <dd className="mt-1 font-mono tracking-wide">{coupon.code}</dd>
                    <dd className="mt-0.5 text-meta text-muted-foreground">
                      Issued {formatDateTime(coupon.issuedAt)}, valid until{" "}
                      {formatDateTime(coupon.expiresAt)}
                    </dd>
                  </div>
                ) : null}
              </dl>
              {coupon ? (
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-muted/60 p-4 sm:grid-cols-4">
                  <div>
                    <dt className="text-meta text-muted-foreground">Course fee</dt>
                    <dd className="mt-1 tabular-nums line-through decoration-muted-foreground/60">
                      {formatINR(coupon.baseFeePaise)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-meta text-muted-foreground">
                      Locked discount ({formatPercentFromBps(coupon.discountBps)})
                    </dt>
                    <dd className="mt-1 font-medium text-success tabular-nums">
                      −{formatINR(coupon.discountPaise)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-meta text-muted-foreground">Charge the student</dt>
                    <dd className="mt-1 font-display text-xl font-semibold tabular-nums">
                      {formatINR(coupon.finalFeePaise)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-meta text-muted-foreground">Collected</dt>
                    <dd className="mt-1 tabular-nums">
                      {lead.amountCollectedPaise !== null
                        ? formatINR(lead.amountCollectedPaise)
                        : "—"}
                    </dd>
                    {lead.feeReceiptNumber ? (
                      <dd className="text-xs text-muted-foreground">
                        Receipt {lead.feeReceiptNumber}
                      </dd>
                    ) : null}
                  </div>
                </dl>
              ) : null}
              <p className="text-meta leading-snug text-muted-foreground">
                The discount and fee were fixed when the coupon was issued. Later changes to your
                fees or discount don’t affect this coupon.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Progress</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-6">
              <CouponJourney
                status={status}
                stoppedAfter={isJourneyStatus(status) ? undefined : stoppedAfter(lead)}
                timestamps={
                  lapsed && coupon
                    ? { ...timestamps(lead), EXPIRED: coupon.expiresAt.toISOString() }
                    : timestamps(lead)
                }
                orientation="responsive"
              />
              <div className="grid gap-2">
                <h3 className="text-sm font-medium">History</h3>
                <ol className="grid gap-3 border-l border-border pl-4">
                  {lead.history.map((event) => (
                    <li key={event.seq} className="relative text-sm">
                      <span
                        aria-hidden
                        className="absolute top-1.5 -left-[1.3rem] size-2.5 rounded-full bg-border ring-2 ring-card"
                      />
                      <p>
                        <span className="font-medium">
                          {COUPON_STATUS_META[event.toStatus].label}
                        </span>
                        <span className="text-muted-foreground">
                          {" "}
                          · {ACTOR_LABEL[event.actorRole]}
                          {event.actor && event.actorRole === "CLASS"
                            ? ` (${event.actor.name})`
                            : ""}{" "}
                          · {formatDateTime(event.createdAt)}
                        </span>
                      </p>
                      {event.amountCollectedPaise !== null ? (
                        <p className="text-meta text-muted-foreground">
                          Collected {formatINR(event.amountCollectedPaise)}, receipt{" "}
                          {event.receiptNumber}
                        </p>
                      ) : null}
                      {event.note ? (
                        <p className="text-meta text-muted-foreground">“{event.note}”</p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid min-w-0 grid-cols-1 content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Next step</h2>
              </CardTitle>
              {next.length > 0 ? (
                <CardDescription>{nextStepHint(lead.status)}</CardDescription>
              ) : null}
            </CardHeader>
            <CardContent>
              {next.length > 0 && coupon ? (
                <StatusActions
                  enrollmentId={lead.id}
                  status={lead.status}
                  next={next}
                  finalFeePaise={coupon.finalFeePaise}
                  studentName={name}
                  storageEnabled={storageEnabled}
                />
              ) : (
                <FormAlert
                  tone={status === "FEE_PAID" ? "success" : "info"}
                  title={doneTitle(status)}
                >
                  {doneBody(status)}
                </FormAlert>
              )}
            </CardContent>
          </Card>

          {lead.status === "FEE_PAID" || lead.receipts.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Receipts</h2>
                </CardTitle>
                <CardDescription>
                  Photos or PDFs of the fee receipt. Only your class can open them.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                {lead.receipts.length > 0 ? (
                  <ul className="grid gap-2">
                    {lead.receipts.map((receipt) => (
                      <li key={receipt.id} className="flex items-center gap-3 text-sm">
                        {receipt.contentType === "application/pdf" ? (
                          <FileTextIcon
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                        ) : (
                          <FileIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        )}
                        <span className="grid min-w-0 flex-1">
                          {storageEnabled ? (
                            <a
                              href={`/class/admissions/${lead.id}/receipts/${receipt.id}` as Route}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="truncate rounded-sm font-medium underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              {receipt.fileName}
                            </a>
                          ) : (
                            <span className="truncate font-medium">{receipt.fileName}</span>
                          )}
                          <span className="text-xs text-muted-foreground">
                            {sizeLabel(receipt.sizeBytes)} · {receipt.uploadedBy.name},{" "}
                            {formatDateTime(receipt.createdAt)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">No receipt files yet.</p>
                )}
                {lead.status === "FEE_PAID" ? (
                  !storageEnabled ? (
                    <p className="rounded-lg bg-muted/60 px-3 py-2.5 text-meta leading-snug text-muted-foreground">
                      Receipt uploads switch on once file storage is set up.
                    </p>
                  ) : lead.receipts.length < RECEIPTS_PER_ADMISSION ? (
                    <AttachReceiptForm enrollmentId={lead.id} />
                  ) : (
                    <p className="text-meta text-muted-foreground">
                      This admission has the maximum of {RECEIPTS_PER_ADMISSION} receipt files.
                    </p>
                  )
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function nextStepHint(status: CouponStatus): string {
  switch (status) {
    case "COUPON_ISSUED":
      return "When the student is at the desk, check a photo ID and mark the coupon applied."
    case "APPLIED":
      return "Confirm the admission, or decline it with a reason the student will see."
    case "ADMITTED":
      return "Record the fee when it’s paid, or mark the student as withdrawn."
    default:
      return ""
  }
}

function doneTitle(status: CouponStatus): string {
  switch (status) {
    case "FEE_PAID":
      return "Admission complete"
    case "EXPIRED":
      return "Expired, so it can’t be applied"
    case "REJECTED":
      return "Application declined"
    case "CANCELLED":
      return "Cancelled"
    default:
      return "Nothing to do right now"
  }
}

function doneBody(status: CouponStatus): string {
  switch (status) {
    case "FEE_PAID":
      return "The fee is recorded. ClassRefer’s commission on it appears in the owner’s commission statement."
    case "EXPIRED":
      return "The student can get a new coupon for this course from their ClassRefer account."
    default:
      return "This coupon is closed. If something here is wrong, contact the ClassRefer team."
  }
}
