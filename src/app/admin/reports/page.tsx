import { BanknoteIcon, DownloadIcon, HourglassIcon, WalletIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Form from "next/form"
import Link from "next/link"
import { Suspense } from "react"

import { AutoSubmitSelect } from "@/components/admin/auto-submit-select"
import { linkClass } from "@/components/admin/link-tabs"
import { DashboardSkeleton, StatCard, StatGrid } from "@/components/dashboard/stats"
import { PageHeader, SectionTitle } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatINR, formatMonthKey, istMonthOf } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import {
  commissionByClass,
  commissionMonths,
  payoutMonths,
  walletLiability,
} from "@/server/admin/reports"
import { requireAdmin } from "@/server/auth/session"
import { parseStatementPeriod, type StatementPeriod } from "@/server/class/commission"

export const metadata: Metadata = { title: "Reports" }

function periodQuery(period: StatementPeriod) {
  return period.kind === "month" ? `month=${period.key}` : `year=${period.key}`
}

function periodLabel(period: StatementPeriod) {
  return period.kind === "month" ? formatMonthKey(period.key) : `the year ${period.key}`
}

export default function ReportsPage(props: PageProps<"/admin/reports">) {
  return (
    <Suspense fallback={<DashboardSkeleton label="Loading reports" />}>
      <Reports {...props} />
    </Suspense>
  )
}

async function Reports({ searchParams }: PageProps<"/admin/reports">) {
  await requireAdmin()
  const params = await searchParams
  const now = new Date()
  const period = parseStatementPeriod(
    { month: firstParam(params.month), year: firstParam(params.year) },
    now,
  )
  const [commission, months, payouts, liability] = await Promise.all([
    commissionByClass(period),
    commissionMonths(now),
    payoutMonths(now),
    walletLiability(now),
  ])
  const current = istMonthOf(now)
  const years = Array.from({ length: 3 }, (_, index) => current.year - index)

  return (
    <div className="stack-8">
      <PageHeader
        title="Reports"
        description="Commission the classes owe, and the referral money ClassRefer owes students. Months are IST calendar months."
      />

      <section aria-labelledby="commission-title" className="grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <SectionTitle id="commission-title">
              Commission by class, {periodLabel(period)}
            </SectionTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              By the month the fee was paid. A statement, not an invoice: payments from classes
              aren&apos;t tracked in the app.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Form action="/admin/reports" className="grid gap-1.5">
              <Label htmlFor="report-period" className="text-meta text-muted-foreground">
                Period
              </Label>
              <AutoSubmitSelect
                id="report-period"
                name="month"
                defaultValue={period.kind === "month" ? period.key : ""}
                className="w-52"
              >
                {period.kind === "year" ? (
                  <option value="" disabled>
                    Pick a month
                  </option>
                ) : null}
                {months.map((month) => (
                  <option key={month.key} value={month.key}>
                    {formatMonthKey(month.key)}
                  </option>
                ))}
              </AutoSubmitSelect>
              <noscript>
                <button type="submit" className="underline">
                  Show
                </button>
              </noscript>
            </Form>
            <div className="flex gap-1 pb-0.5">
              {years.map((year) => (
                <Button
                  key={year}
                  size="sm"
                  variant={period.kind === "year" && period.year === year ? "secondary" : "ghost"}
                  nativeButton={false}
                  render={<Link href={`/admin/reports?year=${year}` as Route} />}
                >
                  {year}
                </Button>
              ))}
            </div>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={
                <a href={`/admin/reports/commission/export?${periodQuery(period)}`} download />
              }
            >
              <DownloadIcon aria-hidden />
              Export CSV
            </Button>
          </div>
        </div>

        <StatGrid className="lg:grid-cols-3">
          <StatCard
            emphasis
            icon={BanknoteIcon}
            label="Commission owed"
            value={formatINR(commission.totals.commissionPaise)}
            detail={`${commission.totals.admissions} fee-paid admission${commission.totals.admissions === 1 ? "" : "s"}`}
          />
          <StatCard
            label="Fees collected by classes"
            value={formatINR(commission.totals.collectedPaise)}
          />
          <StatCard
            label="Reversed"
            value={commission.totals.reversed}
            detail="Cancelled after payment, owe nothing"
          />
        </StatGrid>

        {commission.classes.length === 0 ? (
          <EmptyState
            variant="dashed"
            illustration="charts"
            title={`No fee-paid admissions in ${periodLabel(period)}`}
            description="Pick another month or year."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            <Table>
              <TableCaption className="sr-only">Commission by class</TableCaption>
              <TableHeader className="bg-muted/35">
                <TableRow>
                  <TableHead scope="col">Class</TableHead>
                  <TableHead scope="col" className="text-right">
                    Admissions
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Reversed
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Fees collected
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Commission
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {commission.classes.map((row) => (
                  <TableRow key={row.partnerId}>
                    <TableCell>
                      <Link href={`/admin/classes/${row.partnerId}` as Route} className={linkClass}>
                        {row.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{row.admissions}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.reversed}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatINR(row.collectedPaise)}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatINR(row.commissionPaise)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="font-medium">Total</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {commission.totals.admissions}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {commission.totals.reversed}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatINR(commission.totals.collectedPaise)}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {formatINR(commission.totals.commissionPaise)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>
              <h3>Last 12 months, all classes</h3>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableCaption className="sr-only">Commission by month</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="pl-0">
                    Month
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Admissions
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Reversed
                  </TableHead>
                  <TableHead scope="col" className="pr-0 text-right">
                    Commission
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {months.map((month) => (
                  <TableRow key={month.key}>
                    <TableCell className="pl-0">
                      <Link
                        href={`/admin/reports?month=${month.key}` as Route}
                        className={linkClass}
                      >
                        {formatMonthKey(month.key)}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{month.admissions}</TableCell>
                    <TableCell className="text-right tabular-nums">{month.reversed}</TableCell>
                    <TableCell className="pr-0 text-right tabular-nums">
                      {formatINR(month.commissionPaise)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="payouts-title" className="grid gap-4">
        <div>
          <SectionTitle id="payouts-title">Referral rewards and payouts</SectionTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            What ClassRefer owes students: their wallet balances plus payouts waiting to be sent.
          </p>
        </div>
        <StatGrid>
          <StatCard
            emphasis
            icon={WalletIcon}
            label="Owed to students"
            value={formatINR(liability.totalPaise)}
            detail={`${liability.studentsWithBalance} student${liability.studentsWithBalance === 1 ? "" : "s"} with a balance`}
          />
          <StatCard label="Available to withdraw" value={formatINR(liability.availablePaise)} />
          <StatCard
            icon={HourglassIcon}
            label="On hold"
            value={formatINR(liability.heldPaise)}
            detail="In their 15-day hold, or held while a flag is reviewed"
          />
          <StatCard
            label="Waiting to be sent"
            value={formatINR(liability.waitingPaise)}
            detail={
              <Link href="/admin/payouts" className={linkClass}>
                {liability.waitingCount} request{liability.waitingCount === 1 ? "" : "s"}
              </Link>
            }
          />
        </StatGrid>
        <Card>
          <CardHeader>
            <CardTitle>
              <h3>By month</h3>
            </CardTitle>
            <CardDescription>
              Rewards and tier bonuses credited and taken back, and payouts by the month they were
              requested, paid or rejected.
            </CardDescription>
            <CardAction>
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<a href="/admin/reports/payouts/export" download />}
              >
                <DownloadIcon aria-hidden />
                Export CSV
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Table>
              <TableCaption className="sr-only">Rewards and payouts by month</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="pl-0">
                    Month
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Rewards and bonuses
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Reversed
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Requested
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Paid
                  </TableHead>
                  <TableHead scope="col" className="pr-0 text-right">
                    Rejected
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payouts.map((month) => (
                  <TableRow key={month.key}>
                    <TableCell className="pl-0">{formatMonthKey(month.key)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatINR(month.rewardsPaise)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatINR(month.rewardReversalsPaise)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatINR(month.requestedPaise)}
                      <span className="text-muted-foreground"> ({month.requestedCount})</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatINR(month.paidPaise)}
                      <span className="text-muted-foreground"> ({month.paidCount})</span>
                    </TableCell>
                    <TableCell className="pr-0 text-right tabular-nums">
                      {formatINR(month.rejectedPaise)}
                      <span className="text-muted-foreground"> ({month.rejectedCount})</span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
