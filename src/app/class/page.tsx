import { DownloadIcon, InboxIcon, PhoneIcon, SearchXIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { StatusPill } from "@/components/brand/status-pill"
import { CouponCheck } from "@/components/class/coupon-check"
import { LeadFilters } from "@/components/class/lead-filters"
import { LeadRowAction } from "@/components/class/lead-row-action"
import { FormAlert } from "@/components/forms/form-alert"
import { PageHeader, SectionTitle } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Pager } from "@/components/ui/pager"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import {
  LEAD_TABS,
  leadFilterQuery,
  type LeadFilters as Filters,
  leadsHref,
  parseLeadFilters,
} from "@/lib/class-leads"
import { NAV_FORWARD } from "@/components/motion/transitions"
import { type CouponStatus } from "@/lib/coupon-status"
import { formatDate, formatDateTime } from "@/lib/format"
import { formatIndianMobile } from "@/lib/phone"
import { cn } from "@/lib/utils"
import { type LeadRow, listClassCourses, listLeads, shownStatus } from "@/server/class/leads"
import { getClassScope } from "@/server/class/scope"

export const metadata: Metadata = { title: "Leads" }

export default function ClassLeadsPage(props: PageProps<"/class">) {
  return (
    <Suspense fallback={<InboxSkeleton />}>
      <Inbox {...props} />
    </Suspense>
  )
}

function InboxSkeleton() {
  return (
    <LoadingRegion label="Loading leads" className="grid gap-6">
      <div className="grid gap-3">
        <Skeleton className="h-9 w-64 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-10 w-full max-w-md rounded-lg" />
      <div className="grid gap-2">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-16 rounded-lg" />
        ))}
      </div>
    </LoadingRegion>
  )
}

/** The date that matters for a lead's current status. */
function statusDate(lead: LeadRow, status: CouponStatus): string {
  switch (status) {
    case "COUPON_ISSUED":
      return lead.coupon ? `Valid until ${formatDateTime(lead.coupon.expiresAt)}` : ""
    case "APPLIED":
      return lead.appliedAt ? `Applied ${formatDateTime(lead.appliedAt)}` : ""
    case "ADMITTED":
      return lead.admittedAt ? `Admitted ${formatDateTime(lead.admittedAt)}` : ""
    case "FEE_PAID":
      return lead.feePaidAt ? `Paid ${formatDate(lead.feePaidAt)}` : ""
    case "EXPIRED":
      return lead.coupon ? `Expired ${formatDate(lead.coupon.expiresAt)}` : ""
    default:
      return lead.closedAt ? `${formatDate(lead.closedAt)}` : ""
  }
}

async function Inbox({ searchParams }: PageProps<"/class">) {
  const scope = await getClassScope()
  const filters = parseLeadFilters(await searchParams)
  const now = new Date()
  const [{ items, counts, pages }, courses] = await Promise.all([
    listLeads(scope, filters, now),
    listClassCourses(scope),
  ])
  const filtered = Boolean(filters.q || filters.course)
  const exportQuery = leadFilterQuery({ ...filters, page: undefined })

  return (
    <div className="stack-8">
      <PageHeader
        title={scope.partnerName}
        description={`${scope.partnerLocality}, Pune · Signed in as ${scope.userName} (${scope.isOwner ? "Owner" : "Staff"})`}
        actions={
          scope.isOwner ? (
            <Button
              variant="outline"
              nativeButton={false}
              render={
                <a href={`/class/leads/export${exportQuery ? `?${exportQuery}` : ""}`} download />
              }
            >
              <DownloadIcon aria-hidden />
              Export CSV
            </Button>
          ) : null
        }
      />

      {scope.partnerStatus === "PENDING" ? (
        <FormAlert tone="info" title="Your class is under review">
          Students can’t get coupons for {scope.partnerName} until the ClassRefer team approves your
          listing.
        </FormAlert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Check a coupon</h2>
          </CardTitle>
          <CardDescription>
            When a student comes in, type their code or scan the QR on their coupon.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CouponCheck />
        </CardContent>
      </Card>

      <section aria-labelledby="leads-title" className="grid grid-cols-1 gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <SectionTitle id="leads-title">Leads</SectionTitle>
          <p className="text-meta text-muted-foreground">
            Students with a coupon for {scope.partnerName}, latest activity first.
          </p>
        </div>

        <nav aria-label="Lead status" className="-mx-1 [scrollbar-width:none] overflow-x-auto">
          <ul className="flex w-max gap-1 rounded-lg bg-muted p-1">
            {LEAD_TABS.map((tab) => {
              const active = filters.tab === tab.id
              return (
                <li key={tab.id}>
                  <Link
                    href={leadsHref({ ...filters, tab: tab.id, page: 1 })}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-sm font-medium whitespace-nowrap outline-hidden transition-colors focus-visible:outline-2 focus-visible:outline-ring sm:gap-2 sm:px-3",
                      active
                        ? "bg-card text-foreground shadow-xs ring-1 ring-border"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {tab.label}
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {counts[tab.id]}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        <LeadFilters filters={filters} courses={courses} />

        {items.length === 0 ? (
          <EmptyInbox filters={filters} filtered={filtered} total={counts.all} />
        ) : (
          <Card size="sm">
            <CardContent>
              <ul className="-mx-2 grid grid-cols-1">
                {items.map((lead) => (
                  <LeadItem key={lead.id} lead={lead} now={now.getTime()} />
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
        <Pager
          page={filters.page}
          pages={pages}
          href={(page) => leadsHref({ ...filters, page })}
          className="mt-2"
        />
      </section>
    </div>
  )
}

function LeadItem({ lead, now }: { lead: LeadRow; now: number }) {
  const status = shownStatus(lead, now)
  const name = lead.student.user.name
  return (
    // A fixed last column keeps every row's columns aligned, whatever its button says.
    <li className="grid grid-cols-1 items-center gap-x-4 gap-y-2 rounded-lg px-2 py-3 not-last:border-b not-last:border-border/70 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1fr)_9.5rem]">
      <div className="min-w-0">
        <Link
          href={`/class/admissions/${lead.id}` as Route}
          transitionTypes={NAV_FORWARD}
          className="block truncate rounded-sm font-medium underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {name}
        </Link>
        {lead.student.phone ? (
          <a
            href={`tel:${lead.student.phone}`}
            className="inline-flex min-h-6 items-center gap-1 rounded-sm text-meta text-muted-foreground tabular-nums underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            <PhoneIcon className="size-3" aria-hidden />
            {formatIndianMobile(lead.student.phone)}
          </a>
        ) : (
          <span className="text-meta text-muted-foreground">No phone on file</span>
        )}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm">{lead.course.title}</p>
        <p className="font-mono text-xs tracking-wide text-muted-foreground">
          {lead.coupon?.code ?? "—"}
        </p>
      </div>
      <div className="grid min-w-0 justify-items-start gap-1">
        <StatusPill status={status} size="sm" />
        <span className="truncate text-xs text-muted-foreground">{statusDate(lead, status)}</span>
      </div>
      <div className="sm:justify-self-end">
        <LeadRowAction enrollmentId={lead.id} status={status} studentName={name} />
      </div>
    </li>
  )
}

function EmptyInbox({
  filters,
  filtered,
  total,
}: {
  filters: Filters
  filtered: boolean
  total: number
}) {
  if (filtered) {
    return (
      <EmptyState
        icon={SearchXIcon}
        variant="muted"
        size="sm"
        title="No leads match"
        description={
          filters.q
            ? `Nothing for “${filters.q}” in this list. Try a full coupon code, the last digits of a phone number, or part of a name.`
            : "No leads for this course in this list."
        }
        action={
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link href={leadsHref({ tab: filters.tab })} />}
          >
            Clear search
          </Button>
        }
      />
    )
  }
  if (total === 0) {
    return (
      <EmptyState
        icon={InboxIcon}
        variant="dashed"
        title="No leads yet"
        description="When a student gets a ClassRefer coupon for one of your courses, they show up here with their phone number."
      />
    )
  }
  const message: Record<Filters["tab"], { title: string; description: string }> = {
    needs: {
      title: "Nothing needs action",
      description: "Every coupon is either fee paid or closed. New coupons show up here.",
    },
    paid: {
      title: "No fee-paid admissions yet",
      description: "Record a fee on a lead to see it here.",
    },
    closed: {
      title: "Nothing closed",
      description: "Declined, expired and withdrawn coupons show up here.",
    },
    all: { title: "No leads yet", description: "" },
  }
  return (
    <EmptyState
      icon={InboxIcon}
      variant="muted"
      size="sm"
      title={message[filters.tab].title}
      description={message[filters.tab].description}
    />
  )
}
