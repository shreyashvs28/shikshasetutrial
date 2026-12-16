import { FlagIcon, WalletIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { LinkTabs, linkClass } from "@/components/admin/link-tabs"
import { RaiseFlagForm } from "@/components/admin/raise-flag-form"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Pager, parsePage } from "@/components/ui/pager"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { formatDateTime, formatINR } from "@/lib/format"
import { FRAUD_SIGNAL_META } from "@/lib/fraud"
import { formatIndianMobile } from "@/lib/phone"
import { PAYOUT_TABS, type PayoutTab, parsePayoutTab } from "@/lib/payouts"
import { firstParam } from "@/lib/search-params"
import { requireAdmin } from "@/server/auth/session"
import { listPayouts, type PayoutRow } from "@/server/wallet/payouts"

import { PayoutReview } from "./_components/payout-review"

export const metadata: Metadata = { title: "Payouts" }

const DAY_MS = 24 * 60 * 60 * 1000

function href(tab: PayoutTab, page = 1): Route {
  const params = new URLSearchParams()
  if (tab !== "requested") params.set("status", tab)
  if (page > 1) params.set("page", String(page))
  const query = params.toString()
  return (query ? `/admin/payouts?${query}` : "/admin/payouts") as Route
}

export default function PayoutsPage(props: PageProps<"/admin/payouts">) {
  return (
    <>
      <PageHeader
        title="Payouts"
        description="Students' UPI withdrawals of referral rewards. Send the money from the ClassRefer bank account, then record the bank reference here. Oldest requests first."
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading payouts" className="grid gap-4">
            <Skeleton className="h-11 w-80 max-w-full rounded-lg" />
            <Skeleton className="h-96 rounded-xl" />
          </LoadingRegion>
        }
      >
        <PayoutQueue {...props} />
      </Suspense>
    </>
  )
}

function StudentLine({ payout }: { payout: PayoutRow }) {
  const { student } = payout
  return (
    <span className="text-meta text-muted-foreground">
      {student.user.email}
      {student.user.emailVerified ? "" : " (email not confirmed)"}
      {student.phone ? ` · ${formatIndianMobile(student.phone)}` : ""} · wallet{" "}
      {formatINR(student.walletBalancePaise)} · {student._count.referralsMade} rewarded referral
      {student._count.referralsMade === 1 ? "" : "s"}
    </span>
  )
}

async function PayoutQueue({ searchParams }: PageProps<"/admin/payouts">) {
  await requireAdmin()
  const params = await searchParams
  const tab = parsePayoutTab(firstParam(params.status))
  const page = parsePage(firstParam(params.page))
  const { items, counts, pages } = await listPayouts(tab, page)
  const now = new Date().getTime()

  return (
    <div className="stack-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <LinkTabs
          label="Payout status"
          items={PAYOUT_TABS.map((option) => ({
            href: href(option.id),
            label: option.label,
            count: counts[option.id].count,
            current: option.id === tab,
          }))}
        />
        <p className="text-sm text-muted-foreground tabular-nums">
          {tab === "requested"
            ? `${formatINR(counts.requested.paise)} waiting to be sent`
            : tab === "paid"
              ? `${formatINR(counts.paid.paise)} paid in total`
              : `${formatINR(counts.rejected.paise)} rejected and returned`}
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={WalletIcon}
          variant="dashed"
          title={tab === "requested" ? "No payouts waiting" : "Nothing here yet"}
          description={
            tab === "requested"
              ? "When a student asks to withdraw their rewards, the request shows up here."
              : "Reviewed payouts are kept here."
          }
        />
      ) : (
        <ul className="grid gap-4">
          {items.map((payout) => {
            const days = Math.floor((now - payout.createdAt.getTime()) / DAY_MS)
            return (
              <li key={payout.id}>
                <Card>
                  <CardContent className="grid gap-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="grid min-w-0 gap-1">
                        <p className="font-medium">{payout.student.user.name}</p>
                        <StudentLine payout={payout} />
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Requested {formatDateTime(payout.createdAt)}
                          {tab === "requested"
                            ? days >= 1
                              ? ` · waiting ${days} day${days === 1 ? "" : "s"}`
                              : " · today"
                            : payout.processedAt
                              ? ` · ${tab === "paid" ? "paid" : "rejected"} ${formatDateTime(payout.processedAt)}${payout.processedBy ? ` by ${payout.processedBy.name}` : ""}`
                              : ""}
                        </p>
                      </div>
                      <div className="grid min-w-0 justify-items-end gap-1 text-right">
                        <p className="font-display text-2xl leading-none font-semibold tabular-nums">
                          {formatINR(payout.amountPaise)}
                        </p>
                        <p className="font-mono text-meta break-all">{payout.payoutUpiId}</p>
                      </div>
                    </div>

                    {payout.flags.length > 0 ? (
                      <ul className="grid gap-1.5 rounded-lg bg-warning/10 px-3 py-2.5">
                        {payout.flags.map((flag) => (
                          <li key={flag.id} className="flex items-start gap-2 text-meta">
                            <FlagIcon
                              className="mt-0.5 size-3.5 shrink-0 text-warning"
                              aria-hidden
                            />
                            <span>
                              <Link href={`/admin/fraud/${flag.id}` as Route} className={linkClass}>
                                {FRAUD_SIGNAL_META[flag.signal].label}
                              </Link>
                              : {flag.summary}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {tab === "requested" ? (
                      <>
                        <PayoutReview
                          payoutId={payout.id}
                          amountPaise={payout.amountPaise}
                          upiId={payout.payoutUpiId ?? ""}
                        />
                        <details className="group">
                          <summary className="w-fit cursor-pointer rounded-sm text-meta font-medium text-brand-ink outline-hidden focus-visible:outline-2 focus-visible:outline-ring">
                            Flag for review
                          </summary>
                          <div className="mt-3 max-w-xl">
                            <RaiseFlagForm subjectType="PAYOUT" subjectId={payout.id} />
                          </div>
                        </details>
                      </>
                    ) : tab === "paid" ? (
                      <p className="text-sm">
                        Bank reference{" "}
                        <span className="font-mono font-medium break-all">
                          {payout.payoutReference}
                        </span>
                      </p>
                    ) : (
                      <p className="text-sm">
                        <Badge size="sm" variant="danger" className="mr-2">
                          Rejected
                        </Badge>
                        “{payout.note}”
                      </p>
                    )}
                  </CardContent>
                </Card>
              </li>
            )
          })}
        </ul>
      )}
      <Pager page={page} pages={pages} href={(target) => href(tab, target)} className="mt-2" />
    </div>
  )
}
