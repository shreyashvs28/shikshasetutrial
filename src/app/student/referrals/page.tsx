import {
  CheckIcon,
  HourglassIcon,
  PiggyBankIcon,
  ShieldCheckIcon,
  TrophyIcon,
  UsersIcon,
} from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { LinkTabs } from "@/components/admin/link-tabs"
import { StatCard, StatGrid } from "@/components/dashboard/stats"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { LeaderboardToggle } from "@/components/student/leaderboard-toggle"
import { getCelebrationMoments } from "@/components/student/celebration-moments"
import { ReferralMilestones } from "@/components/student/referral-milestones"
import { RewardCelebration } from "@/components/student/reward-celebration"
import { ShareReferral } from "@/components/student/share-referral"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Pager, parsePage } from "@/components/ui/pager"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { clientEnv } from "@/env/client"
import { formatDate, formatINR } from "@/lib/format"
import {
  REFERRAL_MAX_EARNINGS_PAISE,
  REFERRAL_REWARD_LIMIT,
  REFERRAL_REWARD_PAISE,
  REFERRAL_TIERS,
  referralLink,
  REWARD_HOLD_DAYS,
} from "@/lib/referrals"
import { firstParam, type SearchParams } from "@/lib/search-params"
import { cn } from "@/lib/utils"
import { requireStudent } from "@/server/auth/session"
import {
  type FriendStage,
  getLeaderboard,
  getReferralOverview,
  type LeaderboardScope,
  listReferredFriends,
  type ReferredFriend,
} from "@/server/referrals/queries"
import { requestTime } from "@/server/queries/student-dashboard"
import { walletHolds } from "@/server/wallet/holds"

export const metadata: Metadata = { title: "Refer friends" }

type Params = { page: number; board: LeaderboardScope }

function parseParams(params: SearchParams): Params {
  return {
    page: parsePage(firstParam(params.page)),
    board: firstParam(params.board) === "all" ? "all" : "month",
  }
}

function href(params: Partial<Params>, hash?: string): Route {
  const query = new URLSearchParams()
  if (params.board === "all") query.set("board", "all")
  if (params.page && params.page > 1) query.set("page", String(params.page))
  const search = query.toString()
  return `/student/referrals${search ? `?${search}` : ""}${hash ? `#${hash}` : ""}` as Route
}

const bonusesTotal = REFERRAL_TIERS.reduce((sum, tier) => sum + tier.bonusPaise, 0)

export default function ReferralsPage({ searchParams }: PageProps<"/student/referrals">) {
  return (
    <div className="stack-8">
      <PageHeader
        title="Refer friends"
        description={`Earn ${formatINR(REFERRAL_REWARD_PAISE)} for each friend who joins with your code and pays their fee at a partner class, for up to ${REFERRAL_REWARD_LIMIT} friends, plus bonuses at 3, 5 and 10. That's up to ${formatINR(REFERRAL_MAX_EARNINGS_PAISE)}.`}
      />

      <Suspense
        fallback={
          <LoadingRegion label="Loading your progress" className="grid gap-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-[7.5rem] rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-64 rounded-xl" />
          </LoadingRegion>
        }
      >
        <Progress />
      </Suspense>

      {/* Two columns on large screens. On phones the columns dissolve (contents) and the
          cards stack by `order`: sharing first, then friends, leaderboard, how it works. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-cols-1 gap-6 max-lg:contents">
          <div className="order-2 min-w-0">
            <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
              <Friends searchParams={searchParams} />
            </Suspense>
          </div>
          <div className="order-4 min-w-0">
            <HowItWorks />
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-6 max-lg:contents">
          <div className="order-1 min-w-0">
            <Suspense fallback={<Skeleton className="h-64 rounded-xl" />}>
              <Share />
            </Suspense>
          </div>
          <div className="order-3 min-w-0">
            <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
              <LeaderboardCard searchParams={searchParams} />
            </Suspense>
          </div>
        </div>
      </div>
    </div>
  )
}

async function Progress() {
  const { user, profile } = await requireStudent()
  const now = requestTime()
  const overviewRead = getReferralOverview(profile.id)
  const [overview, holds, moments] = await Promise.all([
    overviewRead,
    walletHolds(profile.id, now),
    getCelebrationMoments(
      user.id,
      overviewRead.then((value) => value.rewarded),
    ),
  ])
  return (
    <section aria-labelledby="progress-title" className="grid grid-cols-1 gap-4">
      <h2 id="progress-title" className="sr-only">
        Your progress
      </h2>
      <StatGrid>
        <StatCard
          emphasis
          icon={UsersIcon}
          label="Friends who paid"
          value={`${overview.rewarded} of ${REFERRAL_REWARD_LIMIT}`}
          detail={
            overview.paid > overview.rewarded
              ? `${overview.paid - overview.rewarded} more over the reward limit`
              : `${overview.joined} joined with your code`
          }
        />
        <StatCard
          icon={PiggyBankIcon}
          label="Earned"
          value={formatINR(overview.rewardsPaise + overview.bonusesPaise)}
          detail={`${formatINR(overview.bonusesPaise)} of it in bonuses`}
        />
        <StatCard
          icon={HourglassIcon}
          label="Waiting on friends"
          value={overview.pending}
          detail="Joined, haven't paid a fee yet"
        />
        <StatCard
          icon={ShieldCheckIcon}
          label="On hold"
          value={formatINR(holds.heldPaise)}
          detail={
            <Link
              href="/student/wallet"
              className="font-medium text-brand-ink underline-offset-4 hover:underline"
            >
              See your wallet
            </Link>
          }
        />
      </StatGrid>
      <RewardCelebration moments={moments}>
        <Card>
          <CardContent>
            <ReferralMilestones rewarded={overview.rewarded} badges={overview.badges} />
          </CardContent>
        </Card>
      </RewardCelebration>
    </section>
  )
}

async function Share() {
  const { profile } = await requireStudent()
  const link = referralLink(clientEnv.NEXT_PUBLIC_APP_URL, profile.referralCode)
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Share your link</h2>
        </CardTitle>
        <CardDescription>
          Friends who open it have 30 days to sign up, and the code is filled in for them.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ShareReferral code={profile.referralCode} link={link} />
      </CardContent>
    </Card>
  )
}

const STAGES: { id: Exclude<FriendStage, "NOT_COUNTED">; label: string }[] = [
  { id: "JOINED", label: "Joined" },
  { id: "COUPON", label: "Got a coupon" },
  { id: "PAID", label: "Paid" },
]

function StageTrack({ stage }: { stage: FriendStage }) {
  if (stage === "NOT_COUNTED") {
    return <span className="text-meta text-muted-foreground">Not counted</span>
  }
  const reached = STAGES.findIndex((item) => item.id === stage)
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      {STAGES.map((item, index) => (
        <li
          key={item.id}
          className={cn(
            "inline-flex items-center gap-1",
            index <= reached ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "grid size-4 place-items-center rounded-full",
              index <= reached ? "bg-brand text-brand-foreground" : "ring-1 ring-border",
            )}
          >
            {index <= reached ? <CheckIcon className="size-3" /> : null}
          </span>
          {item.label}
          <span className="sr-only">{index <= reached ? " (done)" : " (not yet)"}</span>
        </li>
      ))}
    </ol>
  )
}

function rewardLine(friend: ReferredFriend, now: number): { text: string; tone?: string } {
  if (friend.status === "VOID") return { text: "This referral doesn't count" }
  if (friend.status === "CAP_REACHED") {
    return { text: `Paid · over the ${REFERRAL_REWARD_LIMIT}-reward limit` }
  }
  if (friend.status === "PENDING") return { text: "No reward until they pay their fee" }
  if (friend.underReview) {
    return {
      text: `${formatINR(friend.rewardPaise)} · on hold while we check this referral`,
      tone: "text-warning",
    }
  }
  if (friend.rewardAvailableAt && friend.rewardAvailableAt.getTime() > now) {
    return {
      text: `${formatINR(friend.rewardPaise)} · available from ${formatDate(friend.rewardAvailableAt)}`,
      tone: "text-success",
    }
  }
  return { text: `${formatINR(friend.rewardPaise)} earned`, tone: "text-success" }
}

async function Friends({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { profile } = await requireStudent()
  const params = parseParams(await searchParams)
  const { friends, total, pages } = await listReferredFriends(profile.id, params.page)
  const now = requestTime().getTime()
  return (
    <Card id="friends">
      <CardHeader>
        <CardTitle>
          <h2>Your friends</h2>
        </CardTitle>
        <CardDescription>
          {total === 0
            ? "Nobody has joined with your code yet."
            : `${total} friend${total === 1 ? "" : "s"} joined with your code. You earn when they pay their fee at the class.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {friends.length === 0 ? (
          <EmptyState
            size="sm"
            variant="muted"
            icon={UsersIcon}
            title="Share your link to get started"
            description="Friends who sign up with your code show up here, with how far they've got."
          />
        ) : (
          <ul className="-mx-2 grid">
            {friends.map((friend) => {
              const reward = rewardLine(friend, now)
              return (
                <li
                  key={friend.id}
                  className="grid gap-2 px-2 py-3 not-last:border-b not-last:border-border/70 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4"
                >
                  <div className="grid min-w-0 gap-1.5">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium">{friend.name}</span>
                      <span className="text-xs text-muted-foreground">
                        joined {formatDate(friend.joinedAt)}
                      </span>
                    </p>
                    <StageTrack stage={friend.stage} />
                  </div>
                  <p
                    className={cn(
                      "text-meta sm:text-right",
                      reward.tone ?? "text-muted-foreground",
                    )}
                  >
                    {reward.text}
                  </p>
                </li>
              )
            })}
          </ul>
        )}
        <Pager
          page={params.page}
          pages={pages}
          href={(page) => href({ ...params, page }, "friends")}
        />
      </CardContent>
    </Card>
  )
}

function HowItWorks() {
  return (
    <Card variant="muted">
      <CardHeader>
        <CardTitle>
          <h2>How it works</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <ol className="grid gap-3">
          {[
            "Share your link or code with a friend who's looking for coaching.",
            "They sign up with it and get a discount coupon for a partner class.",
            `When the class records their fee, you earn ${formatINR(REFERRAL_REWARD_PAISE)}. You can withdraw it ${REWARD_HOLD_DAYS} days later, to UPI.`,
            `At 3, 5 and 10 friends you also earn a badge and a bonus (${REFERRAL_TIERS.map((tier) => formatINR(tier.bonusPaise)).join(", ")}: ${formatINR(bonusesTotal)} in all).`,
          ].map((step, index) => (
            <li key={step} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-2">
              <span className="grid size-6 place-items-center rounded-full bg-card text-xs font-semibold ring-1 ring-border">
                {index + 1}
              </span>
              <span className="leading-relaxed">{step}</span>
            </li>
          ))}
        </ol>
        <div className="grid gap-1.5 border-t border-border/70 pt-4 text-meta leading-relaxed text-muted-foreground">
          <p>
            Rewards count for up to {REFERRAL_REWARD_LIMIT} friends, and only for a friend&apos;s
            first fee. If an admission is refunded or cancelled, its reward (and any bonus you no
            longer reach) is taken back.
          </p>
          <p>
            You can&apos;t refer yourself, including with another email address or account. We check
            for referrals from the same device, email or phone number; a reward stays on hold while
            the ClassRefer team checks one.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}

async function LeaderboardCard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { profile } = await requireStudent()
  const params = parseParams(await searchParams)
  const board = await getLeaderboard(profile.id, params.board, requestTime())
  const { viewer } = board
  return (
    <Card id="leaderboard">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TrophyIcon className="size-4 text-brand-ink" aria-hidden />
          <h2>Leaderboard</h2>
        </CardTitle>
        <CardDescription>
          Friends who paid their fee. Only students who turn it on appear, as first name, last
          initial and area.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <LinkTabs
          label="Leaderboard period"
          items={[
            {
              href: href({ ...params, board: "month", page: 1 }, "leaderboard"),
              label: "This month",
              current: params.board === "month",
            },
            {
              href: href({ ...params, board: "all", page: 1 }, "leaderboard"),
              label: "All time",
              current: params.board === "all",
            },
          ]}
        />
        {board.entries.length === 0 ? (
          <p className="rounded-lg bg-muted/60 px-3 py-2.5 text-meta leading-snug text-muted-foreground">
            {params.board === "month"
              ? "Nobody on the board has had a friend pay this month yet."
              : "Nobody is on the board yet."}
          </p>
        ) : (
          <ol className="grid gap-1" aria-label="Top referrers">
            {board.entries.map((entry) => (
              <li
                key={`${entry.rank}-${entry.name}`}
                aria-current={entry.isViewer ? "true" : undefined}
                className={cn(
                  "grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-2 text-sm",
                  entry.isViewer && "bg-brand/8 ring-1 ring-brand/30",
                )}
              >
                <span
                  className={cn(
                    "grid size-7 place-items-center rounded-full text-xs font-semibold tabular-nums",
                    entry.rank <= 3
                      ? "bg-brand/15 text-brand-ink"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {entry.rank}
                </span>
                <span className="min-w-0 truncate">
                  <span className="font-medium">{entry.name}</span>
                  {entry.isViewer ? <span className="text-muted-foreground"> (you)</span> : null}
                  {entry.area ? (
                    <span className="text-meta text-muted-foreground"> · {entry.area}</span>
                  ) : null}
                </span>
                <span className="tabular-nums">
                  {entry.paid}
                  <span className="sr-only"> friends paid</span>
                </span>
              </li>
            ))}
          </ol>
        )}
        <div className="grid gap-3 border-t border-border/70 pt-4">
          <p className="text-meta leading-snug">
            {viewer.rank === null
              ? params.board === "month"
                ? "You'll have a place this month once a friend you referred pays their fee."
                : "You'll have a place once a friend you referred pays their fee."
              : viewer.optIn
                ? `You're #${viewer.rank} of ${board.onBoard} with ${viewer.paid} friend${viewer.paid === 1 ? "" : "s"} who paid.`
                : `You'd be #${viewer.rank}. Only you can see this until you turn the leaderboard on.`}
          </p>
          <LeaderboardToggle optIn={viewer.optIn} />
        </div>
      </CardContent>
    </Card>
  )
}
