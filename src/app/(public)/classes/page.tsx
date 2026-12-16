import { ArrowLeftIcon, ArrowRightIcon, SearchXIcon, XIcon } from "lucide-react"
import type { Metadata, Route } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { ClassCard } from "@/components/catalog/class-card"
import {
  CatalogFilterBar,
  CatalogProvider,
  CatalogResultsFrame,
  CatalogSort,
} from "@/components/catalog/catalog-controls"
import { JsonLd } from "@/components/seo/json-ld"
import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { clientEnv } from "@/env/client"
import {
  BUDGETS,
  CATALOG_PAGE_SIZE,
  canonicalCatalogFilters,
  catalogHref,
  type CatalogFilters,
  catalogTitle,
  examBySlug,
  MODES,
  parseCatalogParams,
  streamBySlug,
} from "@/lib/catalog"
import { type SearchParams } from "@/lib/search-params"
import { type CatalogLocation, getCatalogLocations, searchClasses } from "@/server/queries/catalog"

function cityName(locations: CatalogLocation[], filters: CatalogFilters) {
  return locations.find((location) => location.slug === filters.city)
}

/** "Pune", "Kothrud, Pune", or Pune when it's the only city listed. */
function placeName(locations: CatalogLocation[], filters: CatalogFilters): string | undefined {
  const city = cityName(locations, filters) ?? (locations.length === 1 ? locations[0] : undefined)
  if (!city) return undefined
  const area = filters.area ? city.areas.find((item) => item.slug === filters.area) : undefined
  return area ? `${area.name}, ${city.city}` : city.city
}

export async function generateMetadata({ searchParams }: PageProps<"/classes">): Promise<Metadata> {
  const filters = parseCatalogParams(await searchParams)
  const locations = await getCatalogLocations()
  const title = catalogTitle(filters, placeName(locations, filters))
  return {
    title: filters.q ? `“${filters.q}”: ${title}` : title,
    description: `${title} with ClassRefer discount coupons. Compare fees before and after the discount, then get a free single-use coupon.`,
    alternates: { canonical: catalogHref(canonicalCatalogFilters(filters)) },
    // Search result pages are useful to people, not to search engines.
    ...(filters.q ? { robots: { index: false, follow: true } } : {}),
  }
}

export default function ClassesPage({ searchParams }: PageProps<"/classes">) {
  return (
    <div className="page-container pt-10 pb-8 sm:pt-14">
      <Suspense fallback={<CatalogSkeleton />}>
        <Catalog searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

function CatalogSkeleton() {
  return (
    <LoadingRegion label="Loading classes" className="grid gap-8">
      <div className="grid gap-3">
        <Skeleton className="h-10 w-80 max-w-full" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      <Skeleton className="h-[8.5rem] rounded-2xl max-md:h-16" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-80 rounded-xl" />
        ))}
      </div>
    </LoadingRegion>
  )
}

/** Removable chips for the filters in use. Plain links: they work without JavaScript. */
function ActiveFilters({
  filters,
  locations,
}: {
  filters: CatalogFilters
  locations: CatalogLocation[]
}) {
  const chips: { label: string; without: CatalogFilters }[] = []
  const rest = { ...filters, page: undefined }
  if (filters.q) chips.push({ label: `“${filters.q}”`, without: { ...rest, q: undefined } })
  if (filters.stream)
    chips.push({
      label: streamBySlug(filters.stream)!.label,
      without: { ...rest, stream: undefined, exam: undefined },
    })
  if (filters.exam)
    chips.push({ label: examBySlug(filters.exam)!.label, without: { ...rest, exam: undefined } })
  if (filters.budget) {
    chips.push({
      label: BUDGETS.find((b) => b.slug === filters.budget)!.label,
      without: { ...rest, budget: undefined },
    })
  }
  if (filters.city) {
    chips.push({
      label: placeName(locations, filters) ?? filters.city,
      without: { ...rest, city: undefined, area: undefined },
    })
  }
  if (filters.mode)
    chips.push({
      label: MODES.find((m) => m.slug === filters.mode)!.label,
      without: { ...rest, mode: undefined },
    })
  if (chips.length === 0) return null

  return (
    <ul aria-label="Filters in use" className="flex flex-wrap items-center gap-2">
      {chips.map((chip) => (
        <li key={chip.label}>
          <Link
            href={catalogHref(chip.without) as Route}
            scroll={false}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card pr-2.5 pl-3 text-meta font-medium outline-hidden transition-colors hover:border-foreground/20 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          >
            {chip.label}
            <XIcon className="size-3.5 text-muted-foreground" aria-hidden />
            <span className="sr-only">(remove filter)</span>
          </Link>
        </li>
      ))}
      {chips.length > 1 ? (
        <li>
          <Link
            href={catalogHref({ sort: filters.sort }) as Route}
            scroll={false}
            className="rounded-sm px-1 text-meta font-medium text-brand-ink underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            Clear all
          </Link>
        </li>
      ) : null}
    </ul>
  )
}

function Pagination({
  filters,
  page,
  pageCount,
}: {
  filters: CatalogFilters
  page: number
  pageCount: number
}) {
  if (pageCount <= 1) return null
  const linkClass =
    "inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-medium outline-hidden hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
  return (
    <nav aria-label="Pages" className="mt-10 flex items-center justify-between gap-4">
      {page > 1 ? (
        <Link
          href={catalogHref({ ...filters, page: page - 1 }) as Route}
          rel="prev"
          className={linkClass}
        >
          <ArrowLeftIcon className="size-4" aria-hidden />
          Previous
        </Link>
      ) : (
        <span />
      )}
      <p className="text-sm text-muted-foreground">
        Page {Math.min(page, pageCount)} of {pageCount}
      </p>
      {page < pageCount ? (
        <Link
          href={catalogHref({ ...filters, page: page + 1 }) as Route}
          rel="next"
          className={linkClass}
        >
          Next
          <ArrowRightIcon className="size-4" aria-hidden />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  )
}

async function Catalog({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const filters = parseCatalogParams(await searchParams)
  const [locations, results] = await Promise.all([getCatalogLocations(), searchClasses(filters)])
  const place = placeName(locations, filters)
  const title = catalogTitle(filters, place)
  const siteUrl = clientEnv.NEXT_PUBLIC_APP_URL
  const firstIndex = (results.page - 1) * CATALOG_PAGE_SIZE + 1

  return (
    <CatalogProvider filters={filters}>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: title,
          numberOfItems: results.total,
          itemListElement: results.classes.map((item, index) => ({
            "@type": "ListItem",
            position: firstIndex + index,
            url: `${siteUrl}/classes/${item.slug}`,
            name: item.name,
          })),
        }}
      />
      <div className="grid gap-8">
        <header className="max-w-3xl">
          <h1 className="font-display text-title font-medium text-balance">{title}</h1>
          <p className="mt-3 text-pretty text-muted-foreground">
            Every fee below is the class’s current fee, with the ClassRefer discount you get with a
            coupon.
          </p>
        </header>

        <CatalogFilterBar locations={locations} />

        <CatalogResultsFrame>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <p role="status" className="text-sm font-medium">
                {results.total === 0
                  ? "No classes found"
                  : `${results.total} class${results.total === 1 ? "" : "es"}`}
              </p>
              <ActiveFilters filters={filters} locations={locations} />
            </div>
            {results.total > 1 ? <CatalogSort /> : null}
          </div>

          {results.classes.length === 0 ? (
            <EmptyState
              className="mt-6"
              variant="dashed"
              icon={SearchXIcon}
              title={results.total > 0 ? "This page is empty" : "No classes match all of these"}
              description={
                results.total > 0
                  ? "There are fewer results than that. Go back to the first page."
                  : "Try fewer filters, a bigger budget, or a different spelling."
              }
              action={
                <Button
                  variant="outline"
                  nativeButton={false}
                  render={
                    <Link
                      href={
                        (results.total > 0
                          ? catalogHref({ ...filters, page: 1 })
                          : "/classes") as Route
                      }
                    />
                  }
                >
                  {results.total > 0 ? "First page" : "Show all classes"}
                </Button>
              }
            />
          ) : (
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {results.classes.map((item) => (
                <li key={item.slug} className="flex">
                  <ClassCard data={item} headingLevel="h2" className="w-full" />
                </li>
              ))}
            </ul>
          )}

          <Pagination filters={filters} page={results.page} pageCount={results.pageCount} />
        </CatalogResultsFrame>
      </div>
    </CatalogProvider>
  )
}
