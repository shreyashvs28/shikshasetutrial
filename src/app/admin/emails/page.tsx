import { EyeIcon, MailIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { LinkTabs } from "@/components/admin/link-tabs"
import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Pager, parsePage } from "@/components/ui/pager"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import type { DeliveryStatus } from "@/generated/prisma/enums"
import { formatDateTime } from "@/lib/format"
import {
  CHANNEL_LABEL,
  DELIVERY_STATUS_LABEL,
  NOTIFICATION_TYPE_LABEL,
  SKIP_REASON_LABEL,
} from "@/lib/notifications"
import { firstParam } from "@/lib/search-params"
import { requireAdmin } from "@/server/auth/session"
import {
  DELIVERY_TABS,
  type DeliveryRow,
  type DeliveryTab,
  listDeliveries,
  parseDeliveryTab,
} from "@/server/admin/emails"
import { MAX_DELIVERY_ATTEMPTS } from "@/server/notifications/deliver"

import { RetryEmailButton } from "./_components/retry-email-button"

export const metadata: Metadata = { title: "Emails" }

function href(tab: DeliveryTab, page = 1): Route {
  const params = new URLSearchParams()
  if (tab !== "all") params.set("status", tab)
  if (page > 1) params.set("page", String(page))
  const query = params.toString()
  return (query ? `/admin/emails?${query}` : "/admin/emails") as Route
}

const STATUS_VARIANT: Record<DeliveryStatus, "success" | "warning" | "danger" | "neutral"> = {
  SENT: "success",
  PENDING: "warning",
  FAILED: "danger",
  SKIPPED: "neutral",
}

export default function EmailsPage(props: PageProps<"/admin/emails">) {
  return (
    <>
      <PageHeader
        title="Emails"
        description="Every notification email: sent, waiting for a retry, failed, or not sent because of the person's settings or an unconfirmed address. Failed ones can be sent again."
        actions={
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href="/admin/emails/templates" />}
          >
            <EyeIcon aria-hidden />
            Preview templates
          </Button>
        }
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading emails" className="grid gap-4">
            <Skeleton className="h-11 w-96 max-w-full rounded-lg" />
            <Skeleton className="h-96 rounded-xl" />
          </LoadingRegion>
        }
      >
        <Deliveries {...props} />
      </Suspense>
    </>
  )
}

function StatusLine({ row }: { row: DeliveryRow }) {
  if (row.status === "SENT") {
    return (
      <span>
        Sent {row.sentAt ? formatDateTime(row.sentAt) : ""}
        {row.providerMessageId ? (
          <span className="font-mono text-xs"> · {row.providerMessageId}</span>
        ) : null}
      </span>
    )
  }
  if (row.status === "SKIPPED") {
    return <span>{row.skipReason ? SKIP_REASON_LABEL[row.skipReason] : "Not sent"}</span>
  }
  if (row.status === "PENDING") {
    return (
      <span>
        {row.attempts === 0
          ? "Waiting to be sent"
          : `Attempt ${row.attempts} of ${MAX_DELIVERY_ATTEMPTS} failed. Next try ${formatDateTime(row.nextAttemptAt)}.`}
      </span>
    )
  }
  return (
    <span>
      Gave up after {row.attempts} attempt{row.attempts === 1 ? "" : "s"}
    </span>
  )
}

async function Deliveries({ searchParams }: PageProps<"/admin/emails">) {
  await requireAdmin()
  const params = await searchParams
  const tab = parseDeliveryTab(firstParam(params.status) ?? undefined)
  const page = parsePage(firstParam(params.page))
  const { items, counts, pages } = await listDeliveries(tab, page)

  return (
    <div className="stack-4">
      <LinkTabs
        label="Email status"
        items={DELIVERY_TABS.map((option) => ({
          href: href(option.id),
          label: option.label,
          count: counts[option.id],
          current: option.id === tab,
        }))}
      />
      {items.length === 0 ? (
        <EmptyState
          icon={MailIcon}
          variant="dashed"
          title={tab === "failed" ? "No failed emails" : "No emails here"}
          description="Emails appear here as notifications are sent: coupons, status changes, rewards, payouts, reminders and replies to problem reports."
        />
      ) : (
        <Card>
          <CardContent>
            <ul className="-mx-2 grid">
              {items.map((row) => (
                <li
                  key={row.id}
                  className="grid gap-3 px-2 py-3.5 not-last:border-b not-last:border-border/70 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-6"
                >
                  <div className="grid min-w-0 gap-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <Badge size="sm" variant={STATUS_VARIANT[row.status]}>
                        {DELIVERY_STATUS_LABEL[row.status]}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {CHANNEL_LABEL[row.channel]} ·{" "}
                        {NOTIFICATION_TYPE_LABEL[row.notification.type]} ·{" "}
                        {formatDateTime(row.createdAt)}
                      </span>
                    </p>
                    <p className="text-sm font-medium break-words">{row.notification.title}</p>
                    <p className="text-meta break-words text-muted-foreground">
                      To {row.notification.user.name} ·{" "}
                      {row.recipient ?? row.notification.user.email}
                    </p>
                    <p className="text-meta text-muted-foreground">
                      <StatusLine row={row} />
                    </p>
                    {row.lastError && row.status !== "SENT" ? (
                      <p className="font-mono text-xs break-words text-destructive">
                        {row.lastError}
                      </p>
                    ) : null}
                  </div>
                  {row.status === "FAILED" ? <RetryEmailButton deliveryId={row.id} /> : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      <Pager page={page} pages={pages} href={(target) => href(tab, target)} />
    </div>
  )
}
