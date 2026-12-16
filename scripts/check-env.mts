/**
 * Validates .env files the same way the app does, without starting Next.js.
 * Usage: npm run env:check
 */
import nextEnv from "@next/env"

import { clientEnvSchema, formatEnvIssues, serverEnvSchema } from "../src/env/schema.ts"

const isProduction = process.env.NODE_ENV === "production"
const { loadedEnvFiles } = nextEnv.loadEnvConfig(process.cwd(), !isProduction, {
  info: () => {},
  error: console.error,
})

console.log(
  loadedEnvFiles.length > 0
    ? `Loaded: ${loadedEnvFiles.map((file) => file.path).join(", ")}`
    : "No .env files found. Copy .env.example to .env.local first.",
)

let failed = false

for (const [label, schema] of [
  ["Server", serverEnvSchema],
  ["Public", clientEnvSchema],
] as const) {
  const result = schema.safeParse(process.env)
  if (result.success) {
    console.log(`[ok]   ${label} variables are valid`)
  } else {
    failed = true
    console.error(`[fail] ${label} variables have problems:\n${formatEnvIssues(result.error)}`)
  }
}

const origin = (value: string | undefined) => {
  try {
    return value ? new URL(value).origin : null
  } catch {
    return null
  }
}

if (isProduction) {
  if (!process.env.NEXT_PUBLIC_APP_URL) {
    failed = true
    console.error("[fail] NEXT_PUBLIC_APP_URL is required in production")
  } else if (origin(process.env.NEXT_PUBLIC_APP_URL) !== origin(process.env.BETTER_AUTH_URL)) {
    failed = true
    console.error("[fail] NEXT_PUBLIC_APP_URL and BETTER_AUTH_URL must be the same site")
  }
  if (!process.env.CRON_SECRET?.trim()) {
    failed = true
    console.error(
      "[fail] CRON_SECRET is required in production: without it the daily job never runs",
    )
  }
}

// Prisma's migrations need a session connection; Supabase's transaction pooler is 6543.
try {
  const database = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null
  if (database?.port === "6543" && !process.env.MIGRATION_DATABASE_URL?.trim()) {
    console.warn(
      "[warn] DATABASE_URL is a transaction pooler (port 6543). Set MIGRATION_DATABASE_URL " +
        "to the session pooler (5432) before running npm run db:deploy.",
    )
  }
} catch {
  // Reported by the schema check above.
}

process.exit(failed ? 1 : 0)
