import * as React from "react"

import { TableScroll } from "@/components/ui/table-scroll"
import { cn } from "@/lib/utils"

/**
 * `mobile="stack"` turns each row into a small card on phones: the `primary` cell becomes
 * the row's heading and every cell with a `label` shows as "label … value" (see
 * globals.css). The default, `scroll`, keeps the table and scrolls it sideways.
 */
function Table({
  className,
  mobile = "scroll",
  ...props
}: React.ComponentProps<"table"> & { mobile?: "scroll" | "stack" }) {
  return (
    <TableScroll>
      <table
        data-slot="table"
        data-mobile={mobile}
        className={cn("w-full caption-bottom text-sm tabular-nums", className)}
        {...props}
      />
    </TableScroll>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b [&_tr]:hover:bg-transparent", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn("border-t bg-muted/40 font-medium [&>tr]:last:border-b-0", className)}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b border-border/70 transition-colors hover:bg-muted/45 data-[state=selected]:bg-muted",
        className,
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-4 text-left align-middle text-xs font-medium whitespace-nowrap text-muted-foreground [&:has([role=checkbox])]:pr-0",
        className,
      )}
      {...props}
    />
  )
}

function TableCell({
  className,
  label,
  primary,
  ...props
}: React.ComponentProps<"td"> & {
  /** In a `mobile="stack"` table, the column name shown beside the value on phones. */
  label?: string
  /** In a `mobile="stack"` table, the cell shown first, as the row's heading, on phones. */
  primary?: boolean
}) {
  return (
    <td
      data-slot="table-cell"
      data-label={label}
      data-primary={primary || undefined}
      className={cn(
        "h-14 px-4 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0",
        className,
      )}
      {...props}
    />
  )
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow }
