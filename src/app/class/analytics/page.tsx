import { BadgeCheckIcon, BanknoteIcon, PercentIcon, TicketIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { OwnersOnly } from "@/components/class/owners-only"
import { TrendChart } from "@/components/class/trend-chart"
import { DashboardSkeleton, StatCard, StatGrid } from "@/components/dashboard/stats"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatDate, formatINR, formatMonthKey } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import { cn } from "@/lib/utils"
import {
  ANALYTICS_PERIODS,
  type ClassAnalytics,
  getClassAnalytics,
  parsePeriod,
} from "@/server/class/analytics"
import { getClassScope } from "@/server/class/scope"

export const metadata: Metadata = { title: "Analytics" }

const percent = (value: number | null) =>
  value === null ? "—" : `${(Math.round(value * 1000) / 10).toLocaleString("en-IN")}%`

export default function AnalyticsPage(props: PageProps<"/class/analytics">) {
  return (
    <Suspense fallback={<DashboardSkeleton label="Loading analytics" />}>
      <Analytics {...props} />
    </Suspense>
  )
}

async function Analytics({ searchParams }: PageProps<"/class/analytics">) {
  const scope = await getClassScope()
  if (!scope.isOwner) return <OwnersOnly what="analytics" />
  const period = parsePeriod(firstParam((await searchParams).period))
  const now = new Date()
  const data = await getClassAnalytics(scope, period, now)
  const { summary } = data

  return (
    <div className="stack-8">
      <PageHeader
        title="Analytics"
        description={`${scope.partnerName} · ClassRefer coupons from ${formatDate(data.start)} to today`}
      />

      <nav aria-label="Period" className="-mx-1 [scrollbar-width:none] overflow-x-auto">
        <ul className="flex w-max gap-1 rounded-lg bg-muted p-1">
          {ANALYTICS_PERIODS.map((option) => (
            <li key={option.id}>
              <Link
                href={`/class/analytics?period=${option.id}` as Route}
                aria-current={option.id === period ? "page" : undefined}
                className={cn(
                  "inline-flex h-9 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap outline-hidden transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                  option.id === period
                    ? "bg-card text-foreground shadow-xs ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <StatGrid>
        <StatCard
          emphasis
          icon={TicketIcon}
          label="Leads"
          value={summary.leads}
          detail="Coupons issued for your courses"
        />
        <StatCard
          icon={BadgeCheckIcon}
          label="Admissions"
          value={summary.admissions}
          detail={`${summary.fee_paid} fee paid in this period`}
        />
        <StatCard
          icon={PercentIcon}
          label="Conversion"
          value={percent(summary.conversion)}
          detail={`${summary.admitted} of ${summary.leads} coupons reached admitted`}
        />
        <StatCard
          icon={BanknoteIcon}
          label="Fee collected"
          value={formatINR(summary.collected)}
          detail={`Commission ${formatINR(summary.commission)}`}
        />
      </StatGrid>

      {summary.leads === 0 && data.trend.every((month) => month.leads === 0) ? (
        <EmptyState
          icon={TicketIcon}
          variant="dashed"
          title="No coupons yet"
          description="Numbers appear here once students start getting coupons for your courses."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Monthly trend</h2>
                </CardTitle>
                <CardDescription>
                  Last 12 months. Conversion is the share of each month’s coupons that reached
                  admitted so far.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                <TrendChart
                  data={data.trend.map((month) => ({
                    label: formatMonthKey(month.month, true),
                    leads: month.leads,
                    admissions: month.admissions,
                    conversion: month.conversion,
                  }))}
                />
                <TrendTable trend={data.trend} />
              </CardContent>
            </Card>
            <Funnel summary={summary} />
          </div>
          <CourseTable courses={data.courses} />
        </>
      )}
    </div>
  )
}

function TrendTable({ trend }: { trend: ClassAnalytics["trend"] }) {
  return (
    <details className="group text-sm">
      <summary className="w-fit cursor-pointer rounded-sm text-meta font-medium text-brand-ink outline-hidden focus-visible:outline-2 focus-visible:outline-ring">
        Show the numbers
      </summary>
      <Table className="mt-3" mobile="stack">
        <caption className="sr-only">Leads, admissions, fee paid and conversion by month</caption>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-0">Month</TableHead>
            <TableHead className="text-right">Leads</TableHead>
            <TableHead className="text-right">Admissions</TableHead>
            <TableHead className="text-right">Fee paid</TableHead>
            <TableHead className="pr-0 text-right">Conversion</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {[...trend].reverse().map((month) => (
            <TableRow key={month.month}>
              <TableCell primary className="pl-0 font-medium sm:font-normal">
                {formatMonthKey(month.month)}
              </TableCell>
              <TableCell label="Leads" className="text-right tabular-nums">
                {month.leads}
              </TableCell>
              <TableCell label="Admissions" className="text-right tabular-nums">
                {month.admissions}
              </TableCell>
              <TableCell label="Fee paid" className="text-right tabular-nums">
                {month.feePaid}
              </TableCell>
              <TableCell label="Conversion" className="pr-0 text-right tabular-nums">
                {percent(month.conversion)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </details>
  )
}

function Funnel({ summary }: { summary: ClassAnalytics["summary"] }) {
  const steps = [
    { label: "Coupons issued", value: summary.leads },
    { label: "Applied at the class", value: summary.applied },
    { label: "Admitted", value: summary.admitted },
    { label: "Fee paid", value: summary.paid },
  ]
  const ended = [
    { label: "Still open", value: summary.open },
    { label: "Expired unused", value: summary.expired },
    { label: "Declined", value: summary.rejected },
    { label: "Withdrawn or cancelled", value: summary.cancelled },
  ]
  return (
    <Card className="lg:self-start">
      <CardHeader>
        <CardTitle>
          <h2>Where this period’s coupons are</h2>
        </CardTitle>
        <CardDescription>Every coupon issued in the period, followed to today.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <ol className="grid gap-3">
          {steps.map((step) => {
            const share = summary.leads > 0 ? step.value / summary.leads : 0
            return (
              <li key={step.label} className="grid gap-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span>{step.label}</span>
                  <span className="tabular-nums">
                    <span className="font-semibold">{step.value}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {percent(summary.leads ? share : null)}
                    </span>
                  </span>
                </div>
                <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full animate-fill-x rounded-full bg-brand"
                    style={{ width: `${share * 100}%` }}
                  />
                </div>
              </li>
            )
          })}
        </ol>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          {ended.map((item) => (
            <div key={item.label} className="rounded-lg bg-muted/60 p-3">
              <dt className="text-meta text-muted-foreground">{item.label}</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{item.value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}

function CourseTable({ courses }: { courses: ClassAnalytics["courses"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>By course</h2>
        </CardTitle>
        <CardDescription>
          Coupons issued in the period and how many reached admitted.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table mobile="stack">
          <caption className="sr-only">Leads, admissions and fees by course</caption>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-0">Course</TableHead>
              <TableHead className="text-right">Leads</TableHead>
              <TableHead className="text-right">Admitted</TableHead>
              <TableHead className="text-right">Conversion</TableHead>
              <TableHead className="pr-0 text-right">Fee collected</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {courses.map((course) => (
              <TableRow key={course.courseId}>
                <TableCell primary className="max-w-72 truncate pl-0 max-sm:font-medium">
                  {course.title}
                </TableCell>
                <TableCell label="Leads" className="text-right tabular-nums">
                  {course.leads}
                </TableCell>
                <TableCell label="Admitted" className="text-right tabular-nums">
                  {course.admitted}
                </TableCell>
                <TableCell label="Conversion" className="text-right tabular-nums">
                  {percent(course.conversion)}
                </TableCell>
                <TableCell label="Fee collected" className="pr-0 text-right tabular-nums">
                  {formatINR(course.collectedPaise)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
