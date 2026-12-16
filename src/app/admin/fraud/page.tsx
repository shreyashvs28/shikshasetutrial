import { ArrowRightIcon, ShieldCheckIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Form from "next/form"
import Link from "next/link"
import { Suspense } from "react"

import { AutoSubmitSelect } from "@/components/admin/auto-submit-select"
import { LinkTabs } from "@/components/admin/link-tabs"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Pager, parsePage } from "@/components/ui/pager"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import type { FraudSignal } from "@/generated/prisma/enums"
import { NAV_FORWARD } from "@/components/motion/transitions"
import { formatDateTime, formatINR } from "@/lib/format"
import { FRAUD_SIGNAL_META } from "@/lib/fraud"
import { firstParam } from "@/lib/search-params"
import { requireAdmin } from "@/server/auth/session"
import {
  FRAUD_TABS,
  type FraudFlagRow,
  type FraudTab,
  flaggedClasses,
  listFraudFlags,
  parseFraudTab,
} from "@/server/fraud/queries"

import { ScanButton } from "./_components/scan-button"

export const metadata: Metadata = { title: "Fraud queue" }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SIGNALS = Object.keys(FRAUD_SIGNAL_META) as FraudSignal[]
const DAY_MS = 24 * 60 * 60 * 1000

type Filters = { tab: FraudTab; signal?: FraudSignal; partnerId?: string; page?: number }

function href(filters: Filters): Route {
  const params = new URLSearchParams()
  if (filters.tab !== "open") params.set("status", filters.tab)
  if (filters.signal) params.set("signal", filters.signal)
  if (filters.partnerId) params.set("class", filters.partnerId)
  if (filters.page && filters.page > 1) params.set("page", String(filters.page))
  const query = params.toString()
  return (query ? `/admin/fraud?${query}` : "/admin/fraud") as Route
}

export default function FraudPage(props: PageProps<"/admin/fraud">) {
  return (
    <>
      <PageHeader
        title="Fraud queue"
        description="Warning signs found automatically every day, and flags admins raised. Dismiss what's fine; confirm what isn't and apply the fix."
        actions={<ScanButton />}
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading fraud queue" className="grid gap-4">
            <Skeleton className="h-11 w-96 max-w-full rounded-lg" />
            <Skeleton className="h-96 rounded-xl" />
          </LoadingRegion>
        }
      >
        <FraudQueue {...props} />
      </Suspense>
    </>
  )
}

function subjectLine(flag: FraudFlagRow): string {
  const parts: string[] = []
  if (flag.partner) parts.push(flag.partner.name)
  if (flag.student) parts.push(flag.student.user.name)
  if (flag.enrollment) {
    parts.push(
      `${flag.enrollment.course.title}${flag.enrollment.coupon ? ` (${flag.enrollment.coupon.code})` : ""}`,
    )
  }
  if (flag.referral) parts.push(`referral of ${flag.referral.referee.user.name}`)
  if (flag.payout) parts.push(`payout of ${formatINR(-flag.payout.amountPaise)}`)
  return parts.join(" · ")
}

async function FraudQueue({ searchParams }: PageProps<"/admin/fraud">) {
  await requireAdmin()
  const params = await searchParams
  const tab = parseFraudTab(firstParam(params.status))
  const rawSignal = firstParam(params.signal)
  const signal = SIGNALS.includes(rawSignal as FraudSignal) ? (rawSignal as FraudSignal) : undefined
  const rawClass = firstParam(params.class)
  const partnerId = rawClass && UUID.test(rawClass) ? rawClass : undefined
  const page = parsePage(firstParam(params.page))
  const [{ items, counts, pages }, classes] = await Promise.all([
    listFraudFlags({ tab, signal, partnerId, page }),
    flaggedClasses(),
  ])
  const now = new Date().getTime()

  return (
    <div className="stack-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <LinkTabs
          label="Flag status"
          items={FRAUD_TABS.map((option) => ({
            href: href({ tab: option.id, signal, partnerId }),
            label: option.label,
            count: counts[option.id],
            current: option.id === tab,
          }))}
        />
        <Form action="/admin/fraud" className="grid gap-3 sm:grid-cols-2 lg:w-[30rem]">
          {tab !== "open" ? <input type="hidden" name="status" value={tab} /> : null}
          <div className="grid gap-1.5">
            <Label htmlFor="fraud-signal" className="text-meta text-muted-foreground">
              Signal
            </Label>
            <AutoSubmitSelect id="fraud-signal" name="signal" defaultValue={signal ?? ""}>
              <option value="">Every signal</option>
              {SIGNALS.map((value) => (
                <option key={value} value={value}>
                  {FRAUD_SIGNAL_META[value].label}
                </option>
              ))}
            </AutoSubmitSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fraud-class" className="text-meta text-muted-foreground">
              Class
            </Label>
            <AutoSubmitSelect id="fraud-class" name="class" defaultValue={partnerId ?? ""}>
              <option value="">Every class</option>
              {classes.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </AutoSubmitSelect>
          </div>
          <noscript>
            <button type="submit" className="underline">
              Filter
            </button>
          </noscript>
        </Form>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={ShieldCheckIcon}
          variant="dashed"
          title={tab === "open" ? "Nothing to review" : "No flags here yet"}
          description={
            tab === "open"
              ? "The automatic checks run every day. Use “Check now” to run them at once, or flag an admission, class or payout from its page."
              : "Reviewed flags are kept here with the decision and the note."
          }
        />
      ) : (
        <Card>
          <CardContent>
            <ul className="-mx-2 grid">
              {items.map((flag) => {
                const days = Math.floor((now - flag.createdAt.getTime()) / DAY_MS)
                return (
                  <li key={flag.id} className="not-last:border-b not-last:border-border/70">
                    <Link
                      href={`/admin/fraud/${flag.id}` as Route}
                      transitionTypes={NAV_FORWARD}
                      className="flex items-start gap-3 rounded-lg px-2 py-3.5 outline-hidden transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span className="grid min-w-0 flex-1 gap-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">
                            {FRAUD_SIGNAL_META[flag.signal].label}
                          </span>
                          {flag.signal === "MANUAL" ? (
                            <Badge size="sm" variant="info">
                              Manual
                            </Badge>
                          ) : (
                            <Badge size="sm" variant="neutral">
                              Automatic
                            </Badge>
                          )}
                        </span>
                        <span className="text-meta text-muted-foreground">{subjectLine(flag)}</span>
                        <span className="line-clamp-2 text-meta leading-snug text-foreground/80">
                          {flag.summary}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          Raised {formatDateTime(flag.createdAt)}
                          {flag.status === "OPEN"
                            ? days >= 1
                              ? ` · waiting ${days} day${days === 1 ? "" : "s"}`
                              : " · today"
                            : flag.reviewedAt
                              ? ` · reviewed ${formatDateTime(flag.reviewedAt)}${flag.reviewedBy ? ` by ${flag.reviewedBy.name}` : ""}`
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
      <Pager
        page={page}
        pages={pages}
        href={(target) => href({ tab, signal, partnerId, page: target })}
        className="mt-2"
      />
    </div>
  )
}
