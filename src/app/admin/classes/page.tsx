import { ArrowRightIcon, PlusIcon, SchoolIcon, SearchIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { LinkTabs } from "@/components/admin/link-tabs"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { NAV_FORWARD } from "@/components/motion/transitions"
import { CLASS_STATUS_META } from "@/lib/admin-labels"
import { formatPercentFromBps } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import {
  CLASS_STATUS_TABS,
  type ClassStatusTab,
  listClasses,
  parseClassTab,
} from "@/server/admin/classes"
import { requireAdmin } from "@/server/auth/session"

export const metadata: Metadata = { title: "Classes" }

function href(tab: ClassStatusTab, q?: string): Route {
  const params = new URLSearchParams()
  if (tab !== "all") params.set("status", tab)
  if (q) params.set("q", q)
  const query = params.toString()
  return (query ? `/admin/classes?${query}` : "/admin/classes") as Route
}

export default function ClassesPage(props: PageProps<"/admin/classes">) {
  return (
    <>
      <PageHeader
        title="Classes"
        description="Partner classes, their terms and courses. New classes start pending and go live once you approve them."
        actions={
          <Button nativeButton={false} render={<Link href="/admin/classes/new" />} variant="brand">
            <PlusIcon aria-hidden />
            Add a class
          </Button>
        }
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading classes" className="grid gap-4">
            <Skeleton className="h-11 w-96 max-w-full rounded-lg" />
            <Skeleton className="h-96 rounded-xl" />
          </LoadingRegion>
        }
      >
        <ClassList {...props} />
      </Suspense>
    </>
  )
}

async function ClassList({ searchParams }: PageProps<"/admin/classes">) {
  await requireAdmin()
  const params = await searchParams
  const tab = parseClassTab(firstParam(params.status))
  const q = firstParam(params.q)?.trim().slice(0, 60) || undefined
  const { classes, counts } = await listClasses(tab, q)

  return (
    <div className="stack-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <LinkTabs
          label="Class status"
          items={CLASS_STATUS_TABS.map((option) => ({
            href: href(option.id, q),
            label: option.label,
            count: counts[option.id],
            current: option.id === tab,
          }))}
        />
        <form action="/admin/classes" method="get" role="search" className="relative sm:w-72">
          {tab !== "all" ? <input type="hidden" name="status" value={tab} /> : null}
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            maxLength={60}
            placeholder="Search by name or area"
            aria-label="Search classes"
            className="pl-9"
          />
        </form>
      </div>

      {classes.length === 0 ? (
        <EmptyState
          icon={SchoolIcon}
          illustration={q ? "search" : "lost"}
          variant="dashed"
          title={q ? "No classes match" : "No classes here"}
          description={
            q
              ? `Nothing matches “${q}”. Check the spelling.`
              : "Classes with this status show up here."
          }
          action={
            q ? (
              <Button variant="outline" nativeButton={false} render={<Link href={href(tab)} />}>
                Clear search
              </Button>
            ) : null
          }
        />
      ) : (
        <Card>
          <CardContent>
            <ul className="-mx-2 grid">
              {classes.map((row) => {
                const status = CLASS_STATUS_META[row.status]
                return (
                  <li key={row.id} className="not-last:border-b not-last:border-border/70">
                    <Link
                      href={`/admin/classes/${row.id}` as Route}
                      transitionTypes={NAV_FORWARD}
                      className="flex items-start gap-3 rounded-lg px-2 py-3.5 outline-hidden transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span className="grid min-w-0 flex-1 gap-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{row.name}</span>
                          <Badge variant={status.tone} size="sm">
                            {status.label}
                          </Badge>
                        </span>
                        <span className="text-meta text-muted-foreground">
                          {row.locality}, {row.city} · {row._count.courses} course
                          {row._count.courses === 1 ? "" : "s"} · {row._count.members} login
                          {row._count.members === 1 ? "" : "s"}
                        </span>
                        <span className="text-meta text-muted-foreground tabular-nums">
                          Discount {formatPercentFromBps(row.discountBps)} · commission{" "}
                          {formatPercentFromBps(row.commissionBps)} · coupons valid{" "}
                          {row.couponValidityDays} days · {row._count.enrollments} coupons,{" "}
                          {row.feePaid} fee paid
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
    </div>
  )
}
