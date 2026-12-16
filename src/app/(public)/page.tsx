import {
  ArrowRightIcon,
  GiftIcon,
  SchoolIcon,
  SearchIcon,
  TicketIcon,
  WalletIcon,
} from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"

import { ClassCard } from "@/components/catalog/class-card"
import { Faq, type FaqItem, faqJsonLd } from "@/components/marketing/faq"
import { HeroGraphic, type HeroSample } from "@/components/marketing/hero-graphic"
import { SavingsCounter } from "@/components/marketing/savings-counter"
import { JsonLd } from "@/components/seo/json-ld"
import { Button } from "@/components/ui/button"
import { siteConfig } from "@/config/site"
import { clientEnv } from "@/env/client"
import { catalogHref, SEARCH_MAX_LENGTH } from "@/lib/catalog"
import { formatINR, formatPercentFromBps } from "@/lib/format"
import { REFERRAL_REWARD_LIMIT, REFERRAL_REWARD_PAISE, REWARD_HOLD_DAYS } from "@/lib/referrals"
import { getCatalogSummary, getSavingsStats, searchClasses } from "@/server/queries/catalog"

export const metadata: Metadata = {
  title: { absolute: `${siteConfig.name}: discounted coupons for coaching classes in Pune` },
  description:
    "Compare verified coaching classes in Pune for JEE, NEET, MHT-CET, CA, UPSC and more. Get a free single-use coupon and pay the class a lower fee.",
  alternates: { canonical: "/" },
}

const POPULAR_EXAMS = [
  { slug: "jee", label: "JEE" },
  { slug: "neet", label: "NEET" },
  { slug: "mht-cet", label: "MHT-CET" },
  { slug: "foundation", label: "Foundation" },
  { slug: "ca", label: "CA" },
  { slug: "mpsc", label: "MPSC" },
] as const

/** Used when the catalog is empty (fresh database), so the hero still renders. */
const FALLBACK_SAMPLE: HeroSample = {
  className: "Partner class",
  locality: "Pune",
  courseTitle: "JEE Main + MHT-CET, two years",
  baseFeePaise: 1_85_000_00,
  discountBps: 1500,
  discountPaise: 27_750_00,
  finalFeePaise: 1_57_250_00,
  validityDays: 14,
}

function percentRange(minBps: number, maxBps: number) {
  return minBps === maxBps
    ? formatPercentFromBps(maxBps)
    : `${formatPercentFromBps(minBps).replace("%", "")}–${formatPercentFromBps(maxBps)}`
}

function faqItems(summary: Awaited<ReturnType<typeof getCatalogSummary>>): FaqItem[] {
  const validity =
    summary.minValidityDays === summary.maxValidityDays
      ? `${summary.maxValidityDays} days`
      : `between ${summary.minValidityDays} and ${summary.maxValidityDays} days`
  return [
    {
      question: "How does a ClassRefer coupon work?",
      answer:
        "Pick a partner class and a course, then get your coupon. It's a single-use code that locks the discounted fee you saw. Show the code and a photo ID at the class's front desk. The class verifies it, confirms your admission, and you pay them the lower fee directly.",
    },
    {
      question: "Do I pay ClassRefer anything?",
      answer:
        "No. ClassRefer is free for students and never collects fees. Partner classes pay us a commission when an admission made with a coupon is completed.",
    },
    {
      question: "How big is the discount?",
      answer: `Each class sets its own ClassRefer discount, currently ${percentRange(summary.minDiscountBps, summary.maxDiscountBps)} off the course fee. Every class page shows the fee before and after the discount, so you know the exact amount before you visit.`,
    },
    {
      question: "How long is a coupon valid?",
      answer: `It depends on the class: ${validity} from the day you get it. The class page shows the validity. If a coupon runs out before you use it, you can get a new one for the same course.`,
    },
    {
      question: "Can I get coupons for more than one class?",
      answer:
        "Yes. You can hold one open coupon per course, at as many classes as you like, so you can visit a few before you decide.",
    },
    {
      question: "What if the class raises its fee after I get a coupon?",
      answer:
        "Your coupon locks the fee on the day you get it. If the class changes its fee later, your coupon still shows, and the class honours, the price you were given.",
    },
    {
      question: "How do referral rewards work?",
      answer: `Share your referral code with friends. When a friend signs up with it and pays their fee at a partner class, you earn ${formatINR(REFERRAL_REWARD_PAISE)} in your ClassRefer wallet, up to ${REFERRAL_REWARD_LIMIT} rewards. Each reward is held for ${REWARD_HOLD_DAYS} days, then it can be paid out to your UPI ID.`,
    },
    {
      question: "Are the classes checked?",
      answer:
        "Yes. The ClassRefer team reviews every class before it's listed: its address, contact details, courses and fees. Listed classes carry a verified mark.",
    },
  ]
}

export default async function HomePage() {
  const [summary, savings, featured] = await Promise.all([
    getCatalogSummary(),
    getSavingsStats(),
    searchClasses({}, { pageSize: 3 }),
  ])

  const top = featured.classes.toSorted((a, b) => b.discountBps - a.discountBps)[0]
  const sample: HeroSample = top
    ? {
        className: top.name,
        locality: top.locality,
        courseTitle: top.course.title,
        baseFeePaise: top.course.baseFeePaise,
        discountBps: top.discountBps,
        discountPaise: top.course.discountPaise,
        finalFeePaise: top.course.finalFeePaise,
        validityDays: top.couponValidityDays,
      }
    : FALLBACK_SAMPLE
  const faq = faqItems(summary)
  const siteUrl = clientEnv.NEXT_PUBLIC_APP_URL

  return (
    <>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            name: siteConfig.name,
            url: siteUrl,
            logo: `${siteUrl}/icon.svg`,
            description: siteConfig.description,
            areaServed: { "@type": "City", name: "Pune" },
          },
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: siteConfig.name,
            url: siteUrl,
            potentialAction: {
              "@type": "SearchAction",
              target: {
                "@type": "EntryPoint",
                urlTemplate: `${siteUrl}/classes?q={search_term_string}`,
              },
              "query-input": "required name=search_term_string",
            },
          },
          faqJsonLd(faq),
        ]}
      />

      {/* ---------------------------------------------------------------- Hero */}
      {/* overflow-x-clip: the graphic's glow may spill past the screen edge, not widen the page. */}
      <div className="overflow-x-clip">
        <section className="page-container grid items-center gap-12 pt-14 pb-20 sm:pt-20 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-8 lg:pt-24">
          <div className="max-w-2xl">
            <p className="animate-in text-eyebrow font-medium text-brand-ink uppercase duration-700 fill-mode-both fade-in">
              {summary.classes} verified classes · Pune
            </p>
            {/* No entrance animation on the headline or intro: they are the largest paint
              on the page, and fading them in would delay it. */}
            <h1 className="mt-5 font-display text-display font-medium text-balance">
              Top coaching classes,{" "}
              <em className="text-brand-ink">
                for up to {formatPercentFromBps(summary.maxDiscountBps)} less.
              </em>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground">
              Get a free coupon for JEE, NEET, MHT-CET, CA, UPSC and more. Show it at the front desk
              and pay the class a lower fee. You never pay us anything.
            </p>

            <form
              action="/classes"
              method="get"
              role="search"
              className="mt-9 flex max-w-xl animate-in flex-col gap-2 rounded-2xl border border-border bg-card p-2 shadow-md delay-200 duration-700 ease-out-quint fill-mode-both fade-in slide-in-from-bottom-3 sm:flex-row"
            >
              <label htmlFor="hero-search" className="sr-only">
                Search classes
              </label>
              <div className="relative flex-1">
                <SearchIcon
                  className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <input
                  id="hero-search"
                  name="q"
                  type="search"
                  maxLength={SEARCH_MAX_LENGTH}
                  placeholder="Search a class, course or area"
                  className="h-11 w-full rounded-xl bg-transparent pr-3 pl-10 text-base outline-hidden placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring md:text-sm"
                />
              </div>
              <Button type="submit" size="lg" variant="brand">
                Find classes
              </Button>
            </form>

            <div className="mt-5 flex animate-in flex-wrap items-center gap-2 delay-300 duration-700 fill-mode-both fade-in">
              <span className="text-meta text-muted-foreground">Popular:</span>
              {POPULAR_EXAMS.map((exam) => (
                <Link
                  key={exam.slug}
                  href={catalogHref({ exam: exam.slug }) as Route}
                  className="rounded-full border border-border bg-card px-3 py-1 text-meta font-medium outline-hidden transition-colors hover:border-foreground/20 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {exam.label}
                </Link>
              ))}
            </div>
          </div>
          <HeroGraphic sample={sample} className="lg:mr-0" />
        </section>
      </div>

      {/* ------------------------------------------------------- How it works */}
      <section
        id="how-it-works"
        aria-labelledby="how-it-works-title"
        className="border-y border-border bg-sidebar py-20"
      >
        <div className="page-container">
          <div className="max-w-2xl">
            <p className="text-eyebrow font-medium text-brand-ink uppercase">How it works</p>
            <h2
              id="how-it-works-title"
              className="mt-3 font-display text-title font-medium text-balance"
            >
              Three steps to a lower fee
            </h2>
          </div>
          <ol className="mt-12 grid gap-4 md:grid-cols-3">
            {[
              {
                icon: SchoolIcon,
                title: "Pick a class and course",
                body: "Compare verified Pune classes by exam, area, mode and budget. Every course shows its fee before and after the discount.",
              },
              {
                icon: TicketIcon,
                title: "Get your coupon",
                body: `A single-use code that locks the discounted fee. It stays valid for ${summary.minValidityDays === summary.maxValidityDays ? summary.maxValidityDays : `${summary.minValidityDays} to ${summary.maxValidityDays}`} days, depending on the class.`,
              },
              {
                icon: WalletIcon,
                title: "Show it, pay less",
                body: "The front desk checks your code and ID, then admits you. You pay the class directly, at the coupon price.",
              },
            ].map(({ icon: Icon, title, body }, index) => (
              <li
                key={title}
                className="relative reveal rounded-xl border border-border bg-card p-6 shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="grid size-10 place-items-center rounded-lg bg-brand/12 text-brand-ink">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span
                    className="font-mono text-xs text-muted-foreground tabular-nums"
                    aria-hidden
                  >
                    0{index + 1}
                  </span>
                </div>
                <h3 className="mt-5 text-base font-semibold tracking-tight">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ---------------------------------------------------- Savings counter */}
      <section
        aria-label="Money saved by students"
        className="page-container grid items-end gap-10 py-20 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
      >
        <SavingsCounter initial={savings} classes={summary.classes} />
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
          {[
            {
              value: `Up to ${formatPercentFromBps(summary.maxDiscountBps)}`,
              label: "off the course fee",
            },
            { value: String(summary.courses), label: "courses open for coupons" },
            { value: "₹0", label: "paid to ClassRefer by students" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="flex items-baseline gap-3 border-l-2 border-brand/40 pl-4"
            >
              <span className="font-display text-2xl font-semibold tracking-tight tabular-nums">
                {stat.value}
              </span>
              <span className="text-sm text-muted-foreground">{stat.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* --------------------------------------------------- Featured classes */}
      {featured.classes.length > 0 ? (
        <section aria-labelledby="featured-title" className="page-container py-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-eyebrow font-medium text-brand-ink uppercase">
                Popular with students
              </p>
              <h2
                id="featured-title"
                className="mt-3 font-display text-title font-medium text-balance"
              >
                Featured classes
              </h2>
            </div>
            <Button variant="outline" nativeButton={false} render={<Link href="/classes" />}>
              Browse all {summary.classes} classes
              <ArrowRightIcon aria-hidden />
            </Button>
          </div>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {featured.classes.map((item) => (
              <li key={item.slug} className="flex">
                <ClassCard data={item} className="w-full" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* --------------------------------------------------- Referral teaser */}
      <section id="refer" aria-labelledby="refer-title" className="page-container py-20">
        <div className="relative isolate grid items-center gap-10 overflow-hidden rounded-3xl border border-brand/25 bg-brand/8 p-8 sm:p-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div
            aria-hidden
            className="absolute -top-24 -right-24 -z-10 size-80 rounded-full bg-brand/20 blur-3xl dark:bg-brand/12"
          />
          <div>
            <p className="flex items-center gap-2 text-eyebrow font-medium text-brand-ink uppercase">
              <GiftIcon className="size-4" aria-hidden />
              Refer a friend
            </p>
            <h2 id="refer-title" className="mt-3 font-display text-title font-medium text-balance">
              Bring a friend, earn {formatINR(REFERRAL_REWARD_PAISE)}.
            </h2>
            <p className="mt-4 max-w-lg leading-relaxed text-pretty text-muted-foreground">
              Every student gets a personal referral code. When a friend signs up with it and pays
              their fee at a partner class, {formatINR(REFERRAL_REWARD_PAISE)} lands in your
              ClassRefer wallet. Earn up to {REFERRAL_REWARD_LIMIT} rewards.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button
                size="lg"
                variant="brand"
                nativeButton={false}
                render={<Link href="/signup" prefetch={false} />}
              >
                Get your referral code
              </Button>
              <Button
                size="lg"
                variant="ghost"
                nativeButton={false}
                render={<Link href={"/#faq" as Route} />}
              >
                How rewards work
              </Button>
            </div>
          </div>
          <div
            aria-hidden
            className="mx-auto w-full max-w-sm rotate-2 rounded-2xl border border-border bg-card p-6 shadow-xl"
          >
            <p className="text-eyebrow font-medium text-muted-foreground uppercase">Your code</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-[0.16em]">AARAV7K2Q</p>
            <div className="mt-6 grid grid-cols-5 gap-1.5">
              {Array.from({ length: REFERRAL_REWARD_LIMIT }, (_, index) => (
                <span
                  key={index}
                  className={`h-2 rounded-full ${index < 3 ? "bg-brand" : "bg-muted"}`}
                />
              ))}
            </div>
            <p className="mt-3 flex justify-between text-meta text-muted-foreground">
              <span>3 of {REFERRAL_REWARD_LIMIT} rewards</span>
              <span className="font-medium text-foreground tabular-nums">
                {formatINR(3 * REFERRAL_REWARD_PAISE)}
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- FAQ */}
      <section
        id="faq"
        aria-labelledby="faq-title"
        className="page-container grid gap-10 py-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]"
      >
        <div className="max-w-md">
          <p className="text-eyebrow font-medium text-brand-ink uppercase">Questions</p>
          <h2 id="faq-title" className="mt-3 font-display text-title font-medium text-balance">
            Good to know before you visit
          </h2>
          <p className="mt-4 leading-relaxed text-muted-foreground">
            How coupons, discounts and referral rewards work, in plain words.
          </p>
        </div>
        <Faq items={faq} />
      </section>

      {/* ---------------------------------------------------------- Final CTA */}
      <section className="page-container pt-20">
        <div className="flex flex-col items-start justify-between gap-6 rounded-3xl bg-primary px-8 py-10 text-primary-foreground sm:flex-row sm:items-center sm:px-12">
          <div>
            <h2 className="font-display text-heading font-medium text-balance">
              Find your class and pay less for it.
            </h2>
            <p className="mt-2 text-primary-foreground/75">
              {summary.classes} verified classes, {summary.courses} courses, one coupon each.
            </p>
          </div>
          <Button size="lg" variant="brand" nativeButton={false} render={<Link href="/classes" />}>
            Browse classes
            <ArrowRightIcon aria-hidden />
          </Button>
        </div>
      </section>
    </>
  )
}
