export type SearchParams = Record<string, string | string[] | undefined>

/** The first value of a query parameter (`?a=1&a=2` gives "1"), or null. */
export function firstParam(value: string | string[] | undefined): string | null {
  const first = Array.isArray(value) ? value[0] : value
  return first ?? null
}
