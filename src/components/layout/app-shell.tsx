import type { Route } from "next"
import Link from "next/link"
import { type ReactNode, Suspense } from "react"

import { Logo } from "@/components/brand/logo"
import { AppNav, type NavItem } from "@/components/layout/app-nav"
import { UserMenu } from "@/components/layout/user-menu"
import { PageTransition } from "@/components/motion/page-transition"
import { NotificationBell } from "@/components/notifications/notification-bell"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { Skeleton } from "@/components/ui/skeleton"
import { siteConfig } from "@/config/site"
import { type Role, ROLE_HOME, ROLE_LABEL } from "@/lib/auth-routes"
import { EMAIL_SETTINGS_PATH, NOTIFICATIONS_PATH } from "@/lib/notifications"
import { cn } from "@/lib/utils"
import { currentViewer, getSession } from "@/server/auth/session"
import { getUnreadNotificationCount } from "@/server/queries/notifications"

/**
 * The account chip reads the session, so it streams in on its own. It only
 * displays; the page's guard decides whether the page may render at all.
 */
async function AccountMenu({ role }: { role: Role }) {
  const current = await getSession()
  if (!current) return null
  return (
    <UserMenu name={current.user.name} email={current.user.email} roleLabel={ROLE_LABEL[role]} />
  )
}

/**
 * The notification bell, with the unread count read on the server for the first paint.
 * Hidden until the session passes every rule (so an admin sees it after setting up 2FA).
 */
async function BellSlot({ role }: { role: Role }) {
  const viewer = await currentViewer()
  if (!viewer) return null
  const unread = await getUnreadNotificationCount(viewer.userId)
  return (
    <NotificationBell
      initialUnread={unread}
      allHref={NOTIFICATIONS_PATH[role] as Route}
      settingsHref={role === "STUDENT" ? (EMAIL_SETTINGS_PATH as Route) : undefined}
    />
  )
}

function HeaderTools({ role }: { role: Role }) {
  return (
    <div className="ml-auto flex items-center gap-2 sm:gap-3">
      <Suspense fallback={<Skeleton className="size-9 rounded-full" />}>
        <BellSlot role={role} />
      </Suspense>
      <ThemeToggle />
      <Suspense fallback={<Skeleton className="h-9 w-14 rounded-full xl:w-40" />}>
        <AccountMenu role={role} />
      </Suspense>
    </div>
  )
}

/** Nav items with `ownerOnly` show only to a class's owners (the pages check again). */
type MenuProps = { items: NavItem[]; className?: string; pillName: string }

async function GatedNav({ items, className, pillName }: MenuProps) {
  const current = await getSession()
  const isOwner = current?.user.role === "CLASS" && current.user.partnerRole === "OWNER"
  return (
    <AppNav
      items={isOwner ? items : items.filter((item) => !item.ownerOnly)}
      className={className}
      pillName={pillName}
    />
  )
}

function Nav({ items, className, pillName }: MenuProps) {
  if (!items.some((item) => item.ownerOnly))
    return <AppNav items={items} className={className} pillName={pillName} />
  return (
    <Suspense
      fallback={
        <AppNav
          items={items.filter((item) => !item.ownerOnly)}
          className={className}
          pillName={pillName}
        />
      }
    >
      <GatedNav items={items} className={className} pillName={pillName} />
    </Suspense>
  )
}

/**
 * Header + content frame shared by the student, class and admin areas. With `sidebar`
 * (the admin area, which has many sections) the menu sits on the left on wide screens
 * and scrolls sideways under the header on narrow ones.
 */
export function AppShell({
  role,
  nav,
  sidebar = false,
  children,
}: {
  role: Role
  nav: NavItem[]
  sidebar?: boolean
  children: ReactNode
}) {
  const showNav = nav.length > 1
  if (sidebar && showNav) {
    return (
      <div data-app-shell className="flex min-h-dvh flex-col">
        <header
          className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/65"
          style={{ viewTransitionName: "site-header" }}
        >
          <div className="page-container flex h-16 items-center gap-3 sm:gap-6">
            <Link
              href={ROLE_HOME[role]}
              aria-label={`${siteConfig.name} ${ROLE_LABEL[role]} home`}
              className="flex shrink-0 items-center gap-2.5 rounded-md outline-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <Logo />{" "}
              <span className="hidden rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border ring-inset sm:inline-flex">
                {ROLE_LABEL[role]}
              </span>
            </Link>
            <HeaderTools role={role} />
          </div>
          <div className="page-container pb-2 lg:hidden">
            <Nav items={nav} pillName="nav-pill-row" />
          </div>
        </header>
        <div className="page-container grid flex-1 grid-cols-1 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
          <aside className="hidden lg:block">
            <div className="sticky top-16 py-8">
              <AppNav items={nav} orientation="vertical" pillName="nav-pill-side" />
            </div>
          </aside>
          <main id="main" className="min-w-0 pt-8 pb-16 sm:pt-10">
            <PageTransition>{children}</PageTransition>
          </main>
        </div>
      </div>
    )
  }
  return (
    <div data-app-shell className="flex min-h-dvh flex-col">
      <header
        className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/65"
        style={{ viewTransitionName: "site-header" }}
      >
        <div className="page-container flex h-16 items-center gap-3 sm:gap-6">
          <Link
            href={ROLE_HOME[role]}
            aria-label={`${siteConfig.name} ${ROLE_LABEL[role]} home`}
            className="flex shrink-0 items-center gap-2.5 rounded-md outline-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            <Logo />{" "}
            <span className="hidden rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border ring-inset sm:inline-flex">
              {ROLE_LABEL[role]}
            </span>
          </Link>
          {showNav ? (
            <Nav items={nav} className="hidden min-w-0 lg:block" pillName="nav-pill-top" />
          ) : null}
          <HeaderTools role={role} />
        </div>
        {showNav ? (
          <div className="page-container pb-2 lg:hidden">
            <Nav items={nav} pillName="nav-pill-row" />
          </div>
        ) : null}
      </header>
      <main id="main" className="page-container flex-1 pt-8 pb-16 sm:pt-10">
        <PageTransition>{children}</PageTransition>
      </main>
    </div>
  )
}

/**
 * Title row at the top of a page. Put it first inside a `stack-*` page wrapper: the gap
 * from title to content is then the same on every page (see globals.css).
 */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  /** A short label above the title (e.g. the class name on a lead page). */
  eyebrow?: ReactNode
}) {
  return (
    <div data-slot="page-header" className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <Eyebrow className="mb-2">{eyebrow}</Eyebrow> : null}
        <h1 className="font-display text-heading font-medium text-balance">{title}</h1>
        {description ? (
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-pretty text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  )
}

/** The small uppercase label above a title. One style everywhere. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={cn(
        "flex items-center gap-2 text-eyebrow font-medium text-brand-ink uppercase [&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
    >
      {children}
    </p>
  )
}

/**
 * A section heading outside a card (inside cards, CardTitle is used). `as` sets the
 * level; the look stays the same.
 */
export function SectionTitle({
  children,
  as: Heading = "h2",
  id,
  className,
}: {
  children: ReactNode
  as?: "h2" | "h3"
  id?: string
  className?: string
}) {
  return (
    <Heading
      id={id}
      className={cn("font-display text-subheading font-medium text-balance", className)}
    >
      {children}
    </Heading>
  )
}
