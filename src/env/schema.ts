/**
 * Environment variable schemas.
 *
 * This file has no runtime dependencies besides Zod so it can be shared by the
 * Next.js app (`server.ts`, `client.ts`) and plain Node scripts (`npm run env:check`).
 */
import { z } from "zod"

// No compiled validators (`new Function`): the Content Security Policy forbids eval, and
// the browser parses the public env with these schemas. See src/lib/zod-config.ts.
z.config({ jitless: true })

/** Treat `KEY=` (empty string) the same as a missing variable. */
const emptyAsMissing = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value

const required = <T extends z.ZodType>(schema: T) => z.preprocess(emptyAsMissing, schema)

/** Reports "Required" for missing values and `message` for malformed ones. */
const invalid = (message: string) => (issue: { input?: unknown }) =>
  issue.input === undefined ? "Required" : message

const httpUrl = z.url({
  protocol: /^https?$/,
  error: invalid("Must be an http(s) URL, e.g. http://localhost:3000"),
})

export const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

    DATABASE_URL: required(
      z.url({
        protocol: /^postgres(ql)?$/,
        error: invalid("Must be a postgres:// or postgresql:// connection string"),
      }),
    ),
    // Only the Prisma CLI reads this (prisma.config.ts): the database URL for migrations
    // when DATABASE_URL is a transaction pooler. Validated here so typos surface.
    MIGRATION_DATABASE_URL: z.preprocess(
      emptyAsMissing,
      z
        .url({
          protocol: /^postgres(ql)?$/,
          error: "Must be a postgres:// or postgresql:// connection string",
        })
        .optional(),
    ),
    // Read directly by src/server/db/connection.ts; validated here so typos surface.
    DATABASE_POOL_MAX: z.preprocess(
      emptyAsMissing,
      z.coerce
        .number({ error: "Must be a whole number from 1 to 50" })
        .int({ error: "Must be a whole number from 1 to 50" })
        .min(1, { error: "Must be a whole number from 1 to 50" })
        .max(50, { error: "Must be a whole number from 1 to 50" })
        .optional(),
    ),

    RESEND_API_KEY: required(
      z.string({ error: "Required" }).startsWith("re_", { error: "Must start with re_" }),
    ),
    EMAIL_FROM: required(
      z
        .string({ error: "Required" })
        .regex(/^(?:[^<>]+<[^\s@<>]+@[^\s@<>]+>|[^\s@<>]+@[^\s@<>]+)$/, {
          error: 'Use "Name <sender@your-domain>" or "sender@your-domain"',
        }),
    ),

    BETTER_AUTH_SECRET: required(
      z.string({ error: "Required" }).min(32, { error: "Must be at least 32 characters" }),
    ),
    BETTER_AUTH_URL: required(httpUrl),

    ADMIN_EMAILS: required(z.string({ error: "Required" }))
      .transform((value) =>
        value
          .split(",")
          .map((email) => email.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(
        z
          .array(z.email({ error: "Contains an invalid email address" }))
          .min(1, { error: "List at least one admin email" }),
      ),

    // Google sign-in for students. Optional: the button appears only when both are set.
    GOOGLE_CLIENT_ID: z.preprocess(emptyAsMissing, z.string().optional()),
    GOOGLE_CLIENT_SECRET: z.preprocess(emptyAsMissing, z.string().optional()),

    // Supabase Storage for fee receipt files (a private bucket). Optional: set both or
    // neither. Without them the app works, and receipt uploads are switched off.
    SUPABASE_URL: z.preprocess(
      emptyAsMissing,
      z
        .url({
          protocol: /^https?$/,
          error: "Must be your project URL, e.g. https://abcd1234.supabase.co",
        })
        .transform((value) => value.replace(/\/+$/, ""))
        .optional(),
    ),
    SUPABASE_SERVICE_ROLE_KEY: z.preprocess(
      emptyAsMissing,
      z
        .string()
        .refine((value) => !value.startsWith("sb_publishable_"), {
          error:
            "This is the publishable key. Use the secret key (sb_secret_...) or the legacy service_role key",
        })
        .refine(
          (value) =>
            /^sb_secret_[A-Za-z0-9_-]{10,}$/.test(value) ||
            /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value),
          { error: "Must be a secret key (sb_secret_...) or the legacy service_role key (a JWT)" },
        )
        .optional(),
    ),

    // Bearer token for /api/jobs/* (Vercel Cron sends it). Without it those routes refuse
    // every request. Sent in an HTTP header, so only header-safe characters.
    CRON_SECRET: z.preprocess(
      emptyAsMissing,
      z
        .string()
        .regex(/^[A-Za-z0-9_-]{32,256}$/, {
          error: "Must be 32-256 letters, digits, - or _ (see .env.example to generate one)",
        })
        .optional(),
    ),

    // Error alerts (src/server/monitoring.ts). Optional: every error is logged as one JSON
    // line either way; with this set, each new error is also posted here. A Slack or
    // Discord incoming-webhook URL works as is. Treat it as a secret.
    ERROR_WEBHOOK_URL: z.preprocess(emptyAsMissing, httpUrl.optional()),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: [env.GOOGLE_CLIENT_ID ? "GOOGLE_CLIENT_SECRET" : "GOOGLE_CLIENT_ID"],
        message: "Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither",
      })
    }
    if (Boolean(env.SUPABASE_URL) !== Boolean(env.SUPABASE_SERVICE_ROLE_KEY)) {
      ctx.addIssue({
        code: "custom",
        path: [env.SUPABASE_URL ? "SUPABASE_SERVICE_ROLE_KEY" : "SUPABASE_URL"],
        message: "Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or neither",
      })
    }
    // `next build` / `next start` run in production mode; allow plain http only when
    // that production build is served on this machine.
    for (const key of ["BETTER_AUTH_URL", "SUPABASE_URL", "ERROR_WEBHOOK_URL"] as const) {
      const value = env[key]
      if (!value) continue
      const { protocol, hostname } = new URL(value)
      const isLocalhost = ["localhost", "127.0.0.1", "[::1]"].includes(hostname)
      if (env.NODE_ENV === "production" && protocol !== "https:" && !isLocalhost) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "Must use https in production (http is allowed only for localhost)",
        })
      }
    }
  })

export const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.preprocess(emptyAsMissing, httpUrl.optional()),
})

export type ServerEnv = z.output<typeof serverEnvSchema>
export type ClientEnv = z.output<typeof clientEnvSchema>

export function formatEnvIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const key = issue.path.join(".") || "(root)"
      return `  - ${key}: ${issue.message}`
    })
    .join("\n")
}

export function parseEnv<T extends z.ZodType>(
  schema: T,
  source: Record<string, string | undefined>,
  label: string,
): z.output<T> {
  const result = schema.safeParse(source)
  if (!result.success) {
    throw new Error(
      `Invalid ${label} environment variables:\n${formatEnvIssues(result.error)}\n` +
        "Copy .env.example to .env.local and fill in the missing values, then run `npm run env:check`.",
    )
  }
  return result.data
}
