import nextEnv from "@next/env"

// The same .env files `next dev` loads, before any server module reads process.env.
// Vitest sets NODE_ENV=test, and in test mode @next/env skips .env.local on purpose
// (tests shouldn't depend on one machine's settings). These suites run against the local
// development database, like the tsx suites in tests/, so load as development, then put
// NODE_ENV back.
const env = process.env as Record<string, string | undefined>
const mode = env.NODE_ENV
env.NODE_ENV = "development"
nextEnv.loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error }, true)
env.NODE_ENV = mode
