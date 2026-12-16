import {
  ArrowRightIcon,
  BadgeCheckIcon,
  BanknoteIcon,
  FlagIcon,
  GraduationCapIcon,
  type LucideIcon,
  MailIcon,
  SchoolIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  WalletIcon,
} from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { DashboardSkeleton, StatCard, StatGrid } from "@/components/dashboard/stats"
import { PageHeader } from "@/components/layout/app-shell"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ADMIN_SESSION_MAX_AGE_MS } from "@/lib/auth-routes"
import { formatDateTime, formatINR } from "@/lib/format"
import { requireAdmin } from "@/server/auth/session"
import { getAdminOverview } from "@/server/queries/admin-overview"

export const metadata: Metadata = { title: "Admin" }

export default function AdminHomePage() {
  return (
    <Suspense fallback={<DashboardSkeleton label="Loading admin overview" />}>
      <AdminOverview />
    </Suspense>
  )
}

function AttentionRow({
  icon: Icon,
  title,
  detail,
  href,
}: {
  icon: LucideIcon
  title: string
  detail: string
  href?: Route
}) {
  const body = (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="text-meta text-muted-foreground">{detail}</span>
      </span>
      {href ? <ArrowRightIcon className="size-4 text-muted-foreground" aria-hidden /> : null}
    </>
  )
  return (
    <li>
      {href ? (
        <Link
          href={href}
          className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 outline-hidden transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        >
          {body}
        </Link>
      ) : (
        <div className="-mx-2 flex items-center gap-3 px-2 py-2.5">{body}</div>
      )}
    </li>
  )
}

async function AdminOverview() {
  const { user, session } = await requireAdmin()
  const overview = await getAdminOverview()
  const sessionEndsAt = new Date(new Date(session.createdAt).getTime() + ADMIN_SESSION_MAX_AGE_MS)

  return (
    <div className="stack-8">
      <PageHeader title="Overview" description="Platform activity across every partner class." />

      <StatGrid>
        <StatCard
          emphasis
          icon={BanknoteIcon}
          label="Commission earned"
          value={formatINR(overview.commissionPaise)}
          detail={`From ${overview.feePaid} fee-paid admission${overview.feePaid === 1 ? "" : "s"}`}
        />
        <StatCard
          icon={GraduationCapIcon}
          label="Students"
          value={overview.students.toLocaleString("en-IN")}
          detail={`${overview.couponsIssued} coupon${overview.couponsIssued === 1 ? "" : "s"} issued`}
        />
        <StatCard
          icon={SchoolIcon}
          label="Active classes"
          value={overview.activeClasses}
          detail={
            overview.pendingClasses > 0
              ? `${overview.pendingClasses} awaiting review`
              : "None awaiting review"
          }
        />
        <StatCard
          icon={BadgeCheckIcon}
          label="Fee-paid admissions"
          value={overview.feePaid}
          detail="Completed through ClassRefer"
        />
      </StatGrid>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Needs attention</h2>
            </CardTitle>
            <CardDescription>Work waiting on the ClassRefer team.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid">
              <AttentionRow
                icon={FlagIcon}
                title={`${overview.openDisputes} open dispute${overview.openDisputes === 1 ? "" : "s"}`}
                detail={
                  overview.openDisputes > 0
                    ? "Problems students reported, waiting for a reply"
                    : "No problems waiting for a reply"
                }
                href="/admin/disputes"
              />
              <AttentionRow
                icon={ShieldAlertIcon}
                title={`${overview.openFlags} open fraud flag${overview.openFlags === 1 ? "" : "s"}`}
                detail={
                  overview.openFlags > 0
                    ? "Warning signs and admin flags waiting for a decision"
                    : "Nothing in the fraud queue"
                }
                href="/admin/fraud"
              />
              <AttentionRow
                icon={WalletIcon}
                title={`${overview.payoutRequests} payout request${overview.payoutRequests === 1 ? "" : "s"}`}
                detail={
                  overview.payoutRequests > 0
                    ? `${formatINR(overview.payoutRequestedPaise)} to send by UPI`
                    : "No UPI payouts waiting"
                }
                href="/admin/payouts"
              />
              <AttentionRow
                icon={SchoolIcon}
                title={`${overview.pendingClasses} class${overview.pendingClasses === 1 ? "" : "es"} pending review`}
                detail={
                  overview.pendingClasses > 0
                    ? "Not visible to students yet"
                    : "Every class has been reviewed"
                }
                href={"/admin/classes?status=pending" as Route}
              />
              <AttentionRow
                icon={MailIcon}
                title={`${overview.pendingInvites} unaccepted class invite${overview.pendingInvites === 1 ? "" : "s"}`}
                detail="Class members who haven't set a password yet"
                href="/admin/class-accounts"
              />
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Your session</h2>
            </CardTitle>
            <CardDescription>
              Admin sessions last 8 hours, then you sign in again with a fresh code.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p className="flex items-center gap-2 font-medium text-success">
              <ShieldCheckIcon className="size-4" aria-hidden />
              Two-step verification is on
            </p>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-meta">
              <dt className="text-muted-foreground">Signed in as</dt>
              <dd className="truncate">{user.email}</dd>
              <dt className="text-muted-foreground">Session ends</dt>
              <dd>{formatDateTime(sessionEndsAt)}</dd>
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
