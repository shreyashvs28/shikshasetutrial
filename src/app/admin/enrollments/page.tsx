import { DownloadIcon, FlagIcon, SearchXIcon, TicketIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { StatusPill } from "@/components/brand/status-pill"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Pager } from "@/components/ui/pager"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  enrollmentFilterQuery,
  enrollmentsHref,
  hasEnrollmentFilters,
  parseEnrollmentFilters,
} from "@/lib/admin-enrollments"
import { NAV_FORWARD } from "@/components/motion/transitions"
import { isLapsed } from "@/lib/coupon-status"
import { formatDate, formatINR } from "@/lib/format"
import { enrollmentFilterOptions, listEnrollments } from "@/server/admin/enrollments"
import { requireAdmin } from "@/server/auth/session"

import { EnrollmentFilters } from "./_components/enrollment-filters"

export const metadata: Metadata = { title: "Enrollments" }

export default function EnrollmentsPage(props: PageProps<"/admin/enrollments">) {
  return (
    <>
      <PageHeader
        title="Enrollments"
        description="Every coupon across every class, newest first. Open one to see its history, check its audit chain, or change its status."
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading enrollments" className="grid gap-4">
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-[32rem] rounded-xl" />
          </LoadingRegion>
        }
      >
        <EnrollmentTable {...props} />
      </Suspense>
    </>
  )
}

async function EnrollmentTable({ searchParams }: PageProps<"/admin/enrollments">) {
  await requireAdmin()
  const filters = parseEnrollmentFilters(await searchParams)
  const now = new Date()
  const [{ items, total, pages }, options] = await Promise.all([
    listEnrollments(filters, now),
    enrollmentFilterOptions(filters.partner),
  ])
  const exportQuery = enrollmentFilterQuery({ ...filters, page: undefined })

  return (
    <div className="stack-4">
      <EnrollmentFilters filters={filters} classes={options.classes} courses={options.courses} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {total.toLocaleString("en-IN")} enrollment{total === 1 ? "" : "s"}
          {hasEnrollmentFilters(filters) ? (
            <>
              {" "}
              ·{" "}
              <Link
                href="/admin/enrollments"
                className="font-medium text-brand-ink underline-offset-4 hover:underline"
              >
                Clear filters
              </Link>
            </>
          ) : null}
        </p>
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={
            <a href={`/admin/enrollments/export${exportQuery ? `?${exportQuery}` : ""}`} download />
          }
        >
          <DownloadIcon aria-hidden />
          Export CSV
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={hasEnrollmentFilters(filters) ? SearchXIcon : TicketIcon}
          variant="dashed"
          title={hasEnrollmentFilters(filters) ? "No enrollments match" : "No enrollments yet"}
          description={
            hasEnrollmentFilters(filters)
              ? "Try fewer filters, or check the code or phone number."
              : "They appear here when students get coupons."
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
          <Table>
            <TableCaption className="sr-only">Enrollments matching the filters</TableCaption>
            <TableHeader className="bg-muted/35">
              <TableRow>
                <TableHead scope="col">Student</TableHead>
                <TableHead scope="col">Class and course</TableHead>
                <TableHead scope="col">Coupon</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col" className="text-right">
                  Fee
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Commission
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((row) => {
                const status = isLapsed(row, now.getTime()) ? "EXPIRED" : row.status
                const flags = row._count.fraudFlags + row._count.disputes
                return (
                  <TableRow key={row.id}>
                    <TableCell className="py-2.5">
                      <Link
                        href={`/admin/enrollments/${row.id}` as Route}
                        transitionTypes={NAV_FORWARD}
                        className="font-medium underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {row.student.user.name}
                      </Link>
                      <p className="max-w-56 truncate text-meta text-muted-foreground">
                        {row.student.user.email}
                      </p>
                    </TableCell>
                    <TableCell className="py-2.5">
                      <p className="max-w-64 truncate">{row.partner.name}</p>
                      <p className="max-w-64 truncate text-meta text-muted-foreground">
                        {row.course.title}
                      </p>
                    </TableCell>
                    <TableCell className="py-2.5">
                      <p className="font-mono text-meta">{row.coupon?.code ?? "—"}</p>
                      <p className="text-meta text-muted-foreground">
                        Issued {formatDate(row.createdAt)}
                      </p>
                    </TableCell>
                    <TableCell className="py-2.5">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <StatusPill status={status} size="sm" />
                        {flags > 0 ? (
                          <Badge variant="warning" size="sm" title="Open fraud flags or disputes">
                            <FlagIcon className="size-3" aria-hidden />
                            {flags}
                            <span className="sr-only"> open flags or disputes</span>
                          </Badge>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell className="py-2.5 text-right tabular-nums">
                      {row.coupon ? formatINR(row.coupon.finalFeePaise) : "—"}
                      {row.amountCollectedPaise !== null &&
                      row.coupon &&
                      row.amountCollectedPaise !== row.coupon.finalFeePaise ? (
                        <p className="text-xs text-warning">
                          Collected {formatINR(row.amountCollectedPaise)}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="py-2.5 text-right text-muted-foreground tabular-nums">
                      {row.coupon && row.status === "FEE_PAID"
                        ? formatINR(row.coupon.commissionPaise)
                        : "—"}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <Pager
        page={filters.page}
        pages={pages}
        href={(page) => enrollmentsHref({ ...filters, page })}
        className="mt-2"
      />
    </div>
  )
}
