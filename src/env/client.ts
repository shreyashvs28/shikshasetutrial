import { clientEnvSchema, parseEnv } from "./schema"

/**
 * Public environment, safe for the browser. Each variable must be referenced
 * as a literal `process.env.NEXT_PUBLIC_*` so Next.js can inline it at build time.
 */
const parsed = parseEnv(
  clientEnvSchema,
  { NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL },
  "public",
)

function resolveAppUrl(value: string | undefined): string {
  if (value) return value.replace(/\/+$/, "")
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Invalid public environment variables:\n  - NEXT_PUBLIC_APP_URL: Required in production builds",
    )
  }
  return "http://localhost:3000"
}

export const clientEnv = {
  NEXT_PUBLIC_APP_URL: resolveAppUrl(parsed.NEXT_PUBLIC_APP_URL),
} as const
