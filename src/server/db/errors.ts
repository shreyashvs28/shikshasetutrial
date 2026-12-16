import "server-only"

/**
 * What Postgres reported for a failed Prisma query, through the pg driver adapter:
 * the SQLSTATE (e.g. "23505", or our own "CR009") and, for unique violations, the
 * constraint or index name.
 */
export function databaseError(error: unknown): { code?: string; constraint?: string } {
  if (typeof error !== "object" || error === null || !("meta" in error)) return {}
  const meta = (error as { meta?: { driverAdapterError?: { cause?: unknown } } }).meta
  const cause = meta?.driverAdapterError?.cause as
    | { originalCode?: string; code?: string; constraint?: { index?: string; name?: string } }
    | undefined
  return {
    code: cause?.originalCode ?? cause?.code,
    constraint: cause?.constraint?.index ?? cause?.constraint?.name,
  }
}
