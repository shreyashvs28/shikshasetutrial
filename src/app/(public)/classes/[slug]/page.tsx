import {
  BadgeCheckIcon,
  CalendarIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  MapPinIcon,
  PhoneIcon,
  TicketIcon,
  UsersIcon,
} from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { CouponCta } from "@/components/catalog/coupon-cta"
import {
  CourseSelectionProvider,
  type SelectableCourse,
  SelectCourseButton,
} from "@/components/catalog/course-selection"
import { FeeCalculator } from "@/components/catalog/fee-calculator"
import { JsonLd } from "@/components/seo/json-ld"
import { clientEnv } from "@/env/client"
import { catalogHref, examLabel, modeLabel, streamForExam } from "@/lib/catalog"
import { formatDate, formatINR, formatPercentFromBps } from "@/lib/format"
import { getCatalogViewer } from "@/server/auth/viewer"
import { getPublicClass, listPublicClasses, type PublicClass } from "@/server/queries/catalog"

export async function generateStaticParams() {
  const classes = await listPublicClasses()
  // Cache Components needs at least one entry; an empty catalog renders the 404.
  return classes.length > 0 ? classes.map(({ slug }) => ({ slug })) : [{ slug: "none" }]
}

export async function generateMetadata({
  params,
}: PageProps<"/classes/[slug]">): Promise<Metadata> {
  const { slug } = await params
  const partner = await getPublicClass(slug)
  if (!partner) return { title: "Class not found", robots: { index: false } }

  const fees = partner.courses.map((course) => course.finalFeePaise)
  const exams = [...new Set(partner.courses.map((course) => examLabel(course.examTrack)))]
  const title = `${partner.name}, ${partner.locality}: ${formatPercentFromBps(partner.discountBps)} off with a coupon`
  const description = `${exams.join(", ")} coaching at ${partner.name}, ${partner.locality}, ${partner.city}. ${partner.courses.length} course${partner.courses.length === 1 ? "" : "s"} from ${formatINR(Math.min(...fees))} after the ClassRefer discount. Get a free coupon and pay the class directly.`
  return {
    title,
    description,
    alternates: { canonical: `/classes/${partner.slug}` },
    openGraph: { title, description, url: `/classes/${partner.slug}`, type: "website" },
  }
}

/**
 * The class lookup happens outside any Suspense boundary on purpose: listed classes
 * are prerendered, and an unknown or unlisted slug answers with a real 404 before
 * any HTML is streamed (no client-side fallback). The lookup is cached, so a class
 * approved after the build renders once and is cached from then on. Because of that
 * blocking lookup, navigations here are allowed to wait (`instant = false`).
 */
export const instant = false

export default async function ClassPage({ params }: PageProps<"/classes/[slug]">) {
  const { slug } = await params
  const partner = await getPublicClass(slug)
  if (!partner) notFound()
  return <ClassDetail partner={partner} />
}

const COURSE_MODE_SCHEMA = { CLASSROOM: "Onsite", ONLINE: "Online", HYBRID: "Blended" } as const

function classJsonLd(partner: PublicClass, siteUrl: string) {
  const url = `${siteUrl}/classes/${partner.slug}`
  const organization = {
    "@type": "EducationalOrganization",
    "@id": `${url}#organization`,
    name: partner.name,
    description: partner.description ?? partner.tagline ?? undefined,
    url,
    ...(partner.website ? { sameAs: [partner.website] } : {}),
    telephone: partner.phone,
    ...(partner.establishedYear ? { foundingDate: String(partner.establishedYear) } : {}),
    address: {
      "@type": "PostalAddress",
      streetAddress: partner.addressLine,
      addressLocality: `${partner.locality}, ${partner.city}`,
      postalCode: partner.pincode,
      addressRegion: "Maharashtra",
      addressCountry: "IN",
    },
  }
  return [
    { "@context": "https://schema.org", ...organization },
    ...partner.courses.map((course) => ({
      "@context": "https://schema.org",
      "@type": "Course",
      name: course.title,
      description: course.description ?? `${examLabel(course.examTrack)} course at ${partner.name}`,
      provider: {
        "@id": `${url}#organization`,
        "@type": "EducationalOrganization",
        name: partner.name,
      },
      offers: {
        "@type": "Offer",
        category: "Paid",
        price: (course.finalFeePaise / 100).toFixed(0),
        priceCurrency: "INR",
        url: `${url}?course=${course.slug}`,
      },
      hasCourseInstance: {
        "@type": "CourseInstance",
        courseMode: COURSE_MODE_SCHEMA[course.mode],
        courseWorkload: `P${course.durationMonths}M`,
        ...(course.batchStartsOn
          ? { startDate: course.batchStartsOn.toISOString().slice(0, 10) }
          : {}),
      },
    })),
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Classes", item: `${siteUrl}/classes` },
        { "@type": "ListItem", position: 2, name: partner.name, item: url },
      ],
    },
  ]
}

/** The coupon button for this visitor. Streams in after the static page. */
async function ViewerCouponCta({ partner }: { partner: PublicClass }) {
  const viewer = await getCatalogViewer(partner.courses.map((course) => course.id))
  return (
    <CouponCta
      classSlug={partner.slug}
      partnerName={partner.name}
      discountBps={partner.discountBps}
      viewer={viewer}
    />
  )
}

function ClassDetail({ partner }: { partner: PublicClass }) {
  const siteUrl = clientEnv.NEXT_PUBLIC_APP_URL
  const selectable: SelectableCourse[] = partner.courses.map((course) => ({
    id: course.id,
    slug: course.slug,
    title: course.title,
    examLabel: examLabel(course.examTrack),
    modeLabel: modeLabel(course.mode),
    durationMonths: course.durationMonths,
    baseFeePaise: course.baseFeePaise,
    discountPaise: course.discountPaise,
    finalFeePaise: course.finalFeePaise,
  }))
  const address = [
    partner.addressLine,
    partner.locality,
    `${partner.city} ${partner.pincode}`,
  ].join(", ")
  // The stream most of the class's courses belong to, for the breadcrumb.
  const streamCounts = new Map<string, number>()
  for (const course of partner.courses) {
    const stream = streamForExam(course.examTrack)?.slug
    if (stream) streamCounts.set(stream, (streamCounts.get(stream) ?? 0) + 1)
  }
  const mainStreamSlug = [...streamCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const mainStream = partner.courses
    .map((course) => streamForExam(course.examTrack))
    .find((stream) => stream?.slug === mainStreamSlug)

  return (
    <div className="page-container pt-8 sm:pt-10">
      <JsonLd data={classJsonLd(partner, siteUrl)} />

      <nav aria-label="Breadcrumb" className="text-meta text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-1">
          <li>
            <Link
              href="/classes"
              className="rounded-sm outline-hidden hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              Classes
            </Link>
          </li>
          {mainStream ? (
            <li className="flex items-center gap-1">
              <ChevronRightIcon className="size-3.5" aria-hidden />
              <Link
                href={catalogHref({ stream: mainStream.slug }) as Route}
                className="rounded-sm outline-hidden hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                {mainStream.label}
              </Link>
            </li>
          ) : null}
          <li className="flex items-center gap-1">
            <ChevronRightIcon className="size-3.5" aria-hidden />
            <span aria-current="page" className="text-foreground">
              {partner.name}
            </span>
          </li>
        </ol>
      </nav>

      <header className="mt-6 flex flex-wrap items-start justify-between gap-6">
        <div className="max-w-3xl">
          <h1 className="font-display text-title font-medium text-balance">{partner.name}</h1>
          {partner.tagline ? (
            <p className="mt-3 text-lg text-pretty text-muted-foreground">{partner.tagline}</p>
          ) : null}
          <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
            <li className="flex items-center gap-1.5">
              <MapPinIcon className="size-4" aria-hidden />
              {partner.locality}, {partner.city}
            </li>
            {partner.verifiedAt ? (
              <li className="flex items-center gap-1.5 text-success">
                <BadgeCheckIcon className="size-4" aria-hidden />
                Verified by ClassRefer
              </li>
            ) : null}
            {partner.establishedYear ? (
              <li className="flex items-center gap-1.5">
                <CalendarIcon className="size-4" aria-hidden />
                Since {partner.establishedYear}
              </li>
            ) : null}
            {partner.admissions > 0 ? (
              <li className="flex items-center gap-1.5">
                <UsersIcon className="size-4" aria-hidden />
                {partner.admissions} admitted via ClassRefer
              </li>
            ) : null}
          </ul>
        </div>
        <div className="rounded-2xl border border-brand/30 bg-brand/8 px-5 py-4 text-center">
          <p className="font-display text-3xl font-semibold tracking-tight text-brand-ink">
            {formatPercentFromBps(partner.discountBps)} off
          </p>
          <p className="mt-0.5 text-meta text-muted-foreground">every course, with a coupon</p>
        </div>
      </header>

      <CourseSelectionProvider courses={selectable}>
        <div className="mt-10 grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-12">
          {/* First in the DOM so it's near the top on phones; second column on desktop. */}
          <aside
            aria-label="Fee and coupon"
            className="lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1"
          >
            <FeeCalculator
              discountBps={partner.discountBps}
              validityDays={partner.couponValidityDays}
            >
              <Suspense
                fallback={
                  <CouponCta
                    classSlug={partner.slug}
                    partnerName={partner.name}
                    discountBps={partner.discountBps}
                    viewer={{ kind: "guest" }}
                  />
                }
              >
                <ViewerCouponCta partner={partner} />
              </Suspense>
            </FeeCalculator>
          </aside>

          <div className="grid min-w-0 gap-12 lg:col-start-1 lg:row-start-1">
            <section aria-labelledby="courses-title">
              <h2 id="courses-title" className="font-display text-heading font-medium">
                Courses and fees
              </h2>
              <ul className="mt-5 grid gap-3">
                {partner.courses.map((course) => (
                  <li
                    key={course.id}
                    className="rounded-xl border border-border bg-card p-5 shadow-xs"
                  >
                    {/* Fees in their own column from sm up, so they never wrap under the text. */}
                    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-8">
                      <div className="min-w-0">
                        <h3 className="font-semibold tracking-tight text-balance">
                          {course.title}
                        </h3>
                        <p className="mt-1 text-meta text-muted-foreground">
                          {examLabel(course.examTrack)} · {modeLabel(course.mode)} ·{" "}
                          {course.durationMonths} months
                          {course.batchStartsOn
                            ? ` · ${course.batchStarted ? "batch started" : "next batch"} ${formatDate(course.batchStartsOn)}`
                            : ""}
                        </p>
                        {course.description ? (
                          <p className="mt-3 text-sm leading-relaxed text-pretty text-muted-foreground">
                            {course.description}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex items-end justify-between gap-4 sm:flex-col sm:items-end sm:justify-start">
                        <div className="sm:text-right">
                          <p className="text-meta text-muted-foreground tabular-nums line-through decoration-muted-foreground/60">
                            <span className="sr-only">Course fee </span>
                            {formatINR(course.baseFeePaise)}
                          </p>
                          <p className="font-display text-xl font-semibold tabular-nums">
                            <span className="sr-only">With a coupon </span>
                            {formatINR(course.finalFeePaise)}
                          </p>
                          <p className="text-meta font-medium text-success tabular-nums">
                            Save {formatINR(course.discountPaise)}
                          </p>
                        </div>
                        <SelectCourseButton slug={course.slug} title={course.title} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            {partner.description ? (
              <section aria-labelledby="about-title">
                <h2 id="about-title" className="font-display text-heading font-medium">
                  About {partner.name}
                </h2>
                <p className="mt-4 max-w-prose leading-relaxed text-pretty text-muted-foreground">
                  {partner.description}
                </p>
                {partner.savedPaise > 0 ? (
                  <p className="mt-4 text-sm text-muted-foreground">
                    Students have saved{" "}
                    <strong className="font-semibold text-foreground">
                      {formatINR(partner.savedPaise)}
                    </strong>{" "}
                    here with ClassRefer coupons so far.
                  </p>
                ) : null}
              </section>
            ) : null}

            <section aria-labelledby="visit-title" className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h2
                  id="visit-title"
                  className="font-heading text-base leading-snug font-semibold tracking-tight"
                >
                  Visit the class
                </h2>
                <div className="mt-4 grid gap-3 text-sm">
                  <p className="flex gap-2.5">
                    <MapPinIcon
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${partner.name}, ${address}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      {address}
                      <span className="sr-only"> (opens Google Maps)</span>
                    </a>
                  </p>
                  <p className="flex gap-2.5">
                    <PhoneIcon
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                    <a
                      href={`tel:${partner.phone.replace(/\s/g, "")}`}
                      className="underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      {partner.phone}
                    </a>
                  </p>
                  {partner.website ? (
                    <p className="flex gap-2.5">
                      <ExternalLinkIcon
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                      <a
                        href={partner.website}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="truncate underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {partner.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                      </a>
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h2 className="flex items-center gap-2 font-heading text-base leading-snug font-semibold tracking-tight">
                  <TicketIcon className="size-4 text-brand-ink" aria-hidden />
                  Using your coupon here
                </h2>
                <ol className="mt-4 grid list-decimal gap-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                  <li>Get your coupon above. It’s valid for {partner.couponValidityDays} days.</li>
                  <li>Show the code and a photo ID at the {partner.locality} front desk.</li>
                  <li>Pay {partner.name} the coupon fee once they admit you.</li>
                </ol>
              </div>
            </section>
          </div>
        </div>
      </CourseSelectionProvider>
    </div>
  )
}
