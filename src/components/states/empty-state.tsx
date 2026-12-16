import { cva, type VariantProps } from "class-variance-authority"
import {
  BadgeCheckIcon,
  BellIcon,
  CompassIcon,
  GiftIcon,
  HistoryIcon,
  InboxIcon,
  LinkIcon,
  LockIcon,
  type LucideIcon,
  MailIcon,
  ReceiptTextIcon,
  SchoolIcon,
  SearchXIcon,
  ShieldCheckIcon,
  TicketIcon,
  TriangleAlertIcon,
  UsersIcon,
  WalletIcon,
} from "lucide-react"
import { type ReactNode } from "react"

import { cn } from "@/lib/utils"

import { Illustration, type IllustrationName } from "./illustrations"

const emptyStateVariants = cva("flex flex-col items-center text-center", {
  variants: {
    variant: {
      default: "",
      dashed: "rounded-xl border border-dashed border-border bg-card/50",
      muted: "rounded-xl bg-muted/50",
    },
    size: {
      sm: "gap-3 px-6 py-8",
      md: "gap-4 px-6 py-14",
    },
  },
  defaultVariants: { variant: "default", size: "md" },
})

/** The illustration each icon stands for, so call sites only need to pick an icon. */
const ICON_ILLUSTRATION = new Map<LucideIcon, IllustrationName>([
  [TicketIcon, "coupons"],
  [HistoryIcon, "coupons"],
  [BellIcon, "notifications"],
  [GiftIcon, "referrals"],
  [UsersIcon, "referrals"],
  [WalletIcon, "wallet"],
  [ReceiptTextIcon, "wallet"],
  [SearchXIcon, "search"],
  [InboxIcon, "inbox"],
  [MailIcon, "inbox"],
  [SchoolIcon, "lost"],
  [ShieldCheckIcon, "all-clear"],
  [BadgeCheckIcon, "all-clear"],
  [TriangleAlertIcon, "error"],
  [CompassIcon, "lost"],
  [LinkIcon, "lost"],
  [LockIcon, "locked"],
])

type EmptyStateProps = VariantProps<typeof emptyStateVariants> & {
  icon?: LucideIcon
  /** The spot illustration. Defaults to the one for `icon`; `false` shows the icon instead. */
  illustration?: IllustrationName | false
  title: string
  description?: ReactNode
  /** Primary next step, usually a Button. */
  action?: ReactNode
  /** Use "h1" when the empty state is the whole page (404, errors). */
  titleAs?: "h1" | "h2" | "h3" | "h4"
  className?: string
}

/**
 * Explains why a view is empty and what to do next. Always give a next step
 * when one exists; a bare "Nothing here" leaves people stuck.
 */
function EmptyState({
  icon: Icon,
  illustration,
  title,
  description,
  action,
  variant,
  size,
  titleAs: Title = "h3",
  className,
}: EmptyStateProps) {
  const art =
    illustration === false ? undefined : (illustration ?? (Icon && ICON_ILLUSTRATION.get(Icon)))
  return (
    <div data-slot="empty-state" className={cn(emptyStateVariants({ variant, size }), className)}>
      {art ? (
        <Illustration
          name={art}
          className={Title === "h1" ? "h-36" : size === "sm" ? "h-20" : "h-28"}
        />
      ) : Icon ? (
        <div aria-hidden className="relative mb-1 grid place-items-center">
          <span className="absolute size-24 rounded-full border border-border/60" />
          <span className="absolute size-16 rounded-full border border-border/80" />
          <span className="relative grid size-11 place-items-center rounded-xl border border-border bg-card text-muted-foreground shadow-sm">
            <Icon className="size-5" strokeWidth={1.75} />
          </span>
        </div>
      ) : null}
      <div className={cn("flex max-w-sm flex-col", Title === "h1" ? "max-w-md gap-3" : "gap-1.5")}>
        <Title
          className={cn(
            "font-semibold tracking-tight text-balance text-foreground",
            Title === "h1" ? "font-display text-heading font-medium" : "text-base",
          )}
        >
          {title}
        </Title>
        {description ? (
          <div className="text-sm leading-relaxed text-pretty text-muted-foreground">
            {description}
          </div>
        ) : null}
      </div>
      {action ? <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  )
}

export { EmptyState }
