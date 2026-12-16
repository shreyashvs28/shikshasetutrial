import "server-only"

import { PrismaPg } from "@prisma/adapter-pg"

import { env } from "@/env/server"
import { PrismaClient } from "@/generated/prisma/client"

import { pgPoolConfig } from "./connection"

function createClient() {
  return new PrismaClient({
    adapter: new PrismaPg(pgPoolConfig(env.DATABASE_URL)),
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  })
}

// One client per server process. In development, reuse it across hot reloads so
// each edit doesn't open a new connection pool.
const globalForDb = globalThis as typeof globalThis & {
  classreferDb?: ReturnType<typeof createClient>
}

export const db = globalForDb.classreferDb ?? createClient()

if (env.NODE_ENV !== "production") globalForDb.classreferDb = db
