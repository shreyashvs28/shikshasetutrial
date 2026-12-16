/**
 * Database connection settings shared by the app, the seed script and the Prisma CLI.
 *
 * Plain Node module (no "server-only" marker) because prisma.config.ts and the seed
 * import it outside Next.js. TLS policy, in order:
 *   1. If DATABASE_URL already has an `sslmode` parameter, it is respected as written.
 *   2. Local hosts (localhost, 127.0.0.1, ::1) connect without TLS.
 *   3. Supabase hosts use verified TLS against Supabase's public root CA, bundled in
 *      ./certs (Supabase signs server certificates with its own CA, not a public one).
 *   4. Any other remote host uses verified TLS against the system's trusted CAs.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import type { PoolConfig } from "pg"

/** Repo-relative, so it resolves from the project root in dev, scripts and builds. */
export const SUPABASE_CA_PATH = path.join("src", "server", "db", "certs", "supabase-root-2021.crt")

type TlsMode = "from-url" | "none" | "supabase-ca" | "system-ca"

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"])

function tlsModeFor(url: URL): TlsMode {
  if (url.searchParams.has("sslmode")) return "from-url"
  if (LOCAL_HOSTS.has(url.hostname)) return "none"
  if (/\.supabase\.(co|com)$/.test(url.hostname)) return "supabase-ca"
  return "system-ca"
}

function supabaseCaPath(): string {
  return path.resolve(process.cwd(), SUPABASE_CA_PATH)
}

/**
 * Connections per server process. Small on purpose: Supabase's session pooler allows
 * 15 clients in total across every process (dev server, build workers, scripts).
 * Override with DATABASE_POOL_MAX (1-50).
 */
export const DEFAULT_POOL_MAX = 5

function poolMax(): number {
  // `next build` prerenders in one worker per CPU, each with its own pool. One
  // connection per worker keeps a build well inside the pooler's limit.
  if (process.env.NEXT_PHASE === "phase-production-build") return 1
  const value = Number.parseInt(process.env.DATABASE_POOL_MAX ?? "", 10)
  return Number.isInteger(value) && value >= 1 && value <= 50 ? value : DEFAULT_POOL_MAX
}

/** Options for node-postgres (used through @prisma/adapter-pg at runtime and in the seed). */
export function pgPoolConfig(connectionString: string): PoolConfig {
  const mode = tlsModeFor(new URL(connectionString))
  const base: PoolConfig = {
    connectionString,
    max: poolMax(),
    // pg waits forever by default; fail fast instead so requests don't hang.
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  }
  switch (mode) {
    case "from-url":
    case "none":
      return base
    case "supabase-ca":
      return {
        ...base,
        ssl: { ca: readFileSync(supabaseCaPath(), "utf8"), rejectUnauthorized: true },
      }
    case "system-ca":
      return { ...base, ssl: { rejectUnauthorized: true } }
  }
}

/**
 * URL for the Prisma CLI (migrate, db execute). Its schema engine takes TLS settings as
 * URL parameters: `sslcert` is the CA to trust and `sslaccept=strict` turns on verification.
 */
export function prismaCliUrl(connectionString: string | undefined): string | undefined {
  if (!connectionString) return undefined
  const url = new URL(connectionString)
  const mode = tlsModeFor(url)
  if (mode === "supabase-ca" || mode === "system-ca") {
    url.searchParams.set("sslmode", "require")
    url.searchParams.set("sslaccept", "strict")
    if (mode === "supabase-ca") url.searchParams.set("sslcert", supabaseCaPath())
  }
  return url.toString()
}

/** Host and database name only, for logs. Never prints credentials. */
export function describeDatabase(connectionString: string): string {
  const url = new URL(connectionString)
  const tls = {
    "from-url": `TLS per sslmode=${url.searchParams.get("sslmode")}`,
    none: "no TLS (local)",
    "supabase-ca": "verified TLS (Supabase CA)",
    "system-ca": "verified TLS (system CAs)",
  }[tlsModeFor(url)]
  return `${url.hostname}:${url.port || "5432"}/${url.pathname.slice(1)} · ${tls}`
}
