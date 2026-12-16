import { ArrowRightIcon } from "lucide-react"

import { AUDIT_FIELD_LABEL, formatAuditValue } from "@/lib/admin-labels"

type Values = Record<string, unknown> | null | undefined

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/** An audit entry's before/after values: "Discount 12% → 10%", one line per field. */
export function AuditChanges({ before, after }: { before: unknown; after: unknown }) {
  const b: Values = asObject(before)
  const a: Values = asObject(after)
  const keys = [...new Set([...Object.keys(b ?? {}), ...Object.keys(a ?? {})])]
  if (keys.length === 0) return null
  return (
    <ul className="grid gap-1 text-meta">
      {keys.map((key) => {
        const label = AUDIT_FIELD_LABEL[key] ?? key
        const hasBefore = b ? key in b : false
        const hasAfter = a ? key in a : false
        return (
          <li key={key} className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-muted-foreground">{label}</span>
            {hasBefore ? (
              <span className="break-all line-through decoration-muted-foreground/60">
                {formatAuditValue(key, b?.[key])}
              </span>
            ) : null}
            {hasBefore && hasAfter ? (
              <ArrowRightIcon
                className="size-3 self-center text-muted-foreground"
                aria-label="to"
              />
            ) : null}
            {hasAfter ? (
              <span className="font-medium break-all">{formatAuditValue(key, a?.[key])}</span>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
