import { ShieldAlertIcon, ShieldCheckIcon, ShieldQuestionIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Form from "next/form"
import Link from "next/link"
import { after } from "next/server"
import { Suspense } from "react"

import { AuditChanges } from "@/components/admin/audit-changes"
import { AutoSubmitSelect } from "@/components/admin/auto-submit-select"
import { LinkTabs, linkClass } from "@/components/admin/link-tabs"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Pager, parsePage } from "@/components/ui/pager"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import type { ActivityAction, AdminActionType, AuditActor } from "@/generated/prisma/enums"
import {
  ACTIVITY_ACTION_GROUPS,
  ACTIVITY_ACTION_LABEL,
  ACTIVITY_ACTOR_LABEL,
  ACTIVITY_TARGET_LABEL,
  describeUserAgent,
  detailLabel,
  detailValue,
} from "@/lib/activity-labels"
import { ADMIN_ACTION_LABEL, ADMIN_TARGET_LABEL } from "@/lib/admin-labels"
import { COUPON_STATUS_META } from "@/lib/coupon-status"
import { formatDateTime, formatINR } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import { recordActivity, requestInfo } from "@/server/activity"
import {
  type ActivityRow,
  type AdminActionRow,
  listActivity,
  listAdminActions,
  listStatusChanges,
  verifyAuditChains,
} from "@/server/admin/audit-log"
import { requireAdmin } from "@/server/auth/session"
import { db } from "@/server/db"

export const metadata: Metadata = { title: "Audit log" }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ACTIONS = Object.keys(ADMIN_ACTION_LABEL) as AdminActionType[]
const ACTOR_ROLES = ["STUDENT", "CLASS", "ADMIN", "SYSTEM"] as const satisfies AuditActor[]
const ACTOR_LABEL: Record<AuditActor, string> = {
  STUDENT: "Student",
  CLASS: "Class",
  ADMIN: "Admin",
  SYSTEM: "System",
}

const ACTIVITY_ACTIONS = Object.keys(ACTIVITY_ACTION_LABEL) as ActivityAction[]

type View = "admin" | "status" | "activity"
type Filters = {
  view: View
  action?: AdminActionType
  actor?: AuditActor
  event?: ActivityAction
  /** Activity about (or by) one account. */
  userId?: string
  partnerId?: string
  page?: number
  verify?: boolean
}

function href(filters: Filters): Route {
  const params = new URLSearchParams()
  if (filters.view !== "admin") params.set("view", filters.view)
  if (filters.view === "admin" && filters.action) params.set("action", filters.action)
  if (filters.view === "status" && filters.actor) params.set("actor", filters.actor)
  if (filters.view === "activity" && filters.event) params.set("event", filters.event)
  if (filters.view === "activity" && filters.userId) params.set("user", filters.userId)
  if (filters.partnerId) params.set("class", filters.partnerId)
  if (filters.page && filters.page > 1) params.set("page", String(filters.page))
  if (filters.verify) params.set("verify", "1")
  const query = params.toString()
  return (query ? `/admin/audit?${query}` : "/admin/audit") as Route
}

export default function AuditPage(props: PageProps<"/admin/audit">) {
  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every admin change, every coupon status change, and the activity of students, class staff and the system: sign-ins, payouts, exports, receipts, rewards. All three logs are append-only: rows can't be edited or deleted, and each row carries a hash of the one before it."
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading audit log" className="grid gap-4">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-[32rem] rounded-xl" />
          </LoadingRegion>
        }
      >
        <AuditLog {...props} />
      </Suspense>
    </>
  )
}

function targetHref(row: AdminActionRow): Route | null {
  switch (row.targetType) {
    case "CLASS":
      return `/admin/classes/${row.targetId}` as Route
    case "COURSE":
    case "USER":
      return row.partner ? (`/admin/classes/${row.partner.id}` as Route) : null
    case "ENROLLMENT":
      return `/admin/enrollments/${row.targetId}` as Route
    case "PAYOUT":
      return "/admin/payouts"
    case "DISPUTE":
      return `/admin/disputes/${row.targetId}` as Route
    case "FRAUD_FLAG":
      return `/admin/fraud/${row.targetId}` as Route
    case "REFERRAL":
      return null
  }
}

async function AuditLog({ searchParams }: PageProps<"/admin/audit">) {
  const { user: admin } = await requireAdmin()
  const params = await searchParams
  const rawView = firstParam(params.view)
  const view: View = rawView === "status" || rawView === "activity" ? rawView : "admin"
  const rawAction = firstParam(params.action)
  const action = ACTIONS.includes(rawAction as AdminActionType)
    ? (rawAction as AdminActionType)
    : undefined
  const rawActor = firstParam(params.actor)
  const actor = (ACTOR_ROLES as readonly string[]).includes(rawActor ?? "")
    ? (rawActor as AuditActor)
    : undefined
  const rawEvent = firstParam(params.event)
  const event = ACTIVITY_ACTIONS.includes(rawEvent as ActivityAction)
    ? (rawEvent as ActivityAction)
    : undefined
  const rawUser = firstParam(params.user)
  const userId = rawUser && UUID.test(rawUser) ? rawUser : undefined
  const rawClass = firstParam(params.class)
  const partnerId = rawClass && UUID.test(rawClass) ? rawClass : undefined
  const page = parsePage(firstParam(params.page))
  const verify = firstParam(params.verify) === "1"
  const filters: Filters = { view, action, actor, event, userId, partnerId }

  const [classes, chains, account] = await Promise.all([
    db.classPartner.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    verify ? verifyAuditChains() : null,
    userId && view === "activity"
      ? db.user.findUnique({ where: { id: userId }, select: { name: true, email: true } })
      : null,
  ])

  if (chains) {
    // Who checked, and what they found. Request details are read now; the row is
    // written after the response.
    const info = await requestInfo()
    after(() =>
      recordActivity(db, {
        action: "AUDIT_LOG_VERIFIED",
        actor: { role: "ADMIN", userId: admin.id },
        details: {
          adminChain:
            chains.adminFirstBadSeq === null ? "intact" : `breaks at ${chains.adminFirstBadSeq}`,
          activityChain:
            chains.activityFirstBadSeq === null
              ? "intact"
              : `breaks at ${chains.activityFirstBadSeq}`,
          statusChains:
            chains.brokenStatusChains.length === 0
              ? "intact"
              : `${chains.brokenStatusChains.length} broken`,
        },
        ...info,
      }).catch((error: unknown) => console.error("[activity] audit check not recorded", error)),
    )
  }
  const intact =
    chains !== null &&
    chains.adminFirstBadSeq === null &&
    chains.activityFirstBadSeq === null &&
    chains.brokenStatusChains.length === 0

  return (
    <div className="stack-4">
      <Card size="sm">
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          {chains ? (
            intact ? (
              <p className="flex items-center gap-2 text-sm">
                <ShieldCheckIcon className="size-5 shrink-0 text-success" aria-hidden />
                <span>
                  <span className="font-medium">Every chain verified.</span>{" "}
                  <span className="text-muted-foreground">
                    {chains.adminRows} admin actions, {chains.activityRows} activity entries, and{" "}
                    {chains.statusRows} status changes on {chains.chains} coupons, checked{" "}
                    {formatDateTime(chains.checkedAt)}.
                  </span>
                </span>
              </p>
            ) : (
              <div className="grid gap-1 text-sm">
                <p className="flex items-center gap-2 font-medium text-destructive">
                  <ShieldAlertIcon className="size-5 shrink-0" aria-hidden />
                  Some rows were changed outside the app.
                </p>
                {chains.adminFirstBadSeq !== null ? (
                  <p>Admin actions: the chain breaks at row {chains.adminFirstBadSeq}.</p>
                ) : null}
                {chains.activityFirstBadSeq !== null ? (
                  <p>Activity: the chain breaks at row {chains.activityFirstBadSeq}.</p>
                ) : null}
                {chains.brokenStatusChains.length > 0 ? (
                  <p>
                    Status history:{" "}
                    {chains.brokenStatusChains.map((chain, index) => (
                      <span key={chain.enrollmentId}>
                        {index > 0 ? ", " : ""}
                        <Link
                          href={`/admin/enrollments/${chain.enrollmentId}` as Route}
                          className={linkClass}
                        >
                          coupon at row {chain.firstBadSeq}
                        </Link>
                      </span>
                    ))}
                  </p>
                ) : null}
              </div>
            )
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldQuestionIcon className="size-5 shrink-0" aria-hidden />
              Re-compute every hash to make sure nothing was edited or removed directly in the
              database.
            </p>
          )}
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link href={href({ ...filters, page, verify: true })} />}
          >
            {chains ? "Check again" : "Check the hash chains"}
          </Button>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <LinkTabs
          label="Log"
          items={[
            {
              href: href({ view: "admin", partnerId }),
              label: "Admin actions",
              current: view === "admin",
            },
            {
              href: href({ view: "status", partnerId }),
              label: "Coupon status changes",
              current: view === "status",
            },
            {
              href: href({ view: "activity", partnerId }),
              label: "Activity",
              current: view === "activity",
            },
          ]}
        />
        <Form action="/admin/audit" className="grid gap-3 sm:grid-cols-2 lg:w-[30rem]">
          {view !== "admin" ? <input type="hidden" name="view" value={view} /> : null}
          {view === "activity" && userId ? (
            <input type="hidden" name="user" value={userId} />
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="audit-kind" className="text-meta text-muted-foreground">
              {view === "status" ? "Changed by" : "Action"}
            </Label>
            {view === "admin" ? (
              <AutoSubmitSelect id="audit-kind" name="action" defaultValue={action ?? ""}>
                <option value="">Every action</option>
                {ACTIONS.map((value) => (
                  <option key={value} value={value}>
                    {ADMIN_ACTION_LABEL[value]}
                  </option>
                ))}
              </AutoSubmitSelect>
            ) : view === "activity" ? (
              <AutoSubmitSelect id="audit-kind" name="event" defaultValue={event ?? ""}>
                <option value="">Everything</option>
                {ACTIVITY_ACTION_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.actions.map((value) => (
                      <option key={value} value={value}>
                        {ACTIVITY_ACTION_LABEL[value]}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </AutoSubmitSelect>
            ) : (
              <AutoSubmitSelect id="audit-kind" name="actor" defaultValue={actor ?? ""}>
                <option value="">Anyone</option>
                {ACTOR_ROLES.map((value) => (
                  <option key={value} value={value}>
                    {ACTOR_LABEL[value]}
                  </option>
                ))}
              </AutoSubmitSelect>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="audit-class" className="text-meta text-muted-foreground">
              Class
            </Label>
            <AutoSubmitSelect id="audit-class" name="class" defaultValue={partnerId ?? ""}>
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

      {view === "activity" && userId ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            Activity by or about{" "}
            <span className="font-medium">
              {account ? `${account.name} (${account.email})` : "an account that no longer exists"}
            </span>
          </span>
          <Link href={href({ ...filters, userId: undefined })} className={linkClass}>
            Show everyone
          </Link>
        </p>
      ) : null}

      {view === "admin" ? (
        <AdminActions filters={filters} page={page} />
      ) : view === "status" ? (
        <StatusChanges filters={filters} page={page} />
      ) : (
        <ActivityLog filters={filters} page={page} />
      )}
    </div>
  )
}

function activityTargetHref(row: ActivityRow): Route | null {
  if (!row.targetId) return null
  switch (row.targetType) {
    case "ENROLLMENT":
      return `/admin/enrollments/${row.targetId}` as Route
    case "DISPUTE":
      return `/admin/disputes/${row.targetId}` as Route
    case "FRAUD_FLAG":
      return `/admin/fraud/${row.targetId}` as Route
    case "PAYOUT":
      return "/admin/payouts"
    case "RECEIPT": {
      const enrollmentId = (row.details as { enrollmentId?: unknown } | null)?.enrollmentId
      return typeof enrollmentId === "string"
        ? (`/admin/enrollments/${enrollmentId}` as Route)
        : null
    }
    case "NOTIFICATION":
      return "/admin/emails"
    default:
      return null
  }
}

async function ActivityLog({ filters, page }: { filters: Filters; page: number }) {
  const { items, total, pages } = await listActivity({
    action: filters.event,
    partnerId: filters.partnerId,
    userId: filters.userId,
    page,
  })
  if (items.length === 0) {
    return (
      <EmptyState
        variant="dashed"
        illustration="search"
        title="No activity matches"
        description="Try another filter."
      />
    )
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {total.toLocaleString("en-IN")} entr{total === 1 ? "y" : "ies"}, newest first
      </p>
      <Card>
        <CardContent>
          <ol className="-mx-2 grid">
            {items.map((row) => {
              const target = activityTargetHref(row)
              const details = Object.entries((row.details ?? {}) as Record<string, unknown>)
              const browser = describeUserAgent(row.userAgent)
              const about = row.user && row.user.id !== row.actor?.id ? row.user : null
              return (
                <li
                  key={row.id}
                  className="grid gap-1.5 px-2 py-3.5 not-last:border-b not-last:border-border/70 sm:grid-cols-[3.5rem_minmax(0,1fr)]"
                >
                  <span className="text-xs text-muted-foreground tabular-nums">#{row.seq}</span>
                  <div className="grid min-w-0 gap-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">{ACTIVITY_ACTION_LABEL[row.action]}</span>
                      <Badge
                        size="sm"
                        variant={
                          row.action === "SIGN_IN_FAILED"
                            ? "danger"
                            : row.actorRole === "SYSTEM"
                              ? "info"
                              : "neutral"
                        }
                      >
                        {ACTIVITY_ACTOR_LABEL[row.actorRole]}
                      </Badge>
                      {row.partner ? (
                        <Link
                          href={`/admin/classes/${row.partner.id}` as Route}
                          className={`${linkClass} text-meta`}
                        >
                          {row.partner.name}
                        </Link>
                      ) : null}
                      {target && row.targetType ? (
                        <Link href={target} className={`${linkClass} text-meta`}>
                          Open {ACTIVITY_TARGET_LABEL[row.targetType].toLowerCase()}
                        </Link>
                      ) : null}
                    </p>
                    <p className="text-xs break-words text-muted-foreground">
                      {row.actor ? (
                        <Link
                          href={href({ view: "activity", userId: row.actor.id })}
                          className="underline-offset-4 hover:underline"
                        >
                          {row.actor.name} ({row.actor.email})
                        </Link>
                      ) : (
                        ACTIVITY_ACTOR_LABEL[row.actorRole]
                      )}
                      {about ? (
                        <>
                          {" · account "}
                          <Link
                            href={href({ view: "activity", userId: about.id })}
                            className="underline-offset-4 hover:underline"
                          >
                            {about.name} ({about.email})
                          </Link>
                        </>
                      ) : null}
                      {" · "}
                      {formatDateTime(row.createdAt)}
                    </p>
                    {details.length > 0 ? (
                      <dl className="grid gap-x-4 gap-y-0.5 text-meta sm:grid-cols-[max-content_minmax(0,1fr)]">
                        {details.map(([key, value]) => (
                          <div key={key} className="contents">
                            <dt className="text-muted-foreground">{detailLabel(key)}</dt>
                            <dd className="break-words">{detailValue(key, value)}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                    {row.ipAddress || browser ? (
                      <p className="text-xs text-muted-foreground">
                        {[row.ipAddress, browser].filter(Boolean).join(" · ")}
                      </p>
                    ) : null}
                    <p className="font-mono text-xs text-muted-foreground" title={row.hash}>
                      {row.hash.slice(0, 16)}…
                    </p>
                  </div>
                </li>
              )
            })}
          </ol>
        </CardContent>
      </Card>
      <Pager page={page} pages={pages} href={(target) => href({ ...filters, page: target })} />
    </>
  )
}

async function AdminActions({ filters, page }: { filters: Filters; page: number }) {
  const { items, total, pages } = await listAdminActions({
    action: filters.action,
    partnerId: filters.partnerId,
    page,
  })
  if (items.length === 0) {
    return (
      <EmptyState
        variant="dashed"
        illustration="search"
        title="No admin actions match"
        description="Try another action or class."
      />
    )
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {total.toLocaleString("en-IN")} entr{total === 1 ? "y" : "ies"}, newest first
      </p>
      <Card>
        <CardContent>
          <ol className="-mx-2 grid">
            {items.map((row) => {
              const target = targetHref(row)
              return (
                <li
                  key={row.id}
                  className="grid gap-1.5 px-2 py-3.5 not-last:border-b not-last:border-border/70 sm:grid-cols-[3.5rem_minmax(0,1fr)]"
                >
                  <span className="text-xs text-muted-foreground tabular-nums">#{row.seq}</span>
                  <div className="grid gap-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">{ADMIN_ACTION_LABEL[row.action]}</span>
                      <Badge size="sm" variant="neutral">
                        {ADMIN_TARGET_LABEL[row.targetType]}
                      </Badge>
                      {row.partner ? (
                        <Link
                          href={`/admin/classes/${row.partner.id}` as Route}
                          className={`${linkClass} text-meta`}
                        >
                          {row.partner.name}
                        </Link>
                      ) : null}
                      {target && row.targetType !== "CLASS" ? (
                        <Link href={target} className={`${linkClass} text-meta`}>
                          Open
                        </Link>
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {row.actor.name} ({row.actor.email}) · {formatDateTime(row.createdAt)}
                    </p>
                    <AuditChanges before={row.before} after={row.after} />
                    {row.reason ? (
                      <p className="text-meta leading-snug text-foreground/80">“{row.reason}”</p>
                    ) : null}
                    <p className="font-mono text-xs text-muted-foreground" title={row.hash}>
                      {row.hash.slice(0, 16)}…
                    </p>
                  </div>
                </li>
              )
            })}
          </ol>
        </CardContent>
      </Card>
      <Pager page={page} pages={pages} href={(target) => href({ ...filters, page: target })} />
    </>
  )
}

async function StatusChanges({ filters, page }: { filters: Filters; page: number }) {
  const { items, total, pages } = await listStatusChanges({
    actorRole: filters.actor,
    partnerId: filters.partnerId,
    page,
  })
  if (items.length === 0) {
    return (
      <EmptyState
        variant="dashed"
        illustration="search"
        title="No status changes match"
        description="Try another filter."
      />
    )
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {total.toLocaleString("en-IN")} change{total === 1 ? "" : "s"}, newest first
      </p>
      <Card>
        <CardContent>
          <ol className="-mx-2 grid">
            {items.map((row) => (
              <li
                key={row.id}
                className="grid gap-1 px-2 py-3.5 not-last:border-b not-last:border-border/70"
              >
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium">
                    {row.fromStatus ? `${COUPON_STATUS_META[row.fromStatus].label} → ` : ""}
                    {COUPON_STATUS_META[row.toStatus].label}
                  </span>
                  <Link
                    href={`/admin/enrollments/${row.enrollment.id}` as Route}
                    className={`${linkClass} text-meta`}
                  >
                    {row.enrollment.student.user.name}
                    {row.enrollment.coupon ? ` · ${row.enrollment.coupon.code}` : ""}
                  </Link>
                </p>
                <p className="text-meta text-muted-foreground">
                  {row.enrollment.partner.name}, {row.enrollment.course.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {ACTOR_LABEL[row.actorRole]}
                  {row.actor ? `: ${row.actor.name}` : ""} · {formatDateTime(row.createdAt)} · row{" "}
                  {row.seq}
                  {row.amountCollectedPaise !== null
                    ? ` · ${formatINR(row.amountCollectedPaise)} collected`
                    : ""}
                </p>
                {row.note ? (
                  <p className="text-meta leading-snug text-foreground/80">“{row.note}”</p>
                ) : null}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
      <Pager page={page} pages={pages} href={(target) => href({ ...filters, page: target })} />
    </>
  )
}
