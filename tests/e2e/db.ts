import nextEnv from "@next/env"
import pg from "pg"

import { pgPoolConfig } from "../../src/server/db/connection.ts"

/**
 * A small database handle for test set-up and the odd assertion. The browser does the
 * work; this only clears rate-limit counters and reads a value back when the UI can't.
 */
export function openDb() {
  // Same .env files as `next dev` (in test mode @next/env would skip .env.local).
  const env = process.env as Record<string, string | undefined>
  const mode = env.NODE_ENV
  env.NODE_ENV = "development"
  nextEnv.loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error }, true)
  env.NODE_ENV = mode
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)")
  return new pg.Pool({ ...pgPoolConfig(url), max: 1 })
}
