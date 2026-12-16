import nextEnv from "@next/env"
import { defineConfig } from "prisma/config"

import { prismaCliUrl } from "./src/server/db/connection.ts"

// Prisma 7 does not read .env files itself. Load them exactly the way Next.js does
// (.env.local overrides .env), so the CLI and the app always target the same database.
nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", {
  info: () => {},
  error: console.error,
})

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Optional so `prisma generate` (run on npm install) works without a database.
    // Migrations take session-level locks, so when the app itself uses Supabase's
    // transaction pooler, MIGRATION_DATABASE_URL points the CLI at the session pooler.
    url: prismaCliUrl(process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL),
    // Only `prisma migrate dev` needs this: a disposable database for diffing.
    shadowDatabaseUrl: prismaCliUrl(process.env.SHADOW_DATABASE_URL),
  },
})
