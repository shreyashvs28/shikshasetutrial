import {
  ArrowRightIcon,
  BadgeCheckIcon,
  GiftIcon,
  MapPinIcon,
  PlusIcon,
  SearchIcon,
  TicketIcon,
  Trash2Icon,
  TrendingUpIcon,
  UsersIcon,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { StatusPill } from "@/components/brand/status-pill"
import { SiteHeader } from "@/components/layout/site-header"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { LoadingRegion, Skeleton, SkeletonText } from "@/components/ui/skeleton"
import { Stepper } from "@/components/ui/stepper"
import { COUPON_STATUSES } from "@/lib/coupon-status"
import { formatINR } from "@/lib/format"

import { LoadingButtonDemo } from "./_components/button-demo"
import { ColorSwatches } from "./_components/color-swatches"
import { JourneyDemo } from "./_components/journey-demo"
import { DesignSection, Specimen } from "./_components/section"
import { TableDemo } from "./_components/table-demo"
import { ToastDemo } from "./_components/toast-demo"

export const metadata: Metadata = {
  title: "Design system",
  description: "Tokens, typography and components used across ClassRefer.",
  robots: { index: false, follow: false },
}

const SECTIONS = [
  ["color", "Color"],
  ["typography", "Typography"],
  ["spacing", "Spacing & radius"],
  ["elevation", "Elevation"],
  ["buttons", "Buttons"],
  ["badges", "Badges & status"],
  ["stepper", "Stepper"],
  ["cards", "Cards"],
  ["table", "Data table"],
  ["empty", "Empty states"],
  ["skeleton", "Loading"],
  ["toast", "Toasts"],
  ["motion", "Motion"],
] as const

const SPACING = [1, 2, 3, 4, 6, 8, 12, 16, 24]

const FEE_ROWS: [label: string, paise: number][] = [
  ["Base fee", 18500000],
  ["Discount (15%)", -2775000],
  ["You pay", 15725000],
]

const RADII = [
  ["rounded-sm", "sm"],
  ["rounded-md", "md"],
  ["rounded-lg", "lg · buttons"],
  ["rounded-xl", "xl · cards"],
  ["rounded-2xl", "2xl"],
  ["rounded-full", "full · pills"],
] as const

const SHADOWS = [
  ["shadow-xs", "xs · inputs, resting cards"],
  ["shadow-sm", "sm · raised controls"],
  ["shadow-md", "md · elevated cards"],
  ["shadow-lg", "lg · hover, toasts"],
  ["shadow-xl", "xl · dialogs"],
] as const

const MOTION_TOKENS = [
  ["fast", "150 ms", "Hover, press, color changes"],
  ["base", "280 ms", "Small state changes"],
  ["slow", "500 ms", "Progress fills, entrances"],
  ["ease-out-quint", "cubic-bezier(.22, 1, .36, 1)", "Default easing: quick start, soft landing"],
] as const

const ONBOARDING_STEPS = [
  { id: "profile", label: "Class profile", description: "Name, address, subjects" },
  { id: "courses", label: "Courses & fees", description: "Base fee per course" },
  { id: "team", label: "Invite staff", description: "Front-desk accounts" },
  { id: "live", label: "Go live", description: "Listed for students" },
]

export default function DesignSystemPage() {
  return (
    <>
      <SiteHeader>
        <Badge variant="outline" className="hidden sm:inline-flex">
          Design system
        </Badge>
      </SiteHeader>

      <main id="main" className="page-container pt-14 pb-24 sm:pt-20">
        <header className="max-w-2xl">
          <p className="text-eyebrow font-medium text-brand-ink uppercase">Foundations · v0.1</p>
          <h1 className="mt-4 font-display text-title font-medium text-balance">
            Calm surfaces, one confident accent.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-pretty text-muted-foreground">
            Warm paper neutrals, saffron for the moments that matter, and type that stays quiet so
            fees and statuses read at a glance. Every color pair here meets WCAG AA in both themes.
            Switch themes from the header to compare.
          </p>
        </header>

        <div className="mt-14 grid gap-12 lg:grid-cols-[11rem_minmax(0,1fr)]">
          <nav aria-label="Design system sections" className="hidden lg:block">
            <ul className="sticky top-24 flex flex-col gap-0.5 border-l border-border">
              {SECTIONS.map(([id, label]) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    className="-ml-px block border-l border-transparent py-1.5 pl-4 text-sm text-muted-foreground outline-hidden transition-colors hover:border-foreground/40 hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="min-w-0">
            <DesignSection
              id="color"
              title="Color"
              description="OKLCH tokens with light and dark values. Components reference tokens, never raw colors, so a theme change is a variable swap."
            >
              <ColorSwatches />
            </DesignSection>

            <DesignSection
              id="typography"
              title="Typography"
              description="Fraunces (a soft optical-size serif) for display moments, Geist for interface text, Geist Mono for codes. Numbers use tabular figures so fees line up."
            >
              <Specimen label="Scale">
                <dl className="flex flex-col divide-y divide-border/70">
                  {[
                    ["Display", "font-display text-display", "Better coaching, for less."],
                    ["Title", "font-display text-title", "Your admission journey"],
                    ["Heading", "text-heading font-semibold", "Admissions this month"],
                    ["Subheading", "text-subheading font-medium", "Vidya Academy, Pune"],
                    [
                      "Body",
                      "text-base",
                      "Show this coupon at the front desk. The class verifies it and confirms your admission.",
                    ],
                    [
                      "Small",
                      "text-sm text-muted-foreground",
                      "Valid until 8 Dec 2026 · single use",
                    ],
                    [
                      "Eyebrow",
                      "text-eyebrow uppercase font-medium text-brand-ink",
                      "Partner class",
                    ],
                  ].map(([name, className, sample]) => (
                    <div
                      key={name}
                      className="grid gap-2 py-4 first:pt-0 last:pb-0 sm:grid-cols-[8rem_1fr] sm:items-baseline"
                    >
                      <dt className="flex flex-col">
                        <span className="text-sm font-medium">{name}</span>
                        <code className="font-mono text-xs text-muted-foreground">{className}</code>
                      </dt>
                      <dd className={`${className} min-w-0 text-pretty`}>{sample}</dd>
                    </div>
                  ))}
                </dl>
              </Specimen>
              <div className="grid gap-6 md:grid-cols-2">
                <Specimen label="Mono · coupon codes">
                  <p className="font-mono text-2xl font-medium tracking-wide">CR-7KQ4M-9XT2B</p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Crockford Base32: no I, L, O or U, so codes survive being read aloud.
                  </p>
                </Specimen>
                <Specimen label="Tabular figures · money">
                  <dl className="flex flex-col gap-1.5 text-sm tabular-nums">
                    {FEE_ROWS.map(([label, paise]) => (
                      <div
                        key={label}
                        className="group flex justify-between last:border-t last:pt-1.5 last:font-semibold"
                      >
                        <dt className="text-muted-foreground group-last:text-foreground">
                          {label}
                        </dt>
                        <dd>
                          {paise < 0 ? "−" : ""}
                          {formatINR(Math.abs(paise))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </Specimen>
              </div>
            </DesignSection>

            <DesignSection
              id="spacing"
              title="Spacing & radius"
              description="A 4 px base step. Radius grows with surface size: tight on controls, softer on cards, full on pills."
            >
              <div className="grid gap-6 md:grid-cols-2">
                <Specimen label="Spacing scale">
                  <ul className="flex flex-col gap-2.5">
                    {SPACING.map((step) => (
                      <li key={step} className="flex items-center gap-3 text-xs">
                        <code className="w-6 font-mono text-muted-foreground">{step}</code>
                        <span
                          className="h-2.5 rounded-sm bg-brand"
                          style={{ width: `calc(var(--spacing) * ${step})` }}
                        />
                        <span className="text-muted-foreground tabular-nums">{step * 4}px</span>
                      </li>
                    ))}
                  </ul>
                </Specimen>
                <Specimen label="Radius">
                  <ul className="grid grid-cols-3 gap-4">
                    {RADII.map(([className, label]) => (
                      <li key={className} className="flex flex-col items-center gap-2">
                        <span className={`${className} size-14 border border-border bg-muted`} />
                        <span className="text-center text-xs text-muted-foreground">{label}</span>
                      </li>
                    ))}
                  </ul>
                </Specimen>
              </div>
            </DesignSection>

            <DesignSection
              id="elevation"
              title="Elevation"
              description="Layered, warm-tinted shadows in light mode; deeper, neutral ones in dark mode where borders carry more of the edge."
            >
              <Specimen label="Shadows" canvas>
                <ul className="grid grid-cols-2 gap-5 sm:grid-cols-5">
                  {SHADOWS.map(([className, label]) => (
                    <li
                      key={className}
                      className={`${className} flex h-24 items-end rounded-xl border border-border/60 bg-card p-3 text-xs text-muted-foreground`}
                    >
                      {label}
                    </li>
                  ))}
                </ul>
              </Specimen>
            </DesignSection>

            <DesignSection
              id="buttons"
              title="Buttons"
              description="Ink is the default. Saffron is reserved for the single most important action on a screen. Loading keeps the button's width and focus."
            >
              <Specimen label="Variants" canvas>
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="brand">
                    <TicketIcon />
                    Get my coupon
                  </Button>
                  <Button>Mark as admitted</Button>
                  <Button variant="secondary">Secondary</Button>
                  <Button variant="outline">Outline</Button>
                  <Button variant="ghost">Ghost</Button>
                  <Button variant="destructive">
                    <Trash2Icon />
                    Reject
                  </Button>
                  <Button variant="link">View details</Button>
                </div>
              </Specimen>
              <div className="grid gap-6 md:grid-cols-2">
                <Specimen label="Sizes" canvas>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button size="xs">Extra small</Button>
                    <Button size="sm">Small</Button>
                    <Button>Default</Button>
                    <Button size="lg">Large</Button>
                    <Button size="icon-sm" variant="outline" aria-label="Add">
                      <PlusIcon />
                    </Button>
                    <Button size="icon" variant="outline" aria-label="Search">
                      <SearchIcon />
                    </Button>
                  </div>
                </Specimen>
                <Specimen label="States" canvas>
                  <div className="flex flex-wrap items-center gap-3">
                    <LoadingButtonDemo />
                    <Button disabled>Disabled</Button>
                    <Button variant="outline" nativeButton={false} render={<Link href="/" />}>
                      As a link
                      <ArrowRightIcon />
                    </Button>
                  </div>
                </Specimen>
              </div>
            </DesignSection>

            <DesignSection
              id="badges"
              title="Badges & status"
              description="Badges label things. StatusPill is the one way a coupon status is ever shown: the label is always written out, so color is never the only signal."
            >
              <Specimen label="Badge" canvas>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>Neutral</Badge>
                  <Badge variant="solid">Solid</Badge>
                  <Badge variant="outline">Outline</Badge>
                  <Badge variant="brand">
                    <GiftIcon />
                    15% off
                  </Badge>
                  <Badge variant="success">
                    <BadgeCheckIcon />
                    Verified class
                  </Badge>
                  <Badge variant="info">Online</Badge>
                  <Badge variant="progress">Tier 2</Badge>
                  <Badge variant="warning">Expires soon</Badge>
                  <Badge variant="danger">Disputed</Badge>
                  <Badge size="sm" variant="brand">
                    New
                  </Badge>
                </div>
              </Specimen>
              <Specimen label="StatusPill · every coupon status" canvas>
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap gap-2">
                    {COUPON_STATUSES.map((status) => (
                      <StatusPill key={status} status={status} />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {COUPON_STATUSES.map((status) => (
                      <StatusPill key={status} status={status} size="sm" />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <StatusPill status="ADMITTED" pulse /> Pulse marks the one item waiting on you.
                  </div>
                </div>
              </Specimen>
            </DesignSection>

            <DesignSection
              id="stepper"
              title="Stepper"
              description="The coupon journey shared by student, class and admin views. Off-path outcomes stop the journey where they happened. Connectors animate only when a step completes."
            >
              <Specimen label="Coupon journey · interactive">
                <JourneyDemo />
              </Specimen>
              <div className="grid gap-6 md:grid-cols-2">
                <Specimen label="Vertical">
                  <Stepper
                    orientation="vertical"
                    aria-label="Class onboarding"
                    steps={ONBOARDING_STEPS}
                    current={2}
                  />
                </Specimen>
                <Specimen label="Halted">
                  <Stepper
                    orientation="vertical"
                    aria-label="Class onboarding"
                    steps={ONBOARDING_STEPS}
                    current={1}
                    halted={{
                      label: "Fee increase rejected",
                      description: "Above the 10% limit without a reason",
                    }}
                  />
                </Specimen>
              </div>
            </DesignSection>

            <DesignSection
              id="cards"
              title="Cards"
              description="Default for content, elevated to lift one card above its neighbours, interactive for anything clickable, muted for secondary panels."
            >
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm font-medium text-muted-foreground">
                      Commission this month
                    </CardTitle>
                    <CardAction>
                      <Badge variant="success">
                        <TrendingUpIcon />
                        <span className="sr-only">Up </span>
                        12%
                      </Badge>
                    </CardAction>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    <p className="font-display text-title font-medium tabular-nums">
                      {formatINR(12450000)}
                    </p>
                    <p className="text-muted-foreground">From 18 admissions marked fee paid.</p>
                  </CardContent>
                </Card>

                <Card variant="interactive" className="relative">
                  <CardHeader>
                    <CardTitle>
                      <a
                        href="#cards"
                        className="outline-hidden after:absolute after:inset-0 after:content-['']"
                      >
                        Vidya Academy
                      </a>
                    </CardTitle>
                    <CardDescription className="flex items-center gap-1">
                      <MapPinIcon className="size-3.5" aria-hidden />
                      Kothrud, Pune
                    </CardDescription>
                    <CardAction>
                      <Badge variant="brand">15% off</Badge>
                    </CardAction>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-1">
                    <p className="flex items-baseline gap-2 tabular-nums">
                      <span className="text-lg font-semibold">
                        <span className="sr-only">Your fee </span>
                        {formatINR(15725000)}
                      </span>
                      <s className="text-sm text-muted-foreground">
                        <span className="sr-only">instead of </span>
                        {formatINR(18500000)}
                      </s>
                    </p>
                    <p className="text-xs text-muted-foreground">JEE Main · 2-year course</p>
                  </CardContent>
                </Card>

                <Card variant="elevated">
                  <CardHeader>
                    <CardTitle className="font-mono text-sm tracking-wide">
                      CR-7KQ4M-9XT2B
                    </CardTitle>
                    <CardDescription>Ishaan Reddy · Foundation, Class 9</CardDescription>
                    <CardAction>
                      <StatusPill status="APPLIED" />
                    </CardAction>
                  </CardHeader>
                  <CardContent className="text-muted-foreground">
                    Verified at the desk on 5 Nov. Confirm admission when the student enrolls.
                  </CardContent>
                  <CardFooter className="justify-end">
                    <Button variant="ghost" size="sm">
                      Reject
                    </Button>
                    <Button size="sm">Mark as admitted</Button>
                  </CardFooter>
                </Card>

                <Card variant="muted" size="sm" className="md:col-span-2 xl:col-span-3">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <UsersIcon className="size-4 text-muted-foreground" aria-hidden />
                      Referral progress
                    </CardTitle>
                    <CardDescription>
                      3 of 10 friends have paid their fee. Next perk unlocks at 5.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div
                      role="progressbar"
                      aria-label="Referral progress"
                      aria-valuemin={0}
                      aria-valuemax={10}
                      aria-valuenow={3}
                      className="h-2 overflow-hidden rounded-full bg-background ring-1 ring-border ring-inset"
                    >
                      <div className="h-full w-[30%] rounded-full bg-brand" />
                    </div>
                  </CardContent>
                </Card>
              </div>
            </DesignSection>

            <DesignSection
              id="table"
              title="Data table"
              description="Sorting, search and pagination on TanStack Table. Numbers right-align. Loading keeps the layout steady, and an empty search is distinct from an empty table."
            >
              <TableDemo />
            </DesignSection>

            <DesignSection
              id="empty"
              title="Empty states"
              description="Say why the view is empty and offer the next step."
            >
              <div className="grid gap-5 lg:grid-cols-3">
                <EmptyState
                  variant="dashed"
                  icon={TicketIcon}
                  title="No coupons yet"
                  description="Find a partner class and generate your first coupon to lock in a lower fee."
                  action={<Button variant="brand">Browse classes</Button>}
                />
                <EmptyState
                  variant="muted"
                  icon={BadgeCheckIcon}
                  title="You’re all caught up"
                  description="No admissions are waiting on your class right now."
                />
                <EmptyState
                  variant="dashed"
                  icon={GiftIcon}
                  title="No referrals yet"
                  description="Share your link. You earn ₹1,000 when a friend pays their fee."
                  action={<Button variant="outline">Copy referral link</Button>}
                />
              </div>
            </DesignSection>

            <DesignSection
              id="skeleton"
              title="Loading"
              description="Skeletons mirror the final layout so nothing jumps when data arrives. Screen readers hear a single “Loading” instead of empty shapes."
            >
              <div className="grid gap-5 md:grid-cols-2">
                <LoadingRegion label="Loading class">
                  <Card>
                    <CardHeader>
                      <Skeleton className="h-4 w-1/3" />
                      <Skeleton className="h-3.5 w-1/2" />
                    </CardHeader>
                    <CardContent className="flex flex-col gap-5">
                      <SkeletonText lines={3} />
                      <div className="flex gap-2">
                        <Skeleton className="h-10 w-32 rounded-lg" />
                        <Skeleton className="h-10 w-24 rounded-lg" />
                      </div>
                    </CardContent>
                  </Card>
                </LoadingRegion>
                <LoadingRegion label="Loading admissions">
                  <Card size="sm">
                    <CardContent className="flex flex-col divide-y divide-border/70">
                      {Array.from({ length: 4 }, (_, index) => (
                        <div
                          key={index}
                          className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <Skeleton className="size-9 rounded-full" />
                          <div className="flex flex-1 flex-col gap-1.5">
                            <Skeleton className="h-3.5 w-2/5" />
                            <Skeleton className="h-3 w-1/4" />
                          </div>
                          <Skeleton className="h-6 w-20 rounded-full" />
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </LoadingRegion>
              </div>
            </DesignSection>

            <DesignSection
              id="toast"
              title="Toasts"
              description="Brief confirmations and recoverable errors. Errors say what to do next; undo beats a confirmation dialog for reversible actions."
            >
              <Specimen label="Trigger a toast" canvas>
                <ToastDemo />
              </Specimen>
            </DesignSection>

            <DesignSection
              id="motion"
              title="Motion"
              description="Motion confirms that something changed and never loops for decoration. Everything respects the reduced-motion setting."
            >
              <Specimen label="Tokens">
                <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                  {MOTION_TOKENS.map(([name, value, usage]) => (
                    <div key={name} className="flex flex-col gap-0.5">
                      <dt className="flex items-baseline gap-2">
                        <code className="font-mono text-sm font-medium">{name}</code>
                        <span className="font-mono text-xs text-muted-foreground">{value}</span>
                      </dt>
                      <dd className="text-sm text-muted-foreground">{usage}</dd>
                    </div>
                  ))}
                </dl>
              </Specimen>
            </DesignSection>
          </div>
        </div>
      </main>
    </>
  )
}
