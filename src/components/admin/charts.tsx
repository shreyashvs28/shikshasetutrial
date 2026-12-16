"use client"

import { type ReactNode, useSyncExternalStore } from "react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import { Skeleton } from "@/components/ui/skeleton"
import { formatINR } from "@/lib/format"

/**
 * Admin analytics charts. Drawn in the browser only (Recharts measures its container);
 * the page shows every number again in a table, for screen readers and printing, so the
 * charts themselves are hidden from assistive technology.
 */

const subscribe = () => () => {}
const useMounted = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )

const AXIS = { fill: "var(--muted-foreground)", fontSize: 12 }
const percent = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : `${Math.round(value * 100)}%`
/** ₹1,23,456 -> "₹1.2L", for axis ticks. */
function compactRupees(paise: number): string {
  const rupees = paise / 100
  const sign = rupees < 0 ? "−" : ""
  const abs = Math.abs(rupees)
  if (abs >= 10_00_000) return `${sign}₹${(abs / 10_00_000).toFixed(1)}M`
  if (abs >= 1_00_000) return `${sign}₹${(abs / 1_00_000).toFixed(1)}L`
  if (abs >= 1_000) return `${sign}₹${Math.round(abs / 1_000)}k`
  return `${sign}₹${Math.round(abs)}`
}

function Frame({ height, children }: { height: number; children: ReactNode }) {
  const mounted = useMounted()
  if (!mounted) return <Skeleton className="w-full rounded-lg" style={{ height }} />
  return (
    <div aria-hidden className="w-full">
      {children}
    </div>
  )
}

function TooltipBox({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-meta text-popover-foreground shadow-md">
      <p className="font-medium">{title}</p>
      {lines.map((line) => (
        <p key={line} className="tabular-nums">
          {line}
        </p>
      ))}
    </div>
  )
}

export type RevenuePoint = {
  label: string
  revenuePaise: number
  rewardCostPaise: number
  netPaise: number
}

/** Monthly revenue (commission after reversals) and reward cost as bars, net as a line. */
export function RevenueChart({ data }: { data: RevenuePoint[] }) {
  return (
    <Frame height={288}>
      <ComposedChart
        // Decorative (aria-hidden); the table beside it has the numbers.
        accessibilityLayer={false}
        responsive
        data={data}
        style={{ width: "100%", height: 288 }}
        margin={{ top: 8, right: 4, bottom: 0, left: 4 }}
      >
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={AXIS}
          interval="preserveStartEnd"
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={AXIS}
          tickFormatter={compactRupees}
          width={56}
        />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          content={({ active, payload }) => {
            const point = payload?.[0]?.payload as RevenuePoint | undefined
            if (!active || !point) return null
            return (
              <TooltipBox
                title={point.label}
                lines={[
                  `Revenue: ${formatINR(point.revenuePaise)}`,
                  `Reward cost: ${formatINR(point.rewardCostPaise)}`,
                  `Net: ${formatINR(point.netPaise)}`,
                ]}
              />
            )
          }}
        />
        <Legend
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ fontSize: 12, color: "var(--muted-foreground)" }}
        />
        <Bar
          dataKey="revenuePaise"
          name="Revenue"
          fill="var(--chart-1)"
          radius={[4, 4, 0, 0]}
          maxBarSize={22}
        />
        <Bar
          dataKey="rewardCostPaise"
          name="Reward cost"
          fill="var(--chart-2)"
          radius={[4, 4, 0, 0]}
          maxBarSize={22}
        />
        <Line
          type="monotone"
          dataKey="netPaise"
          name="Net"
          stroke="var(--chart-3)"
          strokeWidth={2}
          dot={{ r: 3, fill: "var(--chart-3)" }}
        />
      </ComposedChart>
    </Frame>
  )
}

export type ReferralPoint = {
  label: string
  referred: number
  converted: number
  /** 0-1, or null when nobody joined that month. */
  rate: number | null
}

/** Referred sign-ups and how many reached fee paid, by sign-up month, with the rate. */
export function ReferralChart({ data }: { data: ReferralPoint[] }) {
  return (
    <Frame height={260}>
      <ComposedChart
        // Decorative (aria-hidden); the table beside it has the numbers.
        accessibilityLayer={false}
        responsive
        data={data}
        style={{ width: "100%", height: 260 }}
        margin={{ top: 8, right: 4, bottom: 0, left: -16 }}
      >
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={AXIS}
          interval="preserveStartEnd"
        />
        <YAxis
          yAxisId="count"
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={AXIS}
        />
        <YAxis
          yAxisId="rate"
          orientation="right"
          domain={[0, 1]}
          tickFormatter={(value: number) => `${Math.round(value * 100)}%`}
          tickLine={false}
          axisLine={false}
          tick={AXIS}
          width={44}
        />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          content={({ active, payload }) => {
            const point = payload?.[0]?.payload as ReferralPoint | undefined
            if (!active || !point) return null
            return (
              <TooltipBox
                title={point.label}
                lines={[
                  `Joined with a code: ${point.referred}`,
                  `Paid their fee: ${point.converted}`,
                  `Conversion: ${percent(point.rate)}`,
                ]}
              />
            )
          }}
        />
        <Legend
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ fontSize: 12, color: "var(--muted-foreground)" }}
        />
        <Bar
          yAxisId="count"
          dataKey="referred"
          name="Joined with a code"
          fill="var(--chart-2)"
          radius={[4, 4, 0, 0]}
          maxBarSize={22}
        />
        <Bar
          yAxisId="count"
          dataKey="converted"
          name="Paid their fee"
          fill="var(--chart-1)"
          radius={[4, 4, 0, 0]}
          maxBarSize={22}
        />
        <Line
          yAxisId="rate"
          type="monotone"
          dataKey="rate"
          name="Conversion"
          stroke="var(--chart-3)"
          strokeWidth={2}
          dot={{ r: 3, fill: "var(--chart-3)" }}
          connectNulls
        />
      </ComposedChart>
    </Frame>
  )
}

export type ClassPoint = { name: string; revenuePaise: number; feePaid: number }

/** The top classes by revenue in the period, as horizontal bars. */
export function TopClassesChart({ data }: { data: ClassPoint[] }) {
  const height = Math.max(160, data.length * 40 + 24)
  return (
    <Frame height={height}>
      <BarChart
        // Decorative (aria-hidden); the table beside it has the numbers.
        accessibilityLayer={false}
        responsive
        layout="vertical"
        data={data}
        style={{ width: "100%", height }}
        margin={{ top: 0, right: 12, bottom: 0, left: 0 }}
      >
        <CartesianGrid horizontal={false} stroke="var(--border)" />
        <XAxis
          type="number"
          tickLine={false}
          axisLine={false}
          tick={AXIS}
          tickFormatter={compactRupees}
        />
        <YAxis
          type="category"
          dataKey="name"
          tickLine={false}
          axisLine={false}
          tick={AXIS}
          width={150}
          tickFormatter={(name: string) => (name.length > 22 ? `${name.slice(0, 21)}…` : name)}
        />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          content={({ active, payload }) => {
            const point = payload?.[0]?.payload as ClassPoint | undefined
            if (!active || !point) return null
            return (
              <TooltipBox
                title={point.name}
                lines={[
                  `Revenue: ${formatINR(point.revenuePaise)}`,
                  `Fee-paid admissions: ${point.feePaid}`,
                ]}
              />
            )
          }}
        />
        <Bar
          dataKey="revenuePaise"
          name="Revenue"
          fill="var(--chart-1)"
          radius={[0, 4, 4, 0]}
          maxBarSize={24}
        />
      </BarChart>
    </Frame>
  )
}

export type FunnelStep = { label: string; value: number; ended?: boolean }

/** Issued → applied → admitted → fee paid, then where the rest ended up. */
export function FunnelChart({ data }: { data: FunnelStep[] }) {
  const height = data.length * 38 + 16
  return (
    <Frame height={height}>
      <BarChart
        // Decorative (aria-hidden); the table beside it has the numbers.
        accessibilityLayer={false}
        responsive
        layout="vertical"
        data={data}
        style={{ width: "100%", height }}
        margin={{ top: 0, right: 32, bottom: 0, left: 0 }}
      >
        <XAxis type="number" hide allowDecimals={false} />
        <YAxis
          type="category"
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={AXIS}
          width={140}
        />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          content={({ active, payload }) => {
            const point = payload?.[0]?.payload as FunnelStep | undefined
            if (!active || !point) return null
            return <TooltipBox title={point.label} lines={[`${point.value} coupons`]} />
          }}
        />
        <Bar
          dataKey="value"
          radius={[0, 4, 4, 0]}
          maxBarSize={22}
          label={{ position: "right", fill: "var(--foreground)", fontSize: 12 }}
        >
          {data.map((step) => (
            <Cell key={step.label} fill={step.ended ? "var(--chart-5)" : "var(--chart-1)"} />
          ))}
        </Bar>
      </BarChart>
    </Frame>
  )
}
