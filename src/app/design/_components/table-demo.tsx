"use client"

import { InboxIcon } from "lucide-react"
import { useState } from "react"

import { StatusPill } from "@/components/brand/status-pill"
import { Button } from "@/components/ui/button"
import { createDataTableColumnHelper, DataTable } from "@/components/ui/data-table"
import { COUPON_STATUSES, type CouponStatus } from "@/lib/coupon-status"
import { formatDate, formatINR, formatPercentFromBps } from "@/lib/format"

type Admission = {
  id: string
  code: string
  student: string
  course: string
  finalFeePaise: number
  discountBps: number
  status: CouponStatus
  issuedAt: string
}

const SEED: [string, string, number, number, CouponStatus, string][] = [
  ["Aarav Sharma", "JEE Main 2027 · 2 yr", 15725000, 1500, "FEE_PAID", "2026-11-02"],
  ["Diya Patel", "NEET 2027 · 1 yr", 10200000, 1500, "ADMITTED", "2026-11-03"],
  ["Ishaan Reddy", "Foundation · Class 9", 3825000, 1500, "APPLIED", "2026-11-03"],
  ["Ananya Iyer", "JEE Main 2027 · 2 yr", 15725000, 1500, "COUPON_ISSUED", "2026-11-04"],
  ["Kabir Singh", "CUET Crash Course", 2125000, 1500, "REJECTED", "2026-11-04"],
  ["Meera Nair", "NEET 2027 · 1 yr", 10200000, 1500, "FEE_PAID", "2026-11-05"],
  ["Vihaan Gupta", "CA Foundation", 3230000, 1500, "EXPIRED", "2026-10-18"],
  ["Saanvi Joshi", "Foundation · Class 10", 4080000, 1500, "ADMITTED", "2026-11-06"],
  ["Arjun Mehta", "JEE Advanced 2027", 17000000, 1000, "APPLIED", "2026-11-07"],
  ["Kavya Rao", "NEET 2027 · 1 yr", 10200000, 1500, "CANCELLED", "2026-11-07"],
  ["Rohan Das", "CUET Crash Course", 2125000, 1500, "FEE_PAID", "2026-11-08"],
  ["Aditi Kulkarni", "JEE Main 2027 · 2 yr", 15725000, 1500, "COUPON_ISSUED", "2026-11-09"],
  ["Neel Banerjee", "CA Foundation", 3230000, 1500, "ADMITTED", "2026-11-10"],
  ["Riya Chatterjee", "Foundation · Class 9", 3825000, 1500, "FEE_PAID", "2026-11-11"],
  ["Aryan Verma", "JEE Advanced 2027", 17000000, 1000, "COUPON_ISSUED", "2026-11-12"],
  ["Tara Menon", "NEET 2027 · 1 yr", 10200000, 1500, "APPLIED", "2026-11-13"],
  ["Dev Malhotra", "Foundation · Class 10", 4080000, 1500, "COUPON_ISSUED", "2026-11-14"],
  ["Nisha Pillai", "CUET Crash Course", 2125000, 1500, "ADMITTED", "2026-11-15"],
  ["Kiran Shetty", "JEE Main 2027 · 2 yr", 15725000, 1500, "FEE_PAID", "2026-11-16"],
  ["Zoya Khan", "CA Foundation", 3230000, 1500, "APPLIED", "2026-11-18"],
]

const CODE_CHARS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

/**
 * Deterministic Crockford Base32 demo codes (mulberry32 PRNG), so server and
 * client render identical rows. Real codes come from a CSPRNG on the server.
 */
function demoCode(seed: number) {
  let state = (seed + 1) * 0x9e3779b1
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  let out = ""
  for (let i = 0; i < 10; i++) out += CODE_CHARS.charAt(Math.floor(next() * 32))
  return `CR-${out.slice(0, 5)}-${out.slice(5)}`
}

const ADMISSIONS: Admission[] = SEED.map(
  ([student, course, finalFeePaise, discountBps, status, issued], index) => ({
    id: `adm-${index + 1}`,
    code: demoCode(index),
    student,
    course,
    finalFeePaise,
    discountBps,
    status,
    issuedAt: `${issued}T06:00:00Z`,
  }),
)

const helper = createDataTableColumnHelper<Admission>()

const columns = helper.columns([
  helper.accessor((row) => `${row.student} ${row.code}`, {
    id: "student",
    header: "Student",
    sortFn: (a, b) => a.original.student.localeCompare(b.original.student),
    cell: ({ row }) => (
      <div className="flex flex-col gap-0.5">
        <span className="font-medium text-foreground">{row.original.student}</span>
        <span className="font-mono text-xs text-muted-foreground">{row.original.code}</span>
      </div>
    ),
  }),
  helper.accessor("course", { header: "Course", sortFn: "text" }),
  helper.accessor("finalFeePaise", {
    header: "Final fee",
    sortFn: "basic",
    meta: { align: "end" },
    cell: ({ row }) => (
      <div className="flex flex-col items-end gap-0.5">
        <span className="font-medium text-foreground">{formatINR(row.original.finalFeePaise)}</span>
        <span className="text-xs text-muted-foreground">
          {formatPercentFromBps(row.original.discountBps)} off
        </span>
      </div>
    ),
  }),
  helper.accessor("status", {
    header: "Status",
    sortFn: (a, b) =>
      COUPON_STATUSES.indexOf(a.original.status) - COUPON_STATUSES.indexOf(b.original.status),
    cell: ({ getValue }) => <StatusPill status={getValue()} />,
  }),
  helper.accessor("issuedAt", {
    header: "Issued",
    sortFn: "basic",
    cell: ({ getValue }) => <span className="text-muted-foreground">{formatDate(getValue())}</span>,
  }),
])

type Mode = "data" | "loading" | "empty"

// Stable references: TanStack Table recomputes row models whenever `data` changes identity.
const NO_ADMISSIONS: Admission[] = []

export function TableDemo() {
  const [mode, setMode] = useState<Mode>("data")

  return (
    <DataTable
      caption="Admissions"
      columns={columns}
      data={mode === "empty" ? NO_ADMISSIONS : ADMISSIONS}
      getRowId={(row) => row.id}
      initialSorting={[{ id: "issuedAt", desc: true }]}
      pageSize={8}
      searchable
      searchPlaceholder="Search name, code or course"
      loading={mode === "loading"}
      empty={{
        icon: InboxIcon,
        title: "No admissions yet",
        description: "When a student shows their coupon at your desk, it appears here.",
      }}
      toolbar={
        <div role="group" aria-label="Preview state" className="flex gap-1">
          {(["data", "loading", "empty"] as const).map((option) => (
            <Button
              key={option}
              size="sm"
              variant={mode === option ? "secondary" : "ghost"}
              aria-pressed={mode === option}
              onClick={() => setMode(option)}
              className="capitalize"
            >
              {option}
            </Button>
          ))}
        </div>
      }
    />
  )
}
