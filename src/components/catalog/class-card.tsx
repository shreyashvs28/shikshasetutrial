import { ArrowRightIcon, BadgeCheckIcon, MapPinIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"

import { NAV_FORWARD } from "@/components/motion/transitions"
import { examLabel, modeLabel } from "@/lib/catalog"
import { formatINR, formatPercentFromBps } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { ClassCard as ClassCardData } from "@/server/queries/catalog"

export function classPagePath(slug: string, courseSlug?: string): Route {
  return (
    courseSlug
      ? `/classes/${slug}?${new URLSearchParams({ course: courseSlug })}`
      : `/classes/${slug}`
  ) as Route
}

/**
 * One partner class in a list. Shows one course (the cheapest that matches the
 * filters) with its fee before and after the ClassRefer discount. The whole card
 * is one link; the heading carries the accessible name.
 */
export function ClassCard({
  data,
  headingLevel: Heading = "h3",
  className,
}: {
  data: ClassCardData
  headingLevel?: "h2" | "h3"
  className?: string
}) {
  const { course } = data
  const more = data.matchingCourses - 1

  return (
    <article
      className={cn(
        "group relative flex flex-col rounded-xl border border-border bg-card shadow-xs",
        "transition-[translate,box-shadow,border-color] duration-200 ease-out-quint hover:-translate-y-0.5 hover:border-foreground/15 hover:shadow-lg",
        "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3 p-5 pb-4">
        <div className="min-w-0">
          <Heading className="text-base leading-snug font-semibold tracking-tight">
            <Link
              href={classPagePath(data.slug, course.slug)}
              transitionTypes={NAV_FORWARD}
              className="outline-hidden after:absolute after:inset-0 after:rounded-xl"
            >
              {data.name}
            </Link>
          </Heading>
          <p className="mt-1 flex items-center gap-1 text-meta text-muted-foreground">
            <MapPinIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">
              {data.locality}, {data.city}
            </span>
            {data.verified ? (
              <span
                className="ml-1 inline-flex items-center gap-0.5 text-success"
                title="Verified by ClassRefer"
              >
                <BadgeCheckIcon className="size-3.5" aria-hidden />
                <span className="sr-only">Verified</span>
              </span>
            ) : null}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-brand/12 px-2.5 py-1 text-xs font-semibold text-brand-ink ring-1 ring-brand/25 ring-inset">
          {formatPercentFromBps(data.discountBps)} off
        </span>
      </div>

      <div className="mx-5 rounded-lg bg-muted/60 p-3.5">
        <p className="line-clamp-2 text-sm leading-snug font-medium">{course.title}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {examLabel(course.examTrack)} · {modeLabel(course.mode)} · {course.durationMonths} months
        </p>
      </div>

      <dl className="grid grid-cols-[auto_1fr] items-end gap-x-4 gap-y-1 px-5 pt-4 pb-5">
        <dt className="sr-only">Course fee</dt>
        <dd className="text-meta text-muted-foreground tabular-nums line-through decoration-muted-foreground/60">
          {formatINR(course.baseFeePaise)}
        </dd>
        <dt className="sr-only">Discount</dt>
        <dd className="justify-self-end text-meta font-medium text-success tabular-nums">
          Save {formatINR(course.discountPaise)}
        </dd>
        <dt className="sr-only">You pay with a coupon</dt>
        <dd className="col-span-2 font-display text-2xl font-semibold tracking-tight tabular-nums">
          {formatINR(course.finalFeePaise)}
          <span className="ml-1.5 font-sans text-xs font-normal tracking-normal text-muted-foreground">
            with coupon
          </span>
        </dd>
      </dl>

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-border/70 px-5 py-3.5 text-meta text-muted-foreground">
        <span>
          {more > 0 ? `+${more} more matching course${more === 1 ? "" : "s"}` : "1 matching course"}
          {data.admissions > 0 ? ` · ${data.admissions} admitted via ClassRefer` : ""}
        </span>
        <ArrowRightIcon
          className="size-4 shrink-0 text-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </div>
    </article>
  )
}
