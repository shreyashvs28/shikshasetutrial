import { MailIcon, PhoneIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { StatusPill } from "@/components/brand/status-pill"
import { FormAlert } from "@/components/forms/form-alert"
import { BackLink } from "@/components/layout/back-link"
import { PageHeader } from "@/components/layout/app-shell"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { COUPON_STATUS_META, type CouponStatus, isLapsed } from "@/lib/coupon-status"
import { DISPUTE_CATEGORY_META, DISPUTE_STATUS_META } from "@/lib/disputes"
import { formatDateTime, formatINR, formatPercentFromBps } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import { requireAdmin } from "@/server/auth/session"
import { type AdminDispute, getDisputeForAdmin } from "@/server/queries/admin-disputes"

import { CloseDisputeForm } from "./_components/close-dispute-form"

export const metadata: Metadata = { title: "Dispute" }

const ACTOR_LABEL = { STUDENT: "Student", CLASS: "Class", ADMIN: "Admin", SYSTEM: "System" }

export default function DisputePage(props: PageProps<"/admin/disputes/[id]">) {
  return (
    <div className="stack-6">
      <Suspense
        fallback={
          <LoadingRegion label="Loading dispute" className="grid gap-6">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-9 w-80 max-w-full" />
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <Skeleton className="h-96 rounded-xl" />
              <Skeleton className="h-96 rounded-xl" />
            </div>
          </LoadingRegion>
        }
      >
        <DisputeView {...props} />
      </Suspense>
    </div>
  )
}

const linkClass =
  "rounded-sm underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"

async function DisputeView({ params, searchParams }: PageProps<"/admin/disputes/[id]">) {
  await requireAdmin()
  const [{ id }, query] = await Promise.all([params, searchParams])
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const dispute = await getDisputeForAdmin(id)
  if (!dispute) notFound()

  const { enrollment, student } = dispute
  const meta = DISPUTE_STATUS_META[dispute.status]
  const couponStatus: CouponStatus = isLapsed(
    { status: enrollment.status, coupon: enrollment.coupon },
    new Date().getTime(),
  )
    ? "EXPIRED"
    : enrollment.status
  const others = enrollment.disputes.filter((other) => other.id !== dispute.id)

  return (
    <div className="stack-6">
      <BackLink href="/admin/disputes">All disputes</BackLink>

      <PageHeader
        title={DISPUTE_CATEGORY_META[dispute.category].label}
        description={`Reported by ${student.user.name} on ${formatDateTime(dispute.createdAt)} about ${enrollment.partner.name}, ${enrollment.course.title}.`}
        actions={<Badge variant={meta.tone}>{meta.label}</Badge>}
      />

      {firstParam(query.closed) ? (
        <FormAlert tone="success" title={`Dispute ${meta.label.toLowerCase()}`}>
          {student.user.name} has been notified with your reply.
        </FormAlert>
      ) : null}
      {firstParam(query.already) ? (
        <FormAlert tone="info" title="Someone closed this dispute first">
          Another admin closed it a moment ago. Their reply is below.
        </FormAlert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>What the student said</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-relaxed whitespace-pre-line">{dispute.message}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center justify-between gap-2">
                <h2>Coupon and admission</h2>
                <StatusPill status={couponStatus} size="sm" />
              </CardTitle>
              <CardDescription>
                {enrollment.partner.name} · {enrollment.partner.locality} ·{" "}
                {enrollment.course.title}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              {enrollment.coupon ? (
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-muted/60 p-4 text-sm sm:grid-cols-4 [&_dd]:break-words [&>div]:min-w-0">
                  <div>
                    <dt className="text-meta text-muted-foreground">Code</dt>
                    <dd className="mt-1 font-mono break-all">{enrollment.coupon.code}</dd>
                  </div>
                  <div>
                    <dt className="text-meta text-muted-foreground">Course fee</dt>
                    <dd className="mt-1 tabular-nums">
                      {formatINR(enrollment.coupon.baseFeePaise)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-meta text-muted-foreground">
                      Discount ({formatPercentFromBps(enrollment.coupon.discountBps)})
                    </dt>
                    <dd className="mt-1 tabular-nums">
                      −{formatINR(enrollment.coupon.discountPaise)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-meta text-muted-foreground">Coupon fee</dt>
                    <dd className="mt-1 font-semibold tabular-nums">
                      {formatINR(enrollment.coupon.finalFeePaise)}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-meta text-muted-foreground">Valid</dt>
                    <dd className="mt-1">
                      {formatDateTime(enrollment.coupon.issuedAt)} to{" "}
                      {formatDateTime(enrollment.coupon.expiresAt)}
                    </dd>
                  </div>
                  {enrollment.amountCollectedPaise !== null ? (
                    <div className="col-span-2">
                      <dt className="text-meta text-muted-foreground">Collected</dt>
                      <dd className="mt-1 tabular-nums">
                        {formatINR(enrollment.amountCollectedPaise)} · receipt{" "}
                        {enrollment.feeReceiptNumber}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
              <History history={enrollment.history} />
            </CardContent>
          </Card>
        </div>

        <div className="grid min-w-0 content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{dispute.status === "OPEN" ? "Close this dispute" : "Outcome"}</h2>
              </CardTitle>
              {dispute.status === "OPEN" ? (
                <CardDescription>
                  Look into it with the student and the class first. Closing it can’t be undone.
                </CardDescription>
              ) : null}
            </CardHeader>
            <CardContent>
              {dispute.status === "OPEN" ? (
                <CloseDisputeForm disputeId={dispute.id} studentName={student.user.name} />
              ) : (
                <div className="grid gap-2 text-sm">
                  <p>
                    <Badge variant={meta.tone} size="sm">
                      {meta.label}
                    </Badge>{" "}
                    <span className="text-muted-foreground">
                      by {dispute.closedBy?.name ?? "an admin"}
                      {dispute.closedAt ? ` on ${formatDateTime(dispute.closedAt)}` : ""}
                    </span>
                  </p>
                  <p className="leading-relaxed whitespace-pre-line">{dispute.resolution}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Contact
            title="Student"
            name={student.user.name}
            email={student.user.email}
            phone={student.phone}
          />
          <Contact
            title="Class"
            name={enrollment.partner.name}
            email={enrollment.partner.email}
            phone={enrollment.partner.phone}
          />

          {others.length > 0 ? (
            <Card size="sm">
              <CardHeader>
                <CardTitle>
                  <h2>Other disputes on this coupon</h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-2 text-sm">
                  {others.map((other) => (
                    <li key={other.id} className="flex items-center justify-between gap-3">
                      <Link href={`/admin/disputes/${other.id}` as Route} className={linkClass}>
                        {DISPUTE_CATEGORY_META[other.category].label}
                      </Link>
                      <Badge variant={DISPUTE_STATUS_META[other.status].tone} size="sm">
                        {DISPUTE_STATUS_META[other.status].label}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function History({ history }: { history: AdminDispute["enrollment"]["history"] }) {
  return (
    <div className="grid gap-2">
      <h3 className="text-sm font-medium">Status history</h3>
      <ol className="grid gap-3 border-l border-border pl-4">
        {history.map((event) => (
          <li key={event.seq} className="relative text-sm">
            <span
              aria-hidden
              className="absolute top-1.5 -left-[1.3rem] size-2.5 rounded-full bg-border ring-2 ring-card"
            />
            <p>
              <span className="font-medium">{COUPON_STATUS_META[event.toStatus].label}</span>
              <span className="text-muted-foreground">
                {" "}
                · {ACTOR_LABEL[event.actorRole]}
                {event.actor ? ` (${event.actor.name})` : ""} · {formatDateTime(event.createdAt)}
              </span>
            </p>
            {event.amountCollectedPaise !== null ? (
              <p className="text-meta text-muted-foreground">
                Collected {formatINR(event.amountCollectedPaise)}, receipt {event.receiptNumber}
              </p>
            ) : null}
            {event.note ? <p className="text-meta text-muted-foreground">“{event.note}”</p> : null}
          </li>
        ))}
      </ol>
    </div>
  )
}

function Contact({
  title,
  name,
  email,
  phone,
}: {
  title: string
  name: string
  email: string
  phone: string | null
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{name}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <p className="flex items-center gap-2">
          <MailIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <a href={`mailto:${email}`} className={`truncate ${linkClass}`}>
            {email}
          </a>
        </p>
        {phone ? (
          <p className="flex items-center gap-2">
            <PhoneIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <a href={`tel:${phone.replace(/\s/g, "")}`} className={linkClass}>
              {phone}
            </a>
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
