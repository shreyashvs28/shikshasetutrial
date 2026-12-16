"use client"

import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  metaHelper,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
  type SortingState,
} from "@tanstack/react-table"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  SearchIcon,
  SearchXIcon,
  type LucideIcon,
} from "lucide-react"
import { type ReactNode } from "react"

import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"

export type DataTableColumnMeta = {
  /** Right-align numbers and money so digits line up. */
  align?: "start" | "end"
  headerClassName?: string
  cellClassName?: string
}

/** Features every DataTable supports: sorting, a global search, and client pagination. */
export const dataTableFeatures = tableFeatures({
  columnMeta: metaHelper<DataTableColumnMeta>(),
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  rowPaginationFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    basic: sortFn_basic,
    datetime: sortFn_datetime,
    text: sortFn_text,
  },
  filterFns: { includesString: filterFn_includesString },
})

export type DataTableFeatures = typeof dataTableFeatures

/** Typed column helper bound to the DataTable feature set. Define columns at module scope. */
export function createDataTableColumnHelper<TData extends RowData>() {
  return createColumnHelper<DataTableFeatures, TData>()
}

type DataTableProps<TData extends RowData> = {
  // Columns carry heterogeneous value types; `any` here is the documented TanStack pattern.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<DataTableFeatures, TData, any>[]
  data: TData[]
  /** Describes the table for screen readers, e.g. "Admissions this month". */
  caption: string
  getRowId?: (row: TData) => string
  initialSorting?: SortingState
  pageSize?: number
  searchable?: boolean
  searchPlaceholder?: string
  /** Extra controls placed beside the search field (filters, actions). */
  toolbar?: ReactNode
  loading?: boolean
  /** Shown when there is no data at all (as opposed to no search matches). */
  empty?: { icon?: LucideIcon; title: string; description?: ReactNode; action?: ReactNode }
  className?: string
}

const SKELETON_WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-5/12"]

function SortIndicator({ direction }: { direction: false | "asc" | "desc" }) {
  if (direction === "asc") return <ArrowUpIcon className="size-3.5 text-foreground" aria-hidden />
  if (direction === "desc")
    return <ArrowDownIcon className="size-3.5 text-foreground" aria-hidden />
  return <ChevronsUpDownIcon className="size-3.5 opacity-60" aria-hidden />
}

function DataTable<TData extends RowData>({
  columns,
  data,
  caption,
  getRowId,
  initialSorting = [],
  pageSize = 10,
  searchable = false,
  searchPlaceholder = "Search",
  toolbar,
  loading = false,
  empty,
  className,
}: DataTableProps<TData>) {
  const table = useTable({
    features: dataTableFeatures,
    columns,
    data,
    getRowId,
    globalFilterFn: "includesString",
    initialState: {
      sorting: initialSorting,
      pagination: { pageIndex: 0, pageSize },
      globalFilter: "",
    },
  })

  const query = String(table.state.globalFilter ?? "")
  const rows = table.getRowModel().rows
  const total = table.getRowCount()
  const { pageIndex } = table.state.pagination
  const pageCount = table.getPageCount()
  const firstRow = total === 0 ? 0 : pageIndex * pageSize + 1
  const lastRow = Math.min((pageIndex + 1) * pageSize, total)
  const columnCount = table.getAllLeafColumns().length

  return (
    <div data-slot="data-table" className={cn("flex flex-col gap-3", className)}>
      {searchable || toolbar ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {searchable ? (
            <div className="relative w-full sm:max-w-xs">
              <SearchIcon
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label={`Search ${caption}`}
                placeholder={searchPlaceholder}
                value={query}
                onChange={(event) => table.setGlobalFilter(event.target.value)}
                disabled={loading}
                className="pl-9"
              />
            </div>
          ) : null}
          {toolbar ? <div className="flex flex-wrap items-center gap-2">{toolbar}</div> : null}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <Table aria-busy={loading || undefined}>
          <TableCaption className="sr-only">{caption}</TableCaption>
          <TableHeader className="bg-muted/35">
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => {
                  const meta = header.column.columnDef.meta
                  const canSort = header.column.getCanSort()
                  const direction = header.column.getIsSorted()
                  return (
                    <TableHead
                      key={header.id}
                      scope="col"
                      aria-sort={
                        direction === "asc"
                          ? "ascending"
                          : direction === "desc"
                            ? "descending"
                            : canSort
                              ? "none"
                              : undefined
                      }
                      className={cn(meta?.align === "end" && "text-right", meta?.headerClassName)}
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          disabled={loading}
                          className={cn(
                            "-mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 outline-hidden transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                            meta?.align === "end" && "flex-row-reverse",
                          )}
                        >
                          <table.FlexRender header={header} />
                          <SortIndicator direction={direction} />
                        </button>
                      ) : (
                        <table.FlexRender header={header} />
                      )}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>

          <TableBody>
            {loading ? (
              Array.from({ length: Math.min(pageSize, 5) }, (_, rowIndex) => (
                <TableRow key={`skeleton-${rowIndex}`} className="hover:bg-transparent">
                  {table.getAllLeafColumns().map((column, columnIndex) => (
                    <TableCell key={column.id}>
                      <Skeleton
                        className={cn(
                          "h-4",
                          SKELETON_WIDTHS[(rowIndex + columnIndex) % SKELETON_WIDTHS.length],
                          column.columnDef.meta?.align === "end" && "ml-auto",
                        )}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : rows.length > 0 ? (
              rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getAllCells().map((cell) => {
                    const meta = cell.column.columnDef.meta
                    return (
                      <TableCell
                        key={cell.id}
                        className={cn(meta?.align === "end" && "text-right", meta?.cellClassName)}
                      >
                        <table.FlexRender cell={cell} />
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columnCount} className="h-auto whitespace-normal">
                  {data.length > 0 ? (
                    <EmptyState
                      size="sm"
                      icon={SearchXIcon}
                      title="No matches"
                      description={
                        <>Nothing matches “{query}”. Check the spelling or try a shorter search.</>
                      }
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => table.setGlobalFilter("")}
                        >
                          Clear search
                        </Button>
                      }
                    />
                  ) : (
                    <EmptyState
                      size="sm"
                      icon={empty?.icon}
                      title={empty?.title ?? "Nothing here yet"}
                      description={empty?.description}
                      action={empty?.action}
                    />
                  )}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>

        <div className="flex flex-col gap-2 border-t border-border/70 px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p aria-live="polite">
            {loading ? (
              <span>Loading…</span>
            ) : total === 0 ? (
              "No results"
            ) : (
              <>
                Showing <span className="font-medium text-foreground">{firstRow}</span>–
                <span className="font-medium text-foreground">{lastRow}</span> of{" "}
                <span className="font-medium text-foreground">{total}</span>
              </>
            )}
          </p>
          {pageCount > 1 && !loading ? (
            <nav aria-label="Pagination" className="flex items-center gap-2">
              <span className="tabular-nums">
                Page {pageIndex + 1} of {pageCount}
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
                aria-label="Previous page"
              >
                <ChevronLeftIcon />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
                aria-label="Next page"
              >
                <ChevronRightIcon />
              </Button>
            </nav>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export { DataTable }
