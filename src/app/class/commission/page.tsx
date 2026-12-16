import { DownloadIcon, ReceiptTextIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { OwnersOnly } from "@/components/class/owners-only"
import { DashboardSkeleton, StatCard, StatGrid } from "@/components/dashboard/stats"
import { PageHeader, SectionTitle } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { NAV_FORWARD } from "@/components/motion/transitions"
import { formatDate, formatINR, formatMonthKey, formatPercentFromBps } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import { cn } from "@/lib/utils"
import {
  getCommissionMonths,
  getCommissionStatement,
  parseStatementPeriod,
  type StatementPeriod,
} from "@/server/class/commission"
import { getClassScope } from "@/server/class/scope"

export const metadata: Metadata = { title: "Commission statement" }

const periodLabel = (period: StatementPeriod) =>
  period.kind === "month" ? formatMonthKey(period.key) : `the year ${period.year}`

const periodQuery = (period: StatementPeriod) =>
  period.kind === "month" ? `month=${period.key}` : `year=${period.key}`

export default function CommissionPage(props: PageProps<"/class/commission">) {
  return (
    <Suspense fallback={<DashboardSkeleton label="Loading commission statement" stats={3} />}>
      <Commission {...props} />
    </Suspense>
  )
}

async function Commission({ searchParams }: PageProps<"/class/commission">) {
  const scope = await getClassScope()
  if (!scope.isOwner) return <OwnersOnly what="the commission statement" />
  const query = await searchParams
  const now = new Date()
  const period = parseStatementPeriod(
    { month: firstParam(query.month), year: firstParam(query.year) },
    now,
  )
  const [statement, months] = await Promise.all([
    getCommissionStatement(scope, period),
    getCommissionMonths(scope, now),
  ])
  const { totals } = statement
  const years = [...new Set(months.map((month) => month.key.slice(0, 4)))]

  return (
    <div className="stack-8">
      <PageHeader
        title="Commission statement"
        description={`ClassRefer’s commission on ${scope.partnerName}’s fee-paid admissions. Each admission’s commission was fixed on its coupon when it was issued.`}
        actions={
          <Button
            variant="outline"
            nativeButton={false}
            render={<a href={`/class/commission/export?${periodQuery(period)}`} download />}
          >
            <DownloadIcon aria-hidden />
            Export CSV
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="grid min-w-0 grid-cols-1 content-start gap-6">
          <SectionTitle>
            {period.kind === "month" ? formatMonthKey(period.key) : `Year ${period.year}`}
          </SectionTitle>
          <StatGrid className="lg:grid-cols-3">
            <StatCard
              emphasis
              icon={ReceiptTextIcon}
              label="Commission"
              value={formatINR(totals.commissionPaise)}
              detail="Owed to ClassRefer for this period"
            />
            <StatCard
              label="Fee-paid admissions"
              value={totals.admissions}
              detail={
                totals.reversed > 0 ? `${totals.reversed} reversed, not counted` : "None reversed"
              }
            />
            <StatCard
              label="Fee collected"
              value={formatINR(totals.collectedPaise)}
              detail="As recorded by your staff"
            />
          </StatGrid>

          {statement.lines.length === 0 ? (
            <EmptyState
              icon={ReceiptTextIcon}
              illustration="charts"
              variant="dashed"
              size="sm"
              title={`No fee-paid admissions in ${periodLabel(period)}`}
              description="Admissions appear here in the month their fee is recorded."
            />
          ) : (
            <Card size="sm">
              <CardContent>
                <Table mobile="stack">
                  <caption className="sr-only">
                    Fee-paid admissions and commission for {periodLabel(period)}
                  </caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-0">Fee paid</TableHead>
                      <TableHead>Student and course</TableHead>
                      <TableHead>Receipt</TableHead>
                      <TableHead className="text-right">Collected</TableHead>
                      <TableHead className="text-right">Coupon fee</TableHead>
                      <TableHead className="pr-0 text-right">Commission</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {statement.lines.map((line) => (
                      <TableRow
                        key={line.enrollmentId}
                        className={line.reversed ? "text-muted-foreground" : undefined}
                      >
                        <TableCell label="Fee paid" className="pl-0 whitespace-nowrap">
                          {formatDate(line.feePaidAt)}
                        </TableCell>
                        <TableCell primary className="max-w-64">
                          <Link
                            href={`/class/admissions/${line.enrollmentId}` as Route}
                            transitionTypes={NAV_FORWARD}
                            className="block truncate rounded-sm font-medium underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            {line.studentName}
                          </Link>
                          <span className="block truncate text-xs text-muted-foreground">
                            {line.courseTitle} · <span className="font-mono">{line.code}</span>
                          </span>
                        </TableCell>
                        <TableCell label="Receipt" className="font-mono text-xs break-all">
                          {line.receiptNumber}
                        </TableCell>
                        <TableCell label="Collected" className="text-right tabular-nums">
                          {formatINR(line.collectedPaise)}
                        </TableCell>
                        <TableCell label="Coupon fee" className="text-right tabular-nums">
                          {formatINR(line.couponFeePaise)}
                        </TableCell>
                        <TableCell label="Commission" className="pr-0 text-right tabular-nums">
                          {line.reversed ? (
                            <Badge variant="neutral" size="sm">
                              Reversed
                            </Badge>
                          ) : (
                            <span>
                              <span className="font-medium">{formatINR(line.commissionPaise)}</span>
                              <span className="block text-xs text-muted-foreground">
                                {formatPercentFromBps(line.commissionBps)}
                              </span>
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
          <p className="text-meta leading-snug text-muted-foreground">
            Commission is a share of each coupon’s final fee. An admission ClassRefer cancelled
            after payment (for a refund, say) is shown as reversed and owes nothing. This is a
            statement, not an invoice.
          </p>
        </div>

        <Card size="sm" className="h-fit">
          <CardHeader>
            <CardTitle>
              <h2>Months</h2>
            </CardTitle>
            <CardDescription>Last 12 months, newest first.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="-mx-2 grid">
              {months.map((month) => {
                const active = period.kind === "month" && period.key === month.key
                return (
                  <li key={month.key}>
                    <Link
                      href={`/class/commission?month=${month.key}` as Route}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm outline-hidden transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring",
                        active && "bg-accent font-medium",
                      )}
                    >
                      <span>{formatMonthKey(month.key)}</span>
                      <span className="text-right tabular-nums">
                        {formatINR(month.commissionPaise)}
                        <span className="block text-xs text-muted-foreground">
                          {month.admissions} admission{month.admissions === 1 ? "" : "s"}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2 border-t border-border/70 pt-3">
              {years.map((year) => (
                <Button
                  key={year}
                  size="sm"
                  variant={period.kind === "year" && period.key === year ? "default" : "outline"}
                  nativeButton={false}
                  render={<Link href={`/class/commission?year=${year}` as Route} />}
                >
                  All of {year}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
