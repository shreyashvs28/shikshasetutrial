"use client"

import { SearchIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useId, useRef, useTransition } from "react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Spinner } from "@/components/ui/spinner"
import { LEAD_SEARCH_MAX, type LeadFilters as Filters, leadsHref } from "@/lib/class-leads"

const SEARCH_DEBOUNCE_MS = 350

/**
 * Search (coupon code, phone or name) and course filter for the lead inbox. Both live
 * in the URL. Typing replaces the history entry; picking a course adds one. Without
 * JavaScript the form submits as a normal GET.
 */
export function LeadFilters({
  filters,
  courses,
}: {
  filters: Filters
  courses: { id: string; title: string; isActive: boolean }[]
}) {
  const router = useRouter()
  const [navigating, startNavigation] = useTransition()
  const searchId = useId()
  const courseId = useId()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  function go(next: Partial<Filters>, mode: "push" | "replace") {
    const href = leadsHref({ ...filters, ...next, page: 1 })
    startNavigation(() => (mode === "push" ? router.push(href) : router.replace(href)))
  }

  return (
    <form
      action="/class"
      method="get"
      role="search"
      onSubmit={(event) => {
        event.preventDefault()
        clearTimeout(timer.current)
        const q = String(new FormData(event.currentTarget).get("q") ?? "").trim()
        go({ q: q || undefined }, "replace")
      }}
      className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]"
    >
      {filters.tab !== "needs" ? <input type="hidden" name="tab" value={filters.tab} /> : null}
      <div className="grid gap-1.5">
        <Label htmlFor={searchId} className="sr-only">
          Search leads
        </Label>
        <div className="relative">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={searchId}
            name="q"
            type="search"
            defaultValue={filters.q ?? ""}
            maxLength={LEAD_SEARCH_MAX}
            placeholder="Search by coupon code, phone or name"
            autoComplete="off"
            onChange={(event) => {
              const q = event.target.value.trim()
              clearTimeout(timer.current)
              timer.current = setTimeout(
                () => go({ q: q || undefined }, "replace"),
                SEARCH_DEBOUNCE_MS,
              )
            }}
            className="pr-9 pl-9"
          />
          {navigating ? (
            <span className="absolute inset-y-0 right-3 grid place-items-center text-muted-foreground">
              <Spinner />
              <span className="sr-only">Updating</span>
            </span>
          ) : null}
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={courseId} className="sr-only">
          Course
        </Label>
        <NativeSelect
          id={courseId}
          name="course"
          defaultValue={filters.course ?? ""}
          onChange={(event) => go({ course: event.target.value || undefined }, "push")}
        >
          <option value="">All courses</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
              {course.isActive ? "" : " (closed)"}
            </option>
          ))}
        </NativeSelect>
      </div>
      <noscript>
        <button type="submit" className="underline">
          Search
        </button>
      </noscript>
    </form>
  )
}
