"use client"

import { SearchIcon, SlidersHorizontalIcon, XIcon } from "lucide-react"
import type { Route } from "next"
import { useRouter } from "next/navigation"
import {
  createContext,
  type FormEvent,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react"

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Spinner } from "@/components/ui/spinner"
import {
  activeFilterCount,
  BUDGETS,
  catalogHref,
  type CatalogFilters,
  EXAMS,
  examBySlug,
  locationValue,
  MODES,
  SEARCH_MAX_LENGTH,
  SORTS,
  STREAMS,
  streamBySlug,
  streamForExam,
} from "@/lib/catalog"
import { cn } from "@/lib/utils"
import type { CatalogLocation } from "@/server/queries/catalog"

// -----------------------------------------------------------------------------
// Shared state: one transition for every control, so results dim while loading
// -----------------------------------------------------------------------------

type CatalogContextValue = {
  filters: CatalogFilters
  pending: boolean
  /**
   * Changes the URL and re-renders the results. Picking a filter adds a history entry
   * (Back undoes it); typing in the search box replaces the entry instead.
   */
  update: (changes: Partial<CatalogFilters>, options?: { replace?: boolean }) => void
}

const CatalogContext = createContext<CatalogContextValue | null>(null)

function useCatalog() {
  const value = use(CatalogContext)
  if (!value) throw new Error("Catalog controls must be inside <CatalogProvider>")
  return value
}

export function CatalogProvider({
  filters,
  children,
}: {
  filters: CatalogFilters
  children: ReactNode
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  const update = useCallback(
    (changes: Partial<CatalogFilters>, options: { replace?: boolean } = {}) => {
      // Any change other than paging starts again from page 1.
      const next = { ...filters, ...changes, page: "page" in changes ? changes.page : undefined }
      const href = catalogHref(next) as Route
      startTransition(() => {
        if (options.replace) router.replace(href, { scroll: false })
        else router.push(href, { scroll: false })
      })
    },
    [filters, router],
  )

  return <CatalogContext value={{ filters, pending, update }}>{children}</CatalogContext>
}

/** Dims the results and marks them busy while new ones load. */
export function CatalogResultsFrame({ children }: { children: ReactNode }) {
  const { pending } = useCatalog()
  return (
    <div
      aria-busy={pending}
      className={cn("transition-opacity duration-200", pending && "opacity-55")}
    >
      {children}
    </div>
  )
}

const noopSubscribe = () => () => {}
const useHydrated = () =>
  useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  )

// -----------------------------------------------------------------------------
// Filter bar
// -----------------------------------------------------------------------------

function SelectField({
  label,
  name,
  value,
  onChange,
  children,
}: {
  label: string
  name: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  const id = useId()
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={id} className="text-meta text-muted-foreground">
        {label}
      </Label>
      <NativeSelect
        id={id}
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </NativeSelect>
    </div>
  )
}

/**
 * Search and filters. Every change updates the URL, so results are shareable and
 * the back button works. Without JavaScript it is a plain GET form with an Apply
 * button.
 */
export function CatalogFilterBar({ locations }: { locations: CatalogLocation[] }) {
  const { filters, pending, update } = useCatalog()
  const hydrated = useHydrated()
  const [query, setQuery] = useState(filters.q ?? "")
  const [panelOpen, setPanelOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const panelId = useId()
  const searchId = useId()

  // Follow outside changes (a "clear" link, back button) unless the user is typing.
  useEffect(() => {
    if (document.activeElement !== searchRef.current) setQuery(filters.q ?? "")
  }, [filters.q])

  // Debounced search-as-you-type.
  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === (filters.q ?? "")) return
    const timer = setTimeout(() => update({ q: trimmed || undefined }, { replace: true }), 400)
    return () => clearTimeout(timer)
  }, [query, filters.q, update])

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    update({ q: query.trim() || undefined })
    setPanelOpen(false)
  }

  const stream =
    filters.stream ?? (filters.exam ? streamForExam(examBySlug(filters.exam)!.id)?.slug : undefined)
  const examOptions = stream
    ? EXAMS.filter((exam) => (streamBySlug(stream)!.exams as readonly string[]).includes(exam.id))
    : null
  const count = activeFilterCount(filters)

  const selects = (
    <>
      <SelectField
        label="Course"
        name="stream"
        value={stream ?? ""}
        onChange={(value) => {
          const nextStream = value || undefined
          const keepExam =
            nextStream && filters.exam
              ? (streamBySlug(nextStream)!.exams as readonly string[]).includes(
                  examBySlug(filters.exam)!.id,
                )
              : false
          update({
            stream: nextStream as CatalogFilters["stream"],
            exam: keepExam ? filters.exam : undefined,
          })
        }}
      >
        <option value="">All courses</option>
        {STREAMS.map((item) => (
          <option key={item.slug} value={item.slug}>
            {item.label}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Exam"
        name="exam"
        value={filters.exam ?? ""}
        onChange={(value) => update({ exam: (value || undefined) as CatalogFilters["exam"] })}
      >
        <option value="">
          {stream ? `Any ${streamBySlug(stream)!.label.toLowerCase()} exam` : "Any exam"}
        </option>
        {examOptions
          ? examOptions.map((exam) => (
              <option key={exam.slug} value={exam.slug}>
                {exam.label}
              </option>
            ))
          : STREAMS.map((group) => (
              <optgroup key={group.slug} label={group.label}>
                {EXAMS.filter((exam) => (group.exams as readonly string[]).includes(exam.id)).map(
                  (exam) => (
                    <option key={exam.slug} value={exam.slug}>
                      {exam.label}
                    </option>
                  ),
                )}
              </optgroup>
            ))}
      </SelectField>
      <SelectField
        label="Budget"
        name="budget"
        value={filters.budget ?? ""}
        onChange={(value) => update({ budget: (value || undefined) as CatalogFilters["budget"] })}
      >
        <option value="">Any budget</option>
        {BUDGETS.map((budget) => (
          <option key={budget.slug} value={budget.slug}>
            {budget.label}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Location"
        name="location"
        value={locationValue(filters)}
        onChange={(value) => {
          const [city, area] = value.split(".")
          update({ city: city || undefined, area: area || undefined })
        }}
      >
        <option value="">Anywhere</option>
        {locations.map((location) => (
          <optgroup key={location.slug} label={location.city}>
            <option value={location.slug}>All of {location.city}</option>
            {location.areas.map((area) => (
              <option key={area.slug} value={`${location.slug}.${area.slug}`}>
                {area.name}
              </option>
            ))}
          </optgroup>
        ))}
      </SelectField>
      <SelectField
        label="Mode"
        name="mode"
        value={filters.mode ?? ""}
        onChange={(value) => update({ mode: (value || undefined) as CatalogFilters["mode"] })}
      >
        <option value="">Any mode</option>
        {MODES.map((mode) => (
          <option key={mode.slug} value={mode.slug}>
            {mode.label}
          </option>
        ))}
      </SelectField>
    </>
  )

  return (
    <form
      action="/classes"
      method="get"
      role="search"
      aria-label="Search and filter classes"
      onSubmit={onSubmit}
      className="rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-4"
    >
      <div className="flex gap-2">
        <div className="relative flex-1">
          <label htmlFor={searchId} className="sr-only">
            Search classes, courses or areas
          </label>
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            ref={searchRef}
            id={searchId}
            name="q"
            type="search"
            value={query}
            maxLength={SEARCH_MAX_LENGTH}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Class, course or area"
            className="h-10 w-full rounded-lg border border-input bg-background pr-9 pl-9 text-base shadow-xs outline-hidden placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring md:text-sm dark:bg-input/20"
          />
          <span className="absolute top-1/2 right-3 -translate-y-1/2">
            {pending ? <Spinner className="size-4 text-muted-foreground" /> : null}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          className="md:hidden"
          aria-expanded={panelOpen}
          aria-controls={panelId}
          onClick={() => setPanelOpen((open) => !open)}
        >
          <SlidersHorizontalIcon aria-hidden />
          Filters
          {count > 0 ? (
            <span className="grid size-5 place-items-center rounded-full bg-brand text-xs font-semibold text-brand-foreground">
              {count}
            </span>
          ) : null}
        </Button>
        {/* Without JavaScript the form needs a button; with it, every change applies itself. */}
        {hydrated ? null : (
          <Button type="submit" className="hidden md:inline-flex">
            Apply
          </Button>
        )}
      </div>

      <div
        id={panelId}
        // Collapsed behind the Filters button on small screens (closed on first paint, so
        // nothing jumps when the page hydrates); always visible from md up.
        className={cn(
          "mt-3 grid-cols-2 gap-3 md:grid md:grid-cols-5",
          panelOpen ? "grid" : "hidden",
        )}
      >
        {selects}
        <div className="col-span-2 flex gap-2 md:hidden">
          <Button type="submit" className="flex-1">
            Show results
          </Button>
          {count > 0 ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                update({
                  stream: undefined,
                  exam: undefined,
                  budget: undefined,
                  city: undefined,
                  area: undefined,
                  mode: undefined,
                })
                setPanelOpen(false)
              }}
            >
              <XIcon aria-hidden />
              Clear
            </Button>
          ) : null}
        </div>
      </div>
      {/* Keep the chosen sort when the no-JS form is submitted. */}
      {filters.sort ? <input type="hidden" name="sort" value={filters.sort} /> : null}
    </form>
  )
}

/** "Sort by" control above the results. */
export function CatalogSort() {
  const { filters, update } = useCatalog()
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="text-meta whitespace-nowrap text-muted-foreground">
        Sort by
      </Label>
      <NativeSelect
        id={id}
        value={filters.sort ?? "recommended"}
        onChange={(event) =>
          update({
            sort:
              event.target.value === "recommended"
                ? undefined
                : (event.target.value as CatalogFilters["sort"]),
          })
        }
        className="h-9 w-44"
      >
        {SORTS.map((sort) => (
          <option key={sort.slug} value={sort.slug}>
            {sort.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}
