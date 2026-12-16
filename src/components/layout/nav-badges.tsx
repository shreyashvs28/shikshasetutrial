import { countFailedDeliveries } from "@/server/admin/emails"
import { currentViewer } from "@/server/auth/session"
import { db } from "@/server/db"
import { countOpenDisputes } from "@/server/queries/admin-disputes"

/**
 * Counts shown on role-area nav tabs. Each streams in on its own (wrap in Suspense with
 * a null fallback) and only displays; the pages behind the tabs do the access checks.
 */

function CountBadge({ count, label }: { count: number; label: string }) {
  if (count <= 0) return null
  return (
    <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-xs leading-none font-semibold text-brand-foreground tabular-nums">
      {count > 99 ? "99+" : count}
      <span className="sr-only"> {label}</span>
    </span>
  )
}

/**
 * The badges sit in the layout, which streams alongside the page and its guard, so they
 * check for themselves: an allowlisted admin with an authenticator app, nobody else.
 */
async function isAdmin() {
  return (await currentViewer())?.role === "ADMIN"
}

export async function OpenDisputesBadge() {
  if (!(await isAdmin())) return null
  return <CountBadge count={await countOpenDisputes()} label="open" />
}

export async function OpenFraudFlagsBadge() {
  if (!(await isAdmin())) return null
  return <CountBadge count={await db.fraudFlag.count({ where: { status: "OPEN" } })} label="open" />
}

export async function PayoutRequestsBadge() {
  if (!(await isAdmin())) return null
  return (
    <CountBadge
      count={await db.walletTransaction.count({
        where: { type: "PAYOUT", payoutStatus: "REQUESTED" },
      })}
      label="waiting"
    />
  )
}

export async function FailedEmailsBadge() {
  if (!(await isAdmin())) return null
  return <CountBadge count={await countFailedDeliveries()} label="failed" />
}

export async function PendingClassesBadge() {
  if (!(await isAdmin())) return null
  return (
    <CountBadge
      count={await db.classPartner.count({ where: { status: "PENDING" } })}
      label="pending review"
    />
  )
}
