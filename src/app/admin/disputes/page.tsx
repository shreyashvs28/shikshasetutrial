import { ArrowRightIcon, FlagIcon, InboxIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { StatusPill } from "@/components/brand/status-pill"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Pager, parsePage } from "@/components/ui/pager"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { NAV_FORWARD } from "@/components/motion/transitions"
import { DISPUTE_CATEGORY_META, DISPUTE_STATUS_META } from "@/lib/disputes"
import { formatDateTime } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import { cn } from "@/lib/utils"
import { requireAdmin } from "@/server/auth/session"
import { type DisputeView, listDisputes } from "@/server/queries/admin-disputes"

export const metadata: Metadata = { title: "Disputes" }

const DAY_MS = 24 * 60 * 60 * 1000

function href(view: DisputeView, page = 1): Route {
  const params = new URLSearchParams()
  if (view === "closed") params.set("status", "closed")
  if (page > 1) params.set("page", String(page))
  const query = params.toString()
  return (query ? `/admin/disputes?${query}` : "/admin/disputes") as Route
}

export default function DisputesPage(props: PageProps<"/admin/disputes">) {
  return (
    <div className="stack-4">
      <PageHeader
        title="Disputes"
        description="Problems students reported with a coupon or admission. Classes never see these. Reply to close each one; the student is notified."
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading disputes" className="grid gap-4">
            <Skeleton className="h-9 w-56 rounded-lg" />
            <Skeleton className="h-96 rounded-xl" />
          </LoadingRegion>
        }
      >
        <DisputeQueue {...props} />
      </Suspense>
    </div>
  )
}

async function DisputeQueue({ searchParams }: PageProps<"/admin/disputes">) {
  await requireAdmin()
  const query = await searchParams
  const view: DisputeView = firstParam(query.status) === "closed" ? "closed" : "open"
  const page = parsePage(firstParam(query.page))
  const { items, counts, pages } = await listDisputes(view, page)
  const now = new Date().getTime()

  const tab = (target: DisputeView, label: string, count: number) => (
    <Link
      href={href(target)}
      aria-current={view === target ? "page" : undefined}
      className={cn(
        "inline-flex h-9 items-center gap-2 rounded-md px-3 text-sm font-medium outline-hidden transition-colors focus-visible:outline-2 focus-visible:outline-ring",
        view === target
          ? "bg-card text-foreground shadow-xs ring-1 ring-border"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
      <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
    </Link>
  )

  return (
    <div className="grid gap-4">
      <nav aria-label="Dispute status" className="flex w-fit gap-1 rounded-lg bg-muted p-1">
        {tab("open", "Open", counts.open)}
        {tab("closed", "Closed", counts.closed)}
      </nav>

      {items.length === 0 ? (
        <EmptyState
          icon={view === "open" ? InboxIcon : FlagIcon}
          illustration={view === "open" ? "all-clear" : "inbox"}
          variant="dashed"
          title={view === "open" ? "No open disputes" : "No closed disputes yet"}
          description={
            view === "open"
              ? "When a student reports a problem, it shows up here, oldest first."
              : "Disputes you resolve or dismiss are kept here with your reply."
          }
        />
      ) : (
        <Card>
          <CardContent>
            <ul className="-mx-2 grid">
              {items.map((dispute) => {
                const days = Math.floor((now - dispute.createdAt.getTime()) / DAY_MS)
                const meta = DISPUTE_STATUS_META[dispute.status]
                return (
                  <li key={dispute.id} className="not-last:border-b not-last:border-border/70">
                    <Link
                      href={`/admin/disputes/${dispute.id}` as Route}
                      transitionTypes={NAV_FORWARD}
                      className="flex items-start gap-3 rounded-lg px-2 py-3.5 outline-hidden transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span className="grid min-w-0 flex-1 gap-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">
                            {DISPUTE_CATEGORY_META[dispute.category].label}
                          </span>
                          <Badge variant={meta.tone} size="sm">
                            {meta.label}
                          </Badge>
                          <StatusPill status={dispute.enrollment.status} size="sm" />
                        </span>
                        <span className="text-meta text-muted-foreground">
                          {dispute.student.user.name} · {dispute.enrollment.partner.name},{" "}
                          {dispute.enrollment.course.title}
                          {dispute.enrollment.coupon ? (
                            <span className="font-mono"> · {dispute.enrollment.coupon.code}</span>
                          ) : null}
                        </span>
                        <span className="line-clamp-2 text-meta leading-snug text-foreground/80">
                          {dispute.message}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          Reported {formatDateTime(dispute.createdAt)}
                          {dispute.status === "OPEN"
                            ? days >= 1
                              ? ` · waiting ${days} day${days === 1 ? "" : "s"}`
                              : " · today"
                            : dispute.closedAt
                              ? ` · closed ${formatDateTime(dispute.closedAt)}`
                              : ""}
                        </span>
                      </span>
                      <ArrowRightIcon
                        className="mt-1 size-4 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>
      )}
      <Pager page={page} pages={pages} href={(target) => href(view, target)} className="mt-2" />
    </div>
  )
}
