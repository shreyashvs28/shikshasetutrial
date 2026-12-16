"use client"

import { useSyncExternalStore } from "react"
import { Bar, CartesianGrid, ComposedChart, Legend, Line, Tooltip, XAxis, YAxis } from "recharts"

import { Skeleton } from "@/components/ui/skeleton"

export type TrendPoint = {
  /** "Nov 26" */
  label: string
  leads: number
  admissions: number
  /** 0-1, or null when the month had no leads. */
  conversion: number | null
}

const HEIGHT = 288
const subscribe = () => () => {}

const percent = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : `${Math.round(value * 100)}%`

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: ReadonlyArray<{ payload?: unknown }>
}) {
  if (!active || !payload?.length) return null
  const point = payload[0]?.payload as TrendPoint | undefined
  if (!point) return null
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-meta text-popover-foreground shadow-md">
      <p className="font-medium">{point.label}</p>
      <p className="tabular-nums">Leads: {point.leads}</p>
      <p className="tabular-nums">Admissions: {point.admissions}</p>
      <p className="tabular-nums">Conversion: {percent(point.conversion)}</p>
    </div>
  )
}

/**
 * 12-month trend: leads and admissions as bars, conversion as a line on its own axis.
 * Drawn in the browser only (it measures its container); the page shows the same
 * numbers as a table for screen readers and printing.
 */
export function TrendChart({ data }: { data: TrendPoint[] }) {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  if (!mounted) return <Skeleton className="w-full rounded-lg" style={{ height: HEIGHT }} />

  return (
    <div aria-hidden className="w-full">
      <ComposedChart
        // Decorative (aria-hidden); the table beside it has the numbers.
        accessibilityLayer={false}
        responsive
        data={data}
        style={{ width: "100%", height: HEIGHT }}
        margin={{ top: 8, right: 4, bottom: 0, left: -16 }}
      >
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          interval="preserveStartEnd"
        />
        <YAxis
          yAxisId="count"
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
        />
        <YAxis
          yAxisId="rate"
          orientation="right"
          domain={[0, 1]}
          tickFormatter={(value: number) => `${Math.round(value * 100)}%`}
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          width={44}
        />
        <Tooltip
          content={(props) => <ChartTooltip active={props.active} payload={props.payload} />}
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
        />
        <Legend
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ fontSize: 12, color: "var(--muted-foreground)" }}
        />
        <Bar
          yAxisId="count"
          dataKey="leads"
          name="Leads"
          fill="var(--chart-2)"
          radius={[4, 4, 0, 0]}
          maxBarSize={22}
        />
        <Bar
          yAxisId="count"
          dataKey="admissions"
          name="Admissions"
          fill="var(--chart-1)"
          radius={[4, 4, 0, 0]}
          maxBarSize={22}
        />
        <Line
          yAxisId="rate"
          type="monotone"
          dataKey="conversion"
          name="Conversion"
          stroke="var(--chart-3)"
          strokeWidth={2}
          dot={{ r: 3, fill: "var(--chart-3)" }}
          connectNulls
        />
      </ComposedChart>
    </div>
  )
}
