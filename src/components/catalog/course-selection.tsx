"use client"

import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useState,
  useSyncExternalStore,
} from "react"

export type SelectableCourse = {
  id: string
  slug: string
  title: string
  examLabel: string
  modeLabel: string
  durationMonths: number
  baseFeePaise: number
  discountPaise: number
  finalFeePaise: number
}

type CourseSelectionValue = {
  courses: SelectableCourse[]
  /** The course the visitor picked on this page, if any. */
  chosen: string | null
  select: (slug: string, options?: { scroll?: boolean }) => void
}

const CourseSelectionContext = createContext<CourseSelectionValue | null>(null)

export const CALCULATOR_ID = "fee-calculator"

function subscribeToHistory(onChange: () => void) {
  window.addEventListener("popstate", onChange)
  return () => window.removeEventListener("popstate", onChange)
}

function readCourseParam() {
  return new URLSearchParams(window.location.search).get("course")
}

/**
 * The course the fee calculator and the coupon button are about: the one picked on
 * the page, else ?course= from the address bar, else the first course.
 *
 * Each caller reads the address bar itself (useSyncExternalStore with a null server
 * snapshot). Parts of the page hydrate at different times (the coupon button streams
 * in later), and this way each part first renders exactly what the server sent, then
 * switches to the linked course.
 */
export function useCourseSelection() {
  const value = use(CourseSelectionContext)
  if (!value) throw new Error("useCourseSelection must be used inside <CourseSelectionProvider>")
  const courseInUrl = useSyncExternalStore(subscribeToHistory, readCourseParam, () => null)
  const slug = value.chosen ?? courseInUrl
  const selected = value.courses.find((course) => course.slug === slug) ?? value.courses[0]!
  return { courses: value.courses, selected, select: value.select }
}

/** Keeps the chosen course in the URL (?course=slug) without a navigation, so the page stays static. */
export function CourseSelectionProvider({
  courses,
  children,
}: {
  courses: SelectableCourse[]
  children: ReactNode
}) {
  const [chosen, setChosen] = useState<string | null>(null)

  const select = useCallback((slug: string, options: { scroll?: boolean } = {}) => {
    setChosen(slug)
    const url = new URL(window.location.href)
    url.searchParams.set("course", slug)
    window.history.replaceState(window.history.state, "", url)
    if (options.scroll) {
      const target = document.getElementById(CALCULATOR_ID)
      target?.scrollIntoView({ behavior: "smooth", block: "start" })
      target?.focus({ preventScroll: true })
    }
  }, [])

  return (
    <CourseSelectionContext value={{ courses, chosen, select }}>{children}</CourseSelectionContext>
  )
}

/** "Calculate my fee" on a course row: selects it and moves to the calculator. */
export function SelectCourseButton({ slug, title }: { slug: string; title: string }) {
  const { selected, select } = useCourseSelection()
  const isSelected = selected.slug === slug
  return (
    <button
      type="button"
      onClick={() => select(slug, { scroll: true })}
      data-selected={isSelected || undefined}
      className="inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-meta font-medium shadow-xs outline-hidden transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring data-selected:border-brand/50 data-selected:bg-brand/10 data-selected:text-brand-ink"
    >
      {isSelected ? "In the calculator" : "Calculate my fee"}
      <span className="sr-only"> for {title}</span>
    </button>
  )
}
