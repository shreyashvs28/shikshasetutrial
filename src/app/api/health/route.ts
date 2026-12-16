import { readdir } from "node:fs/promises"
import path from "node:path"

import { connection } from "next/server"

import { db } from "@/server/db"
import { reportError } from "@/server/monitoring"

/** The daily job runs at 06:00 IST; more than this since the last run means it's late. */
const DAILY_JOB_LATE_MS = 26 * 60 * 60 * 1000

/** Shipped with this route (outputFileTracingIncludes in next.config.ts). */
const MIGRATIONS_DIR = path.join("prisma", "migrations")

type Health = {
  database: { ok: true; latencyMs: number } | { ok: false }
  /** "pending": this build expects migrations the database doesn't have yet. */
  migrations: "ok" | "pending" | "failed" | "unknown"
  dailyJob: { status: "ok" | "late" | "never" | "unknown"; lastRunAt: string | null }
}

/** One check per server process every few seconds, however often this is called. */
const CACHE_MS = 5_000
let last: { at: number; result: Promise<Health> } | null = null

/** Migration folder names this build was deployed with, or null if they can't be read. */
async function expectedMigrations(): Promise<string[] | null> {
  try {
    const entries = await readdir(path.resolve(process.cwd(), MIGRATIONS_DIR), {
      withFileTypes: true,
    })
    const names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    return names.length > 0 ? names : null
  } catch {
    return null
  }
}

async function migrationStatus(): Promise<Health["migrations"]> {
  const expected = await expectedMigrations()
  const rows = await db.$queryRaw<
    { migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }[]
  >`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations`
  // A migration that started and neither finished nor was rolled back blocks every
  // later `prisma migrate deploy` until it is resolved.
  if (rows.some((row) => row.finished_at === null && row.rolled_back_at === null)) return "failed"
  if (!expected) return "unknown"
  const applied = new Set(
    rows.filter((row) => row.finished_at !== null).map((row) => row.migration_name),
  )
  return expected.every((name) => applied.has(name)) ? "ok" : "pending"
}

async function dailyJobStatus(): Promise<Health["dailyJob"]> {
  const lastRun = await db.activityEvent.findFirst({
    where: { action: "DAILY_JOB_RAN" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  })
  if (!lastRun) return { status: "never", lastRunAt: null }
  const late = Date.now() - lastRun.createdAt.getTime() > DAILY_JOB_LATE_MS
  return { status: late ? "late" : "ok", lastRunAt: lastRun.createdAt.toISOString() }
}

async function check(): Promise<Health> {
  const started = performance.now()
  try {
    await db.$queryRaw`SELECT 1`
  } catch (error) {
    void reportError(error, { source: "health", check: "database" })
    return {
      database: { ok: false },
      migrations: "unknown",
      dailyJob: { status: "unknown", lastRunAt: null },
    }
  }
  const latencyMs = Math.round(performance.now() - started)

  const [migrations, dailyJob] = await Promise.all([
    migrationStatus().catch((error: unknown) => {
      void reportError(error, { source: "health", check: "migrations" })
      return "unknown" as const
    }),
    dailyJobStatus().catch((error: unknown) => {
      void reportError(error, { source: "health", check: "daily-job" })
      return { status: "unknown" as const, lastRunAt: null }
    }),
  ])
  return { database: { ok: true, latencyMs }, migrations, dailyJob }
}

/**
 * Health check for uptime monitors and deploys. 200 when the database answers and has
 * every migration this build expects; 503 otherwise. Also reports when the daily job
 * last ran (informational: it doesn't change the status code) and which commit is live.
 * Never reports connection details. Public, so the checks run at most every 5 seconds.
 */
export async function GET() {
  // Always run at request time, never during the build.
  await connection()

  const now = Date.now()
  if (!last || now - last.at > CACHE_MS) last = { at: now, result: check() }
  const health = await last.result

  const healthy =
    health.database.ok && (health.migrations === "ok" || health.migrations === "unknown")
  return Response.json(
    {
      status: healthy ? "ok" : "degraded",
      database: health.database.ok
        ? { status: "ok", latencyMs: health.database.latencyMs }
        : { status: "unreachable" },
      migrations: { status: health.migrations },
      dailyJob: health.dailyJob,
      release: {
        commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
        region: process.env.VERCEL_REGION ?? null,
      },
    },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  )
}
