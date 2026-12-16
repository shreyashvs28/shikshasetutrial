import {
  BadgeCheckIcon,
  BanknoteIcon,
  ExternalLinkIcon,
  FlagIcon,
  PencilIcon,
  PlusIcon,
  TicketIcon,
} from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { AuditChanges } from "@/components/admin/audit-changes"
import { BackLink, DetailList, linkClass } from "@/components/admin/link-tabs"
import { StatCard, StatGrid } from "@/components/dashboard/stats"
import { FormAlert } from "@/components/forms/form-alert"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { ADMIN_ACTION_LABEL, CLASS_STATUS_META } from "@/lib/admin-labels"
import { examLabel, modeLabel } from "@/lib/catalog"
import { formatDate, formatDateTime, formatINR, formatPercentFromBps } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import { getAdminClass } from "@/server/admin/classes"
import { requireAdmin } from "@/server/auth/session"

import { CreateClassAccountForm } from "../../class-accounts/_components/create-class-account-form"
import { ResendInviteButton } from "../../class-accounts/_components/resend-invite-button"
import { ClassStatusForm } from "../_components/class-status-form"
import { CourseToggle } from "../_components/course-toggle"
import { TermsForm } from "../_components/terms-form"

export const metadata: Metadata = { title: "Class" }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default function AdminClassPage(props: PageProps<"/admin/classes/[id]">) {
  return (
    <>
      <BackLink href="/admin/classes">All classes</BackLink>
      <Suspense
        fallback={
          <LoadingRegion label="Loading class" className="grid gap-6">
            <Skeleton className="h-9 w-72 max-w-full" />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-[7.5rem] rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-96 rounded-xl" />
          </LoadingRegion>
        }
      >
        <ClassView {...props} />
      </Suspense>
    </>
  )
}

function savedMessage(saved: string | null, kept: string | null): string | null {
  switch (saved) {
    case "created":
      return "Class added. It's pending review: add its courses and logins, then approve it."
    case "details":
      return "Details saved. The class page shows them now."
    case "terms": {
      const count = Number(kept)
      return `Terms changed for new coupons.${count > 0 ? ` ${count} open coupon${count === 1 ? "" : "s"} keep${count === 1 ? "s" : ""} the old terms.` : ""}`
    }
    case "course":
      return "Course saved."
    default:
      return null
  }
}

async function ClassView({ params, searchParams }: PageProps<"/admin/classes/[id]">) {
  await requireAdmin()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const data = await getAdminClass(id)
  if (!data) notFound()
  const query = await searchParams
  const saved = savedMessage(firstParam(query.saved), firstParam(query.kept))
  const { partner, stats, history } = data
  const status = CLASS_STATUS_META[partner.status]
  const activeCourses = partner.courses.filter((course) => course.isActive)

  return (
    <div className="stack-6">
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-2">
            {partner.name}
            <Badge variant={status.tone}>{status.label}</Badge>
          </span>
        }
        description={`${partner.locality}, ${partner.city} · added ${formatDate(partner.createdAt)}${partner.verifiedAt ? ` · approved ${formatDate(partner.verifiedAt)}` : ""}`}
        actions={
          <>
            {partner.status === "ACTIVE" ? (
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link href={`/classes/${partner.slug}` as Route} target="_blank" />}
              >
                <ExternalLinkIcon aria-hidden />
                Public page
              </Button>
            ) : null}
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link href={`/admin/classes/${partner.id}/edit` as Route} />}
            >
              <PencilIcon aria-hidden />
              Edit details
            </Button>
          </>
        }
      />
      {saved ? <FormAlert tone="success">{saved}</FormAlert> : null}

      <StatGrid>
        <StatCard
          icon={TicketIcon}
          label="Coupons issued"
          value={stats.coupons}
          detail={`${stats.openCoupons} open now`}
        />
        <StatCard icon={BadgeCheckIcon} label="Fee-paid admissions" value={stats.feePaid} />
        <StatCard
          emphasis
          icon={BanknoteIcon}
          label="Commission"
          value={formatINR(stats.commissionPaise)}
          detail="On fee-paid admissions"
        />
        <StatCard
          icon={FlagIcon}
          label="Open fraud flags"
          value={stats.openFlags}
          detail={
            stats.openFlags > 0 ? (
              <Link href={`/admin/fraud?class=${partner.id}` as Route} className={linkClass}>
                Review
              </Link>
            ) : (
              "None"
            )
          }
        />
      </StatGrid>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Terms</h2>
              </CardTitle>
              <CardDescription>
                Now: {formatPercentFromBps(partner.discountBps)} off for students,{" "}
                {formatPercentFromBps(partner.commissionBps)} commission, coupons valid{" "}
                {partner.couponValidityDays} days. Each coupon keeps the terms it was issued with.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <TermsForm
                partnerId={partner.id}
                current={{
                  discountBps: partner.discountBps,
                  commissionBps: partner.commissionBps,
                  couponValidityDays: partner.couponValidityDays,
                }}
                courses={(activeCourses.length > 0 ? activeCourses : partner.courses).map(
                  (course) => ({
                    id: course.id,
                    title: course.title,
                    baseFeePaise: course.baseFeePaise,
                  }),
                )}
                openCoupons={stats.openCoupons}
              />
            </CardContent>
          </Card>

          <Card id="courses">
            <CardHeader>
              <CardTitle>
                <h2>Courses</h2>
              </CardTitle>
              <CardDescription>
                {activeCourses.length} of {partner.courses.length} open for coupons. Fee changes
                apply to coupons issued afterwards.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              {partner.courses.length === 0 ? (
                <EmptyState
                  size="sm"
                  variant="muted"
                  illustration="coupons"
                  title="No courses yet"
                  description="Students get coupons for a course, so add at least one."
                />
              ) : (
                <ul className="-mx-2 grid">
                  {partner.courses.map((course) => (
                    <li
                      key={course.id}
                      className="flex flex-wrap items-center gap-3 px-2 py-3 not-last:border-b not-last:border-border/70"
                    >
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/admin/classes/${partner.id}/courses/${course.id}` as Route}
                            className="font-medium underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            {course.title}
                          </Link>
                          {course.isActive ? null : (
                            <Badge size="sm" variant="neutral">
                              Closed
                            </Badge>
                          )}
                        </span>
                        <span className="text-meta text-muted-foreground tabular-nums">
                          {formatINR(course.baseFeePaise)} · {examLabel(course.examTrack)} ·{" "}
                          {modeLabel(course.mode)} · {course.durationMonths} months ·{" "}
                          {course._count.enrollments} coupon
                          {course._count.enrollments === 1 ? "" : "s"}
                        </span>
                      </span>
                      <CourseToggle
                        partnerId={partner.id}
                        courseId={course.id}
                        isActive={course.isActive}
                        title={course.title}
                      />
                    </li>
                  ))}
                </ul>
              )}
              <Button
                variant="outline"
                className="w-fit"
                nativeButton={false}
                render={<Link href={`/admin/classes/${partner.id}/courses/new` as Route} />}
              >
                <PlusIcon aria-hidden />
                Add a course
              </Button>
            </CardContent>
          </Card>

          <Card id="people">
            <CardHeader>
              <CardTitle>
                <h2>People</h2>
              </CardTitle>
              <CardDescription>
                Owners also see analytics, the commission statement and exports. Staff verify
                coupons and record admissions.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6">
              {partner.members.length === 0 ? (
                <EmptyState
                  size="sm"
                  variant="muted"
                  illustration="referrals"
                  title="No logins yet"
                  description="Add the owner first. They get an email to choose a password."
                />
              ) : (
                <ul className="-mx-2 grid">
                  {partner.members.map((member) => (
                    <li
                      key={member.id}
                      className="flex flex-wrap items-center gap-3 px-2 py-3 not-last:border-b not-last:border-border/70"
                    >
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="font-medium">{member.name}</span>
                        <span className="truncate text-meta text-muted-foreground">
                          {member.email} · {member.partnerRole === "OWNER" ? "Owner" : "Staff"}
                        </span>
                      </span>
                      {member.invitePending ? (
                        <span className="flex items-center gap-2">
                          <Badge variant="warning" size="sm">
                            Invite sent
                          </Badge>
                          <ResendInviteButton userId={member.id} name={member.name} />
                        </span>
                      ) : (
                        <Badge variant="success" size="sm">
                          Active
                        </Badge>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {partner.status === "SUSPENDED" ? (
                <p className="text-meta text-muted-foreground">
                  Reactivate the class before adding people.
                </p>
              ) : (
                <div className="grid gap-3 border-t border-border/70 pt-5">
                  <h3 className="text-sm font-medium">Add a person</h3>
                  <CreateClassAccountForm
                    fixedPartnerId={partner.id}
                    partners={[
                      {
                        id: partner.id,
                        name: partner.name,
                        locality: partner.locality,
                        status: partner.status,
                      },
                    ]}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Status</h2>
              </CardTitle>
              <CardDescription>
                {partner.status === "PENDING"
                  ? "Not visible to students yet."
                  : partner.status === "ACTIVE"
                    ? "Listed in the catalog and accepting coupons."
                    : "Hidden from students. Its staff can't sign in."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ClassStatusForm
                partnerId={partner.id}
                status={partner.status}
                hasActiveCourse={activeCourses.length > 0}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Details</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Web address", value: `/classes/${partner.slug}` },
                  { label: "Phone", value: partner.phone },
                  { label: "Email", value: partner.email },
                  {
                    label: "Address",
                    value: `${partner.addressLine}, ${partner.locality}, ${partner.city} ${partner.pincode}`,
                    wide: true,
                  },
                  { label: "Website", value: partner.website ?? "—" },
                  { label: "Established", value: partner.establishedYear ?? "—" },
                ]}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Recent admin changes</h2>
              </CardTitle>
              <CardDescription>
                <Link href={`/admin/audit?class=${partner.id}` as Route} className={linkClass}>
                  Full history in the audit log
                </Link>
              </CardDescription>
            </CardHeader>
            <CardContent>
              {history.length === 0 ? (
                <p className="text-sm text-muted-foreground">No admin changes yet.</p>
              ) : (
                <ol className="grid gap-4">
                  {history.map((entry) => (
                    <li key={entry.id} className="grid gap-1">
                      <p className="text-sm font-medium">{ADMIN_ACTION_LABEL[entry.action]}</p>
                      <p className="text-xs text-muted-foreground">
                        {entry.actor.name} · {formatDateTime(entry.createdAt)}
                      </p>
                      <AuditChanges before={entry.before} after={entry.after} />
                      {entry.reason ? (
                        <p className="text-meta leading-snug text-foreground/80">
                          “{entry.reason}”
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
