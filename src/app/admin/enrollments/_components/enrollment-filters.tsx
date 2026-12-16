"use client"

import { SearchIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useId, useRef, useTransition } from "react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Spinner } from "@/components/ui/spinner"
import {
  ENROLLMENT_SEARCH_MAX,
  type EnrollmentFilters as Filters,
  enrollmentsHref,
} from "@/lib/admin-enrollments"
import { COUPON_STATUS_META, COUPON_STATUSES } from "@/lib/coupon-status"

const SEARCH_DEBOUNCE_MS = 350

/**
 * Filters for the admin enrollments table. Everything lives in the URL. Typing replaces
 * the history entry; picking a filter adds one. Without JavaScript the form is a GET.
 */
export function EnrollmentFilters({
  filters,
  classes,
  courses,
}: {
  filters: Filters
  classes: { id: string; name: string }[]
  courses: { id: string; title: string; isActive: boolean }[]
}) {
  const router = useRouter()
  const [navigating, startNavigation] = useTransition()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const ids = {
    q: useId(),
    status: useId(),
    partner: useId(),
    course: useId(),
    from: useId(),
    to: useId(),
  }

  useEffect(() => () => clearTimeout(timer.current), [])

  function go(next: Partial<Filters>, mode: "push" | "replace" = "push") {
    const href = enrollmentsHref({ ...filters, ...next, page: 1 })
    startNavigation(() => (mode === "push" ? router.push(href) : router.replace(href)))
  }

  return (
    <form
      action="/admin/enrollments"
      method="get"
      role="search"
      onSubmit={(event) => {
        event.preventDefault()
        clearTimeout(timer.current)
        const q = String(new FormData(event.currentTarget).get("q") ?? "").trim()
        go({ q: q || undefined }, "replace")
      }}
      className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]"
    >
      <div className="grid gap-1.5 md:col-span-2 xl:col-span-1">
        <Label htmlFor={ids.q} className="text-meta text-muted-foreground">
          Search
        </Label>
        <div className="relative">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={ids.q}
            name="q"
            type="search"
            defaultValue={filters.q ?? ""}
            maxLength={ENROLLMENT_SEARCH_MAX}
            placeholder="Coupon code, phone, name or email"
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
        <Label htmlFor={ids.status} className="text-meta text-muted-foreground">
          Status
        </Label>
        <NativeSelect
          id={ids.status}
          name="status"
          defaultValue={filters.status ?? ""}
          onChange={(event) =>
            go({ status: (event.target.value || undefined) as Filters["status"] })
          }
        >
          <option value="">Any status</option>
          {COUPON_STATUSES.map((status) => (
            <option key={status} value={status}>
              {COUPON_STATUS_META[status].label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={ids.partner} className="text-meta text-muted-foreground">
          Class
        </Label>
        <NativeSelect
          id={ids.partner}
          name="class"
          defaultValue={filters.partner ?? ""}
          onChange={(event) => go({ partner: event.target.value || undefined, course: undefined })}
        >
          <option value="">All classes</option>
          {classes.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={ids.course} className="text-meta text-muted-foreground">
          Course
        </Label>
        <NativeSelect
          id={ids.course}
          name="course"
          defaultValue={filters.course ?? ""}
          disabled={!filters.partner}
          onChange={(event) => go({ course: event.target.value || undefined })}
        >
          <option value="">{filters.partner ? "All courses" : "Choose a class first"}</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
              {course.isActive ? "" : " (closed)"}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid grid-cols-2 gap-3 md:col-span-2 xl:col-span-4 xl:max-w-md">
        <div className="grid gap-1.5">
          <Label htmlFor={ids.from} className="text-meta text-muted-foreground">
            Issued from
          </Label>
          <Input
            id={ids.from}
            name="from"
            type="date"
            defaultValue={filters.from ?? ""}
            onChange={(event) => go({ from: event.target.value || undefined })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={ids.to} className="text-meta text-muted-foreground">
            Issued to
          </Label>
          <Input
            id={ids.to}
            name="to"
            type="date"
            defaultValue={filters.to ?? ""}
            onChange={(event) => go({ to: event.target.value || undefined })}
          />
        </div>
      </div>
      <noscript>
        <button type="submit" className="underline">
          Apply filters
        </button>
      </noscript>
    </form>
  )
}
