import { BanknoteIcon, PercentIcon, TicketIcon, UsersIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import {
  FunnelChart,
  ReferralChart,
  RevenueChart,
  TopClassesChart,
} from "@/components/admin/charts"
import { LinkTabs, linkClass } from "@/components/admin/link-tabs"
import { DashboardSkeleton, StatCard, StatGrid } from "@/components/dashboard/stats"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatDate, formatINR, formatMonthKey } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import { getPlatformAnalytics, type PlatformAnalytics } from "@/server/admin/analytics"
import { requireAdmin } from "@/server/auth/session"
import { ANALYTICS_PERIODS, parsePeriod } from "@/server/class/analytics"

export const metadata: Metadata = { title: "Analytics" }

const percent = (value: number | null) =>
  value === null ? "—" : `${(Math.round(value * 1000) / 10).toLocaleString("en-IN")}%`

function NumbersTable({
  caption,
  head,
  rows,
}: {
  caption: string
  head: string[]
  rows: (string | number)[][]
}) {
  return (
    <details className="text-sm">
      <summary className="w-fit cursor-pointer rounded-sm text-meta font-medium text-brand-ink outline-hidden focus-visible:outline-2 focus-visible:outline-ring">
        Show the numbers
      </summary>
      <div className="mt-3">
        <Table>
          <TableCaption className="sr-only">{caption}</TableCaption>
          <TableHeader>
            <TableRow>
              {head.map((label, index) => (
                <TableHead
                  key={label}
                  scope="col"
                  className={index === 0 ? "pl-0" : "text-right last:pr-0"}
                >
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={String(row[0])}>
                {row.map((cell, index) => (
                  <TableCell
                    key={index}
                    className={index === 0 ? "pl-0" : "text-right tabular-nums last:pr-0"}
                  >
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </details>
  )
}

export default function AdminAnalyticsPage(props: PageProps<"/admin/analytics">) {
  return (
    <Suspense fallback={<DashboardSkeleton label="Loading analytics" />}>
      <Analytics {...props} />
    </Suspense>
  )
}

function funnelSteps(funnel: PlatformAnalytics["funnel"]) {
  return [
    { label: "Coupons issued", value: funnel.issued },
    { label: "Applied at the class", value: funnel.applied },
    { label: "Admitted", value: funnel.admitted },
    { label: "Fee paid", value: funnel.paid },
    { label: "Still open", value: funnel.open, ended: true },
    { label: "Expired unused", value: funnel.expired, ended: true },
    { label: "Declined", value: funnel.rejected, ended: true },
    { label: "Withdrawn or cancelled", value: funnel.cancelled, ended: true },
  ]
}

async function Analytics({ searchParams }: PageProps<"/admin/analytics">) {
  await requireAdmin()
  const period = parsePeriod(firstParam((await searchParams).period))
  const now = new Date()
  const data = await getPlatformAnalytics(period, now)
  const { summary, funnel } = data
  const steps = funnelSteps(funnel)
  const dropOff = (from: number, to: number) => (from > 0 ? 1 - to / from : null)

  return (
    <div className="stack-8">
      <PageHeader
        title="Analytics"
        description={`Every class, from ${formatDate(data.start)} to today. Months are IST calendar months.`}
      />

      <LinkTabs
        label="Period"
        items={ANALYTICS_PERIODS.map((option) => ({
          href: `/admin/analytics?period=${option.id}` as Route,
          label: option.label,
          current: option.id === period,
        }))}
      />

      <StatGrid>
        <StatCard
          emphasis
          icon={BanknoteIcon}
          label="Revenue"
          value={formatINR(summary.revenuePaise)}
          detail={`Commission ${formatINR(summary.grossPaise)}, reversals ${formatINR(summary.reversalsPaise)}`}
        />
        <StatCard
          icon={UsersIcon}
          label="Net after rewards"
          value={formatINR(summary.netPaise)}
          detail={`Referral rewards and tier bonuses cost ${formatINR(summary.rewardCostPaise)}`}
        />
        <StatCard
          icon={PercentIcon}
          label="Referral conversion"
          value={percent(summary.referralConversion)}
          detail={`${summary.referredConverted} of ${summary.referred} referred students paid · all sign-ups ${percent(summary.signupConversion)}`}
        />
        <StatCard
          icon={TicketIcon}
          label="Fee-paid admissions"
          value={summary.feePaid}
          detail={`${summary.coupons} coupons issued`}
        />
      </StatGrid>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Revenue by month</h2>
          </CardTitle>
          <CardDescription>
            Last 12 months. Revenue is commission on fees paid that month, minus commission on
            admissions cancelled that month. Net takes off the referral rewards and tier bonuses
            credited.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <RevenueChart
            data={data.months.map((month) => ({
              label: formatMonthKey(month.month, true),
              revenuePaise: month.revenuePaise,
              rewardCostPaise: month.rewardCostPaise,
              netPaise: month.netPaise,
            }))}
          />
          <NumbersTable
            caption="Revenue, reversals, reward cost and net by month"
            head={["Month", "Revenue", "Reversals", "Reward cost", "Net"]}
            rows={data.months.map((month) => [
              formatMonthKey(month.month),
              formatINR(month.revenuePaise),
              formatINR(month.reversalsPaise),
              formatINR(month.rewardCostPaise),
              formatINR(month.netPaise),
            ])}
          />
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Referral conversion</h2>
            </CardTitle>
            <CardDescription>
              Students who joined with a friend&apos;s code, by the month they joined, and how many
              have paid a fee so far. Recent months can still rise.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <ReferralChart
              data={data.months.map((month) => ({
                label: formatMonthKey(month.month, true),
                referred: month.referred,
                converted: month.referredConverted,
                rate: month.referralConversion,
              }))}
            />
            <NumbersTable
              caption="Referral sign-ups and conversion by month"
              head={["Month", "Joined with a code", "Paid", "Conversion"]}
              rows={data.months.map((month) => [
                formatMonthKey(month.month),
                month.referred,
                month.referredConverted,
                percent(month.referralConversion),
              ])}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Where coupons drop off</h2>
            </CardTitle>
            <CardDescription>
              The {funnel.issued} coupons issued in this period, and how far each got.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {funnel.issued === 0 ? (
              <EmptyState
                size="sm"
                variant="muted"
                illustration="charts"
                title="No coupons in this period"
              />
            ) : (
              <>
                <FunnelChart data={steps} />
                <p className="text-meta leading-snug text-muted-foreground">
                  Lost before applying: {percent(dropOff(funnel.issued, funnel.applied))} · before
                  admission: {percent(dropOff(funnel.applied, funnel.admitted))} · before the fee:{" "}
                  {percent(dropOff(funnel.admitted, funnel.paid))}
                </p>
                <NumbersTable
                  caption="Coupon funnel for the period"
                  head={["Step", "Coupons", "Share of issued"]}
                  rows={steps.map((step) => [
                    step.label,
                    step.value,
                    percent(funnel.issued > 0 ? step.value / funnel.issued : null),
                  ])}
                />
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Top classes</h2>
          </CardTitle>
          <CardDescription>By revenue in this period (up to 10).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {data.topClasses.length === 0 ? (
            <EmptyState
              size="sm"
              variant="muted"
              illustration="charts"
              title="No class activity in this period"
            />
          ) : (
            <>
              <TopClassesChart
                data={data.topClasses.map((row) => ({
                  name: row.name,
                  revenuePaise: row.revenuePaise,
                  feePaid: row.feePaid,
                }))}
              />
              <div>
                <Table>
                  <TableCaption className="sr-only">Top classes by revenue</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col" className="pl-0">
                        Class
                      </TableHead>
                      <TableHead scope="col" className="text-right">
                        Coupons issued
                      </TableHead>
                      <TableHead scope="col" className="text-right">
                        Fee paid
                      </TableHead>
                      <TableHead scope="col" className="pr-0 text-right">
                        Revenue
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.topClasses.map((row) => (
                      <TableRow key={row.partnerId}>
                        <TableCell className="pl-0">
                          <Link
                            href={`/admin/classes/${row.partnerId}` as Route}
                            className={linkClass}
                          >
                            {row.name}
                          </Link>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{row.coupons}</TableCell>
                        <TableCell className="text-right tabular-nums">{row.feePaid}</TableCell>
                        <TableCell className="pr-0 text-right font-medium tabular-nums">
                          {formatINR(row.revenuePaise)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
