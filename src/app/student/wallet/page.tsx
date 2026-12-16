import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  HourglassIcon,
  ShieldCheckIcon,
  WalletIcon,
} from "lucide-react"
import type { Metadata, Route } from "next"
import { Suspense } from "react"

import { StatCard, StatGrid } from "@/components/dashboard/stats"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { WithdrawForm } from "@/components/student/withdraw-form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Pager, parsePage } from "@/components/ui/pager"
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
import { formatDate, formatDateTime, formatINR } from "@/lib/format"
import { PAYOUT_MIN_PAISE } from "@/lib/payouts"
import { REWARD_HOLD_DAYS } from "@/lib/referrals"
import { firstParam } from "@/lib/search-params"
import { cn } from "@/lib/utils"
import { requireStudent } from "@/server/auth/session"
import { requestTime } from "@/server/queries/student-dashboard"
import { availableFrom, walletHolds } from "@/server/wallet/holds"
import { listLedger } from "@/server/wallet/ledger"
import { recentPayouts } from "@/server/wallet/payouts"

export const metadata: Metadata = { title: "Wallet" }

export default function WalletPage({ searchParams }: PageProps<"/student/wallet">) {
  return (
    <div className="stack-8">
      <PageHeader
        title="Wallet"
        description={`Referral rewards and bonuses, and your withdrawals to UPI. New credits are held for ${REWARD_HOLD_DAYS} days in case an admission is refunded.`}
      />
      <Suspense
        fallback={
          <LoadingRegion
            label="Loading your wallet"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          >
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-[7.5rem] rounded-xl" />
            ))}
          </LoadingRegion>
        }
      >
        <Summary />
      </Suspense>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
          <Ledger searchParams={searchParams} />
        </Suspense>
        <Suspense fallback={<Skeleton className="h-64 rounded-xl" />}>
          <Withdraw />
        </Suspense>
      </div>
    </div>
  )
}

async function Summary() {
  const { profile } = await requireStudent()
  const holds = await walletHolds(profile.id, requestTime())
  return (
    <StatGrid>
      <StatCard
        emphasis
        icon={WalletIcon}
        label="Balance"
        value={formatINR(profile.walletBalancePaise)}
      />
      <StatCard
        label="Available now"
        value={formatINR(availableFrom(profile.walletBalancePaise, holds))}
        detail={`At least ${formatINR(PAYOUT_MIN_PAISE)} to withdraw`}
      />
      <StatCard
        icon={HourglassIcon}
        label="On hold"
        value={formatINR(holds.timeHeldPaise)}
        detail={
          holds.nextRelease
            ? `${formatINR(holds.nextRelease.amountPaise)} frees up on ${formatDate(holds.nextRelease.availableAt)}`
            : "Nothing waiting"
        }
      />
      <StatCard
        icon={ShieldCheckIcon}
        label="Being checked"
        value={formatINR(holds.reviewPaise)}
        detail={
          holds.reviewPaise > 0
            ? "Held while the ClassRefer team checks a referral"
            : "No referral is being checked"
        }
      />
    </StatGrid>
  )
}

async function Ledger({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { profile } = await requireStudent()
  const page = parsePage(firstParam((await searchParams).page))
  const now = requestTime()
  const [{ entries, total, pages }, holds] = await Promise.all([
    listLedger(profile.id, page),
    walletHolds(profile.id, now),
  ])
  return (
    <Card id="ledger">
      <CardHeader>
        <CardTitle>
          <h2>Every credit and debit</h2>
        </CardTitle>
        <CardDescription>
          {total === 0
            ? "Nothing yet."
            : `${total} entr${total === 1 ? "y" : "ies"}, newest first. Entries are never edited: a correction is a new entry.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {entries.length === 0 ? (
          <EmptyState
            size="sm"
            variant="muted"
            icon={WalletIcon}
            title="Your wallet is empty"
            description="Rewards appear here when a friend you referred pays their fee."
          />
        ) : (
          <div className="-mx-2 max-sm:mx-0">
            <Table mobile="stack">
              <TableCaption className="sr-only">Wallet entries, newest first</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="pl-2">
                    What
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Amount
                  </TableHead>
                  <TableHead scope="col" className="pr-2 text-right">
                    Balance
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => {
                  const hold = holds.byTransaction.get(entry.id)
                  const credit = entry.amountPaise > 0
                  return (
                    <TableRow key={entry.id}>
                      <TableCell primary className="py-3 pl-2 whitespace-normal">
                        <span className="flex items-start gap-2">
                          {credit ? (
                            <ArrowDownLeftIcon
                              className="mt-0.5 size-4 shrink-0 text-success"
                              aria-hidden
                            />
                          ) : (
                            <ArrowUpRightIcon
                              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                              aria-hidden
                            />
                          )}
                          <span className="grid min-w-0 gap-0.5">
                            <span
                              className={cn("font-medium", entry.undone && "text-muted-foreground")}
                            >
                              {entry.title}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {formatDateTime(entry.createdAt)}
                              {entry.detail ? ` · ${entry.detail}` : ""}
                            </span>
                            {entry.undone && credit ? (
                              <span className="text-xs text-muted-foreground">
                                Later taken back (see the newer entry)
                              </span>
                            ) : hold?.underReview ? (
                              <span className="text-xs font-medium text-warning">
                                On hold while we check this referral
                              </span>
                            ) : hold?.timeHeld ? (
                              <span className="text-xs text-muted-foreground">
                                Available from {formatDate(hold.availableAt)}
                              </span>
                            ) : null}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell
                        label="Amount"
                        className={cn(
                          "py-3 text-right font-medium tabular-nums",
                          credit ? "text-success" : "text-foreground",
                        )}
                      >
                        {credit ? "+" : "−"}
                        {formatINR(Math.abs(entry.amountPaise))}
                      </TableCell>
                      <TableCell
                        label="Balance after"
                        className="py-3 pr-2 text-right text-muted-foreground tabular-nums"
                      >
                        {formatINR(entry.balanceAfterPaise)}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
        <Pager
          page={page}
          pages={pages}
          href={(target) =>
            (target > 1
              ? `/student/wallet?page=${target}#ledger`
              : "/student/wallet#ledger") as Route
          }
        />
      </CardContent>
    </Card>
  )
}

async function Withdraw() {
  const { user, profile } = await requireStudent()
  const now = requestTime()
  const [holds, payouts] = await Promise.all([
    walletHolds(profile.id, now),
    recentPayouts(profile.id),
  ])
  const available = availableFrom(profile.walletBalancePaise, holds)
  const waiting = payouts.find((payout) => payout.payoutStatus === "REQUESTED")
  return (
    <Card id="withdraw">
      <CardHeader>
        <CardTitle>
          <h2>Withdraw to UPI</h2>
        </CardTitle>
        <CardDescription>
          The ClassRefer team sends it from our bank account, usually within 2 working days.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {waiting ? (
          <p role="status" className="rounded-lg bg-info/10 px-3 py-2.5 text-meta leading-snug">
            Your withdrawal of {formatINR(-waiting.amountPaise)} to {waiting.payoutUpiId} is with
            the ClassRefer team. We&apos;ll tell you when it&apos;s sent.
          </p>
        ) : !user.emailVerified ? (
          <p className="text-meta leading-snug text-muted-foreground">
            Confirm your email address to withdraw. Use the link we emailed you, or ask for a new
            one on your dashboard.
          </p>
        ) : available >= PAYOUT_MIN_PAISE ? (
          <WithdrawForm availablePaise={available} />
        ) : (
          <p className="text-meta leading-snug text-muted-foreground">
            You can withdraw once {formatINR(PAYOUT_MIN_PAISE)} or more is available. You have{" "}
            {formatINR(available)} available now.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
