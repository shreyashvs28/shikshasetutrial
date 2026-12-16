/**
 * Patches node-postgres so every query sent while the same connection is still busy is
 * recorded (pg only warns about the first one per process, and pg 9 will refuse them).
 * Import before the database client.
 */
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const pg = require("../../node_modules/pg/lib/index.js") as {
  Client: { prototype: Record<string, unknown> }
}

export type Overlap = { label: string; busyWith: string[]; sent: string }
export const overlaps: Overlap[] = []

/** pg's own notice (fires once per process), as an independent check on the patch below. */
export const driverWarnings: string[] = []
process.on("warning", (warning) => {
  if (/already executing a query/.test(warning.message)) driverWarnings.push(warning.message)
})

let label = "-"
export const setLabel = (value: string) => {
  label = value
}

const sqlOf = (query: unknown) => {
  const text = typeof query === "string" ? query : ((query as { text?: string })?.text ?? "")
  return text.replace(/\s+/g, " ").slice(0, 140)
}

type PgClient = { _queryQueue: unknown[]; _activeQuery: unknown }
const original = pg.Client.prototype.query as (this: PgClient, ...args: unknown[]) => unknown
pg.Client.prototype.query = function (this: PgClient, ...args: unknown[]) {
  if (this._queryQueue.length > 0 || this._activeQuery) {
    overlaps.push({
      label,
      busyWith: [this._activeQuery, ...this._queryQueue].filter(Boolean).map(sqlOf),
      sent: sqlOf(args[0]),
    })
  }
  return original.apply(this, args)
}
