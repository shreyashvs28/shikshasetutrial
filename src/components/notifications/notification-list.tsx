import {
  BanknoteIcon,
  BellIcon,
  ClockIcon,
  FlagIcon,
  type LucideIcon,
  TicketIcon,
  UsersIcon,
} from "lucide-react"

import type { NotificationType } from "@/generated/prisma/enums"
import { formatDateTime } from "@/lib/format"
import { cn } from "@/lib/utils"
import { openNotificationAction } from "@/server/notifications/actions"
import type { NotificationItem } from "@/server/queries/notifications"

const ICONS: Record<NotificationType, LucideIcon> = {
  COUPON_ISSUED: TicketIcon,
  COUPON_STATUS_CHANGED: TicketIcon,
  COUPON_EXPIRING: ClockIcon,
  ADMISSION_ACTION_NEEDED: BellIcon,
  REFERRAL_JOINED: UsersIcon,
  REFERRAL_QUALIFIED: UsersIcon,
  REFERRAL_TIER_UNLOCKED: UsersIcon,
  REFERRAL_REVERSED: UsersIcon,
  PAYOUT_REQUESTED: BanknoteIcon,
  PAYOUT_PAID: BanknoteIcon,
  PAYOUT_REJECTED: BanknoteIcon,
  DISPUTE_OPENED: FlagIcon,
  DISPUTE_CLOSED: FlagIcon,
}

/**
 * Notifications, newest first. Each row is a small form: opening it marks it read on
 * the server and then goes to what it's about (works without JavaScript too).
 */
export function NotificationList({
  items,
  compact = false,
}: {
  items: readonly NotificationItem[]
  /** Dashboard card: bodies clamped to two lines. */
  compact?: boolean
}) {
  return (
    <ul className="-mx-2 grid grid-cols-1">
      {items.map((item) => {
        const Icon = ICONS[item.type]
        const unread = item.readAt === null
        return (
          <li key={item.id} className="min-w-0 not-last:border-b not-last:border-border/70">
            <form action={openNotificationAction}>
              <input type="hidden" name="id" value={item.id} />
              <button
                type="submit"
                className="flex w-full min-w-0 items-start gap-3 rounded-lg px-2 py-3 text-left outline-hidden transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span
                  aria-hidden
                  className={cn(
                    "relative mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg",
                    unread ? "bg-brand/12 text-brand-ink" : "bg-muted text-muted-foreground",
                  )}
                >
                  <Icon className="size-4" />
                  {unread ? (
                    <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-brand ring-2 ring-card" />
                  ) : null}
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span
                    className={cn(
                      "text-sm leading-snug text-pretty break-words",
                      unread ? "font-semibold text-foreground" : "font-medium text-foreground/85",
                    )}
                  >
                    {unread ? <span className="sr-only">Unread: </span> : null}
                    {item.title}
                  </span>
                  <span
                    className={cn(
                      "text-meta leading-snug text-pretty break-words text-muted-foreground",
                      compact && "line-clamp-2",
                    )}
                  >
                    {item.body}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatDateTime(item.createdAt)}
                  </span>
                </span>
              </button>
            </form>
          </li>
        )
      })}
    </ul>
  )
}
