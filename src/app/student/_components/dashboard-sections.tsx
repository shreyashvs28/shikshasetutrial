import {
  BellIcon,
  HistoryIcon,
  PiggyBankIcon,
  TicketIcon,
  UsersIcon,
  WalletIcon,
} from "lucide-react"
import type { Route } from "next"
import Link from "next/link"

import { VerifyEmailBanner } from "@/components/auth/verify-email-banner"
import { StatCard, StatGrid } from "@/components/dashboard/stats"
import { PageHeader, SectionTitle } from "@/components/layout/app-shell"
import { NotificationList } from "@/components/notifications/notification-list"
import { EmptyState } from "@/components/states/empty-state"
import { EnrollmentCard } from "@/components/student/enrollment-card"
import { getCelebrationMoments } from "@/components/student/celebration-moments"
import { ReferralProgress } from "@/components/student/referral-progress"
import { RewardCelebration } from "@/components/student/reward-celebration"
import { ShareReferral } from "@/components/student/share-referral"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { LoadingRegion, Skeleton, SkeletonText } from "@/components/ui/skeleton"
import { clientEnv } from "@/env/client"
import { formatDate, formatINR } from "@/lib/format"
import { PAYOUT_MIN_PAISE } from "@/lib/payouts"
import {
  nextReferralTier,
  REFERRAL_REWARD_PAISE,
  REFERRAL_TIER_BADGE,
  REFERRAL_TIER_BONUS_PAISE,
  referralLink,
  REWARD_HOLD_DAYS,
} from "@/lib/referrals"
import { requireStudent } from "@/server/auth/session"
import { getLatestNotifications } from "@/server/queries/notifications"
import {
  getActiveEnrollments,
  getRecentPastEnrollments,
  getReferralProgress,
  getStudentSummary,
  requestTime,
} from "@/server/queries/student-dashboard"
import { recentPayouts } from "@/server/wallet/payouts"

/**
 * The student dashboard's sections. Each is an async server component that the page
 * wraps in its own Suspense boundary, so they stream in independently; the matching
 * skeletons below keep the layout steady while they load.
 */

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`

/** The "View all" style link in a panel header. */
const panelLinkClass =
  "rounded-sm text-meta font-medium text-brand-ink underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

export async function Greeting() {
  const { user } = await requireStudent()
  const firstName = user.name.trim().split(/\s+/)[0] ?? user.name
  return (
    <>
      <PageHeader
        title={`Hi, ${firstName}`}
        description="Your coupons, savings, referrals and updates in one place."
        actions={
          <Button variant="brand" nativeButton={false} render={<Link href="/classes" />}>
            <TicketIcon aria-hidden />
            Find classes
          </Button>
        }
      />
      {!user.emailVerified ? <VerifyEmailBanner email={user.email} /> : null}
    </>
  )
}

export function GreetingSkeleton() {
  return (
    <LoadingRegion label="Loading your dashboard" className="mb-2 grid gap-3">
      <Skeleton className="h-9 w-56 max-w-full" />
      <Skeleton className="h-4 w-80 max-w-full" />
    </LoadingRegion>
  )
}

// ---------------------------------------------------------------------------
// Headline numbers
// ---------------------------------------------------------------------------

export async function SummaryStats() {
  const { profile } = await requireStudent()
  const now = requestTime()
  const [summary, referrals] = await Promise.all([
    getStudentSummary(profile.id, now),
    getReferralProgress(profile.id),
  ])

  return (
    <StatGrid>
      <StatCard
        emphasis
        icon={PiggyBankIcon}
        label="Total saved"
        value={formatINR(summary.savedPaise)}
        detail={
          summary.openSavingsPaise > 0
            ? `+${formatINR(summary.openSavingsPaise)} more on your open coupons`
            : summary.paidAdmissions > 0
              ? `On ${plural(summary.paidAdmissions, "fee-paid admission")}`
              : "Counted once you pay the class"
        }
      />
      <StatCard
        icon={WalletIcon}
        label="Wallet balance"
        value={formatINR(profile.walletBalancePaise)}
        detail={
          summary.heldPaise > 0
            ? `${formatINR(summary.heldPaise)} of it on hold`
            : "Referral rewards land here"
        }
      />
      <StatCard
        icon={TicketIcon}
        label="Active coupons"
        value={summary.activeCoupons}
        detail="Issued, applied or admitted"
      />
      <StatCard
        icon={UsersIcon}
        label="Friends rewarded"
        value={`${Math.min(referrals.rewarded, referrals.limit)} / ${referrals.limit}`}
        detail={
          referrals.pending > 0
            ? `${plural(referrals.pending, "friend")} joined, not paid yet`
            : `Earn ${formatINR(REFERRAL_REWARD_PAISE)} per friend`
        }
      />
    </StatGrid>
  )
}

export function SummaryStatsSkeleton() {
  return (
    <LoadingRegion
      label="Loading your numbers"
      className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-[7.5rem] rounded-xl" />
      ))}
    </LoadingRegion>
  )
}

// ---------------------------------------------------------------------------
// Enrollments
// ---------------------------------------------------------------------------

export function SectionHeading({
  id,
  title,
  action,
}: {
  id: string
  title: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <SectionTitle id={id}>{title}</SectionTitle>
      {action}
    </div>
  )
}

export async function ActiveCoupons() {
  const { profile } = await requireStudent()
  const now = requestTime()
  const items = await getActiveEnrollments(profile.id, now)

  if (items.length === 0) {
    return (
      <EmptyState
        icon={TicketIcon}
        variant="dashed"
        size="sm"
        title="No active coupons"
        description="Pick a partner class and get a coupon. It shows up here with its progress, from issued to fee paid."
        action={
          <Button size="sm" variant="brand" nativeButton={false} render={<Link href="/classes" />}>
            Browse classes
          </Button>
        }
      />
    )
  }
  return (
    <div className="grid grid-cols-1 gap-3">
      {items.map((enrollment) => (
        <EnrollmentCard key={enrollment.id} enrollment={enrollment} now={now.getTime()} />
      ))}
    </div>
  )
}

export async function PastEnrollments() {
  const { profile } = await requireStudent()
  const now = requestTime()
  const { items, total } = await getRecentPastEnrollments(profile.id, now)

  if (items.length === 0) {
    return (
      <EmptyState
        icon={HistoryIcon}
        variant="muted"
        size="sm"
        title="Nothing finished yet"
        description="Coupons that end, with the fee paid, expired, declined or cancelled, move here."
      />
    )
  }
  return (
    <div className="grid grid-cols-1 gap-3">
      {items.map((enrollment) => (
        <EnrollmentCard key={enrollment.id} enrollment={enrollment} now={now.getTime()} />
      ))}
      {total > items.length ? (
        <p className="text-sm">
          <Link
            href="/student/coupons"
            className="font-medium text-brand-ink underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            See all {total} finished coupons
          </Link>
        </p>
      ) : null}
    </div>
  )
}

export function EnrollmentListSkeleton({ count = 2, label }: { count?: number; label: string }) {
  return (
    <LoadingRegion label={label} className="grid gap-3">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
          <div className="flex justify-between gap-4">
            <div className="grid flex-1 gap-2">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-5 w-64 max-w-full" />
              <Skeleton className="h-3.5 w-48" />
            </div>
            <Skeleton className="h-5 w-24 rounded-full" />
          </div>
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: 4 }, (_, step) => (
              <div key={step} className="grid gap-2">
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="h-3 w-14" />
              </div>
            ))}
          </div>
          <Skeleton className="h-8 w-full rounded-lg" />
        </div>
      ))}
    </LoadingRegion>
  )
}

// ---------------------------------------------------------------------------
// Side panels
// ---------------------------------------------------------------------------

function PanelSkeleton({ label, lines = 4 }: { label: string; lines?: number }) {
  return (
    <LoadingRegion label={label}>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-3.5 w-48" />
        </CardHeader>
        <CardContent>
          <SkeletonText lines={lines} />
        </CardContent>
      </Card>
    </LoadingRegion>
  )
}

export async function NotificationsPanel() {
  const { user } = await requireStudent()
  const { items, unread } = await getLatestNotifications(user.id)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2">
            Notifications
            {unread > 0 ? (
              <Badge variant="brand" size="sm">
                {unread} unread
              </Badge>
            ) : null}
          </h2>
          {items.length > 0 ? (
            <Link href="/student/notifications" className={panelLinkClass}>
              View all
            </Link>
          ) : null}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <EmptyState
            icon={BellIcon}
            variant="muted"
            size="sm"
            title="No notifications yet"
            description="We’ll let you know here when a class updates your coupon or a friend joins with your code."
          />
        ) : (
          <NotificationList items={items} compact />
        )}
      </CardContent>
    </Card>
  )
}

export function NotificationsPanelSkeleton() {
  return <PanelSkeleton label="Loading notifications" lines={6} />
}

export async function WalletPanel() {
  const { profile } = await requireStudent()
  const now = requestTime()
  const [summary, payouts] = await Promise.all([
    getStudentSummary(profile.id, now),
    recentPayouts(profile.id),
  ])
  const available = Math.max(0, profile.walletBalancePaise - summary.heldPaise)
  const waiting = payouts.find((payout) => payout.payoutStatus === "REQUESTED")

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Wallet</h2>
        </CardTitle>
        <CardDescription>
          Referral rewards are held for {REWARD_HOLD_DAYS} days, in case an admission is refunded.
        </CardDescription>
        <CardAction>
          <Link href="/student/wallet" className={panelLinkClass}>
            Open wallet
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4">
        <p className="font-display text-3xl leading-none font-semibold tracking-tight tabular-nums">
          {formatINR(profile.walletBalancePaise)}
          <span className="sr-only"> balance</span>
        </p>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-lg bg-muted/60 p-3">
            <dt className="text-meta text-muted-foreground">Available now</dt>
            <dd className="mt-1 font-semibold tabular-nums">{formatINR(available)}</dd>
          </div>
          <div className="rounded-lg bg-muted/60 p-3">
            <dt className="text-meta text-muted-foreground">On hold</dt>
            <dd className="mt-1 font-semibold tabular-nums">{formatINR(summary.heldPaise)}</dd>
            {summary.reviewPaise > 0 ? (
              <dd className="mt-0.5 text-xs text-muted-foreground">
                {formatINR(summary.reviewPaise)} while we check a referral
              </dd>
            ) : summary.nextRelease ? (
              <dd className="mt-0.5 text-xs text-muted-foreground">
                {formatINR(summary.nextRelease.amountPaise)} frees up on{" "}
                {formatDate(summary.nextRelease.availableAt)}
              </dd>
            ) : null}
          </div>
        </dl>
        {waiting ? (
          <p role="status" className="rounded-lg bg-info/10 px-3 py-2.5 text-meta leading-snug">
            Your withdrawal of {formatINR(-waiting.amountPaise)} to {waiting.payoutUpiId} is with
            the ClassRefer team. We&apos;ll tell you when it&apos;s sent.
          </p>
        ) : available >= PAYOUT_MIN_PAISE ? (
          <Button
            variant="brand"
            size="sm"
            className="w-fit"
            nativeButton={false}
            render={<Link href={"/student/wallet#withdraw" as Route} />}
          >
            Withdraw to UPI
          </Button>
        ) : (
          <p className="text-meta leading-snug text-muted-foreground">
            You can withdraw to UPI once {formatINR(PAYOUT_MIN_PAISE)} or more is available.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export function WalletPanelSkeleton() {
  return <PanelSkeleton label="Loading your wallet" lines={3} />
}

export async function ReferralsPanel() {
  const { user, profile } = await requireStudent()
  const progressRead = getReferralProgress(profile.id)
  const [referrals, moments] = await Promise.all([
    progressRead,
    getCelebrationMoments(
      user.id,
      progressRead.then((value) => value.rewarded),
    ),
  ])
  const link = referralLink(clientEnv.NEXT_PUBLIC_APP_URL, profile.referralCode)
  const rewarded = Math.min(referrals.rewarded, referrals.limit)
  const nextTier = nextReferralTier(rewarded)

  return (
    <RewardCelebration moments={moments}>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Refer friends</h2>
          </CardTitle>
          <CardDescription>
            Earn {formatINR(REFERRAL_REWARD_PAISE)} when a friend who joined with your code pays
            their fee at a partner class, plus a bonus at 3, 5 and 10 friends.
          </CardDescription>
          <CardAction>
            <Link href="/student/referrals" className={panelLinkClass}>
              Open referrals
            </Link>
          </CardAction>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-5">
          <div className="grid grid-cols-1 gap-3">
            <p className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-display text-2xl font-semibold tabular-nums">
                {rewarded} of {referrals.limit}
                <span className="ml-1.5 font-sans text-sm font-normal text-muted-foreground">
                  friends rewarded
                </span>
              </span>
              {nextTier ? (
                <span className="text-meta text-muted-foreground">
                  {nextTier - rewarded} more for {REFERRAL_TIER_BADGE[nextTier]} (+
                  {formatINR(REFERRAL_TIER_BONUS_PAISE[nextTier])})
                </span>
              ) : (
                <span className="text-meta font-medium text-success">Every tier reached</span>
              )}
            </p>
            <ReferralProgress rewarded={rewarded} limit={referrals.limit} />
            <p className="text-meta leading-snug text-muted-foreground">
              {referrals.joined === 0
                ? "No friends have joined with your code yet."
                : referrals.pending > 0
                  ? `${plural(referrals.joined, "friend")} joined with your code. ${referrals.pending} ${referrals.pending === 1 ? "hasn't" : "haven't"} paid a fee yet.`
                  : `${plural(referrals.joined, "friend")} joined with your code.`}
            </p>
          </div>
          <ShareReferral compact code={profile.referralCode} link={link} />
        </CardContent>
      </Card>
    </RewardCelebration>
  )
}

export function ReferralsPanelSkeleton() {
  return <PanelSkeleton label="Loading your referrals" lines={5} />
}
