import "server-only"

import { betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { nextCookies } from "better-auth/next-js"
import { twoFactor } from "better-auth/plugins"
import { after } from "next/server"

import { siteConfig } from "@/config/site"
import { env } from "@/env/server"
import {
  AUTH_COOKIE_PREFIX,
  DEVICE_ID_COOKIE,
  DEVICE_TRAITS_COOKIE,
  REFERRAL_COOKIE,
} from "@/lib/auth-routes"
import {
  NAME_MAX_LENGTH,
  nameField,
  normalizeReferralCode,
  PASSWORD_RULES,
} from "@/lib/validation/auth"
import { db } from "@/server/db"
import { maskEmail, sendEmail } from "@/server/email"
import {
  classAccountInviteEmail,
  passwordResetEmail,
  verifyEmailEmail,
} from "@/server/email/templates"

import { recordDeviceSighting, referralsOfStudent } from "@/server/fraud/devices"
import { checkReferralSignals } from "@/server/fraud/signals"
import { reportError } from "@/server/monitoring"

import {
  accountActor,
  type AuthAfterContext,
  clientInfo,
  recordAuthEndpoint,
  recordSafely,
} from "./activity"

import {
  attributeReferral,
  ensureStudentProfile,
  referralCodeExists,
  referrerUsesSameMailbox,
} from "./student-profile"
import { consumeEmailLimit, type EmailLimitScope } from "./throttle"

/** Reset and invite links. Better Auth uses one expiry for both. */
export const RESET_TOKEN_TTL_SECONDS = 60 * 60

export const isGoogleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)

/** Path the class-invite email sends people to (see createClassAccount). */
export const INVITE_RESET_PATH = "/reset-password?mode=invite"

type HookContext =
  { body?: unknown; headers?: Headers; request?: Request; path?: string } | null | undefined

/**
 * Better Auth endpoints this app never calls. Each is attack surface: `/update-user`, for
 * one, would let anyone signed in rename themselves past the sign-up checks, and
 * `/two-factor/disable` would let an admin switch off the 2FA the admin area requires.
 * Only HTTP requests are refused (404); server code calling `auth.api` is unaffected.
 * Before using one of these from the browser, remove it here and add its checks.
 */
export const DISABLED_AUTH_PATHS = [
  "/update-user",
  "/change-email",
  "/change-password",
  "/verify-password",
  "/delete-user",
  "/delete-user/callback",
  "/link-social",
  "/unlink-account",
  "/list-accounts",
  "/account-info",
  "/get-access-token",
  "/refresh-token",
  "/update-session",
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/send-otp",
  "/two-factor/verify-otp",
]

function readCookie(headers: Headers | undefined, name: string): string | undefined {
  const header = headers?.get("cookie")
  if (!header) return undefined
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=")
    if (key !== name) continue
    try {
      return decodeURIComponent(rest.join("="))
    } catch {
      // A malformed value (bad percent-encoding) is treated as no cookie.
      return undefined
    }
  }
  return undefined
}

function bodyField(ctx: HookContext, field: string): unknown {
  const body = ctx?.body
  return body && typeof body === "object" ? (body as Record<string, unknown>)[field] : undefined
}

async function enforceEmailLimit(scope: EmailLimitScope, email: unknown) {
  if (typeof email !== "string" || !email) return
  const result = await consumeEmailLimit(scope, email)
  if (!result.allowed) {
    throw new APIError(
      "TOO_MANY_REQUESTS",
      { message: "Too many attempts for this email. Try again later.", code: "EMAIL_RATE_LIMITED" },
      { "X-Retry-After": String(result.retryAfterSeconds) },
    )
  }
}

/** Runs deferred work (emails) after the response, inside Next's request lifecycle. */
function runAfterResponse(promise: Promise<unknown>) {
  const guarded = promise.catch((error) =>
    reportError(error, { source: "auth", task: "background" }),
  )
  try {
    after(guarded)
  } catch {
    // Outside a request (scripts): the promise still runs, just not deferred.
    void guarded
  }
}

export const auth = betterAuth({
  appName: siteConfig.name,
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: "postgresql" }),
  telemetry: { enabled: false },
  disabledPaths: DISABLED_AUTH_PATHS,

  // Google's access and refresh tokens are stored encrypted with BETTER_AUTH_SECRET.
  account: { encryptOAuthTokens: true },

  advanced: {
    cookiePrefix: AUTH_COOKIE_PREFIX,
    // Let Prisma assign UUIDv7 ids, like every other table.
    database: { generateId: false },
    backgroundTasks: { handler: runAfterResponse },
  },

  user: {
    additionalFields: {
      // input: false — never settable through sign-up or update-user.
      role: {
        type: ["STUDENT", "CLASS", "ADMIN"],
        required: false,
        defaultValue: "STUDENT",
        input: false,
      },
      partnerId: { type: "string", required: false, input: false },
      partnerRole: { type: ["OWNER", "STAFF"], required: false, input: false },
    },
    // Google is for students. Class and admin accounts must use password (+ 2FA).
    validateUserInfo: async ({ user, source }) => {
      if (source.method !== "oauth" || source.action === "create-user") return
      const email = typeof user.email === "string" ? user.email.toLowerCase() : ""
      const existing = email
        ? await db.user.findUnique({ where: { email }, select: { role: true } })
        : null
      if (existing && existing.role !== "STUDENT") {
        return {
          error: "GOOGLE_STUDENTS_ONLY",
          errorDescription: "Class and admin accounts sign in with email and password.",
        }
      }
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    // Signed copy of the session in a cookie for 5 minutes, so proxy.ts can route by
    // role without a database call. Server guards always re-check the database.
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },

  emailAndPassword: {
    enabled: true,
    minPasswordLength: PASSWORD_RULES.min,
    maxPasswordLength: PASSWORD_RULES.max,
    autoSignIn: true,
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: RESET_TOKEN_TTL_SECONDS,
    sendResetPassword: async ({ user, url }) => {
      const callback = new URL(url).searchParams.get("callbackURL") ?? ""
      const isInvite = callback.includes("mode=invite")
      const account = isInvite
        ? await db.user.findUnique({
            where: { id: user.id },
            select: { partner: { select: { name: true } } },
          })
        : null
      const content =
        isInvite && account?.partner
          ? classAccountInviteEmail({ name: user.name, className: account.partner.name, url })
          : passwordResetEmail({ name: user.name, url })
      await sendEmail(user.email, content, { devLink: url })
    },
    // Using a link sent to the inbox proves the address, so a reset (or an accepted
    // class invite) also verifies the email.
    onPasswordReset: async ({ user }, request) => {
      if (!user.emailVerified) {
        await db.user.update({ where: { id: user.id }, data: { emailVerified: true } })
      }
      const actor = await accountActor(user)
      if (actor) {
        await recordSafely({
          // A class account's first password comes from its invite (it's unconfirmed until then).
          action:
            actor.role === "CLASS" && !user.emailVerified
              ? "CLASS_INVITE_ACCEPTED"
              : "PASSWORD_RESET",
          actor,
          details: { otherSessionsSignedOut: true },
          ...clientInfo(request, auth.options),
        })
      }
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail(user.email, verifyEmailEmail({ name: user.name, url }), { devLink: url })
    },
    afterEmailVerification: async (user, request) => {
      const actor = await accountActor(user)
      if (actor) {
        await recordSafely({
          action: "EMAIL_VERIFIED",
          actor,
          details: { email: maskEmail(user.email) },
          ...clientInfo(request, auth.options),
        })
      }
    },
  },

  socialProviders: isGoogleEnabled
    ? {
        google: {
          clientId: env.GOOGLE_CLIENT_ID!,
          clientSecret: env.GOOGLE_CLIENT_SECRET!,
          prompt: "select_account",
        },
      }
    : {},

  rateLimit: {
    // On in every environment (Better Auth's default is production only).
    enabled: true,
    // Shared across server instances; memory would reset per serverless instance.
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-in/social": { window: 60, max: 10 },
      "/sign-up/email": { window: 60 * 60, max: 5 },
      "/request-password-reset": { window: 60 * 60, max: 5 },
      "/reset-password": { window: 15 * 60, max: 10 },
      "/send-verification-email": { window: 60 * 60, max: 3 },
      "/two-factor/*": { window: 60, max: 5 },
    },
  },

  databaseHooks: {
    user: {
      create: {
        before: async (user) => ({
          data: { ...user, email: user.email.trim().toLowerCase(), name: user.name.trim() },
        }),
        // Public sign-ups are always students: give them a profile and record the
        // referral code they joined with (form field, or cookie for Google).
        after: async (user, ctx) => {
          if ((user.role ?? "STUDENT") !== "STUDENT") return
          try {
            const profile = await ensureStudentProfile({ id: user.id, name: user.name })
            const hookCtx = ctx as HookContext
            // The email form always sends the field (empty when cleared), and what was
            // typed wins. Google sign-ups carry the code in a cookie instead.
            const typed = bodyField(hookCtx, "referralCode")
            const code =
              typeof typed === "string"
                ? normalizeReferralCode(typed)
                : normalizeReferralCode(readCookie(hookCtx?.headers, REFERRAL_COOKIE))
            if (code) await attributeReferral(profile.id, code)
            const referral = await db.referral.findUnique({
              where: { refereeId: profile.id },
              select: { referrer: { select: { referralCode: true } } },
            })
            await recordSafely({
              action: "SIGNED_UP",
              actor: { role: "STUDENT", userId: user.id },
              details: {
                method: hookCtx?.path === "/sign-up/email" ? "email" : "google",
                referralCode: referral?.referrer.referralCode ?? null,
              },
              ...clientInfo(hookCtx?.headers ?? hookCtx?.request, auth.options),
            })
          } catch (error) {
            // The account exists either way; the student guard repairs a missing profile.
            void reportError(error, { source: "auth", task: "student-setup", userId: user.id })
          }
        },
      },
    },
    session: {
      create: {
        // Every sign-in (and sign-up): note the device, then re-run the referral checks
        // for the referrals this student is in. After the response, never blocking it.
        after: async (session, ctx) => {
          const headers = (ctx as HookContext)?.headers
          runAfterResponse(
            (async () => {
              const user = await db.user.findUnique({
                where: { id: session.userId },
                select: { role: true },
              })
              if (user?.role !== "STUDENT") return
              await recordDeviceSighting({
                userId: session.userId,
                signals: {
                  deviceId: readCookie(headers, DEVICE_ID_COOKIE),
                  traits: readCookie(headers, DEVICE_TRAITS_COOKIE),
                },
                ipAddress: session.ipAddress,
              })
              await checkReferralSignals(db, await referralsOfStudent(session.userId))
            })(),
          )
        },
      },
    },
  },

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-up/email") {
        // The same rules as the form: 1-120 characters, no control or direction characters.
        const name = nameField.safeParse(bodyField(ctx, "name"))
        if (!name.success) {
          throw new APIError("BAD_REQUEST", {
            message:
              name.error.issues[0]?.message ??
              `Enter your name (up to ${NAME_MAX_LENGTH} characters).`,
            code: "INVALID_NAME",
          })
        }
        // Profile pictures aren't used anywhere, so a sign-up can't set one.
        if (bodyField(ctx, "image") !== undefined) {
          throw new APIError("BAD_REQUEST", {
            message: "Profile pictures can't be set.",
            code: "IMAGE_NOT_ALLOWED",
          })
        }
        const rawCode = bodyField(ctx, "referralCode")
        if (typeof rawCode === "string" && rawCode.trim()) {
          const code = normalizeReferralCode(rawCode)
          if (!code || !(await referralCodeExists(code))) {
            throw new APIError("BAD_REQUEST", {
              message: "That referral code doesn't match any student. Check it, or leave it empty.",
              code: "INVALID_REFERRAL_CODE",
            })
          }
          const email = bodyField(ctx, "email")
          if (typeof email === "string" && (await referrerUsesSameMailbox(code, email))) {
            throw new APIError("BAD_REQUEST", {
              message: "You can't use your own referral code. Leave it empty.",
              code: "INVALID_REFERRAL_CODE",
            })
          }
        }
      }
      if (ctx.path === "/sign-in/email") await enforceEmailLimit("sign-in", bodyField(ctx, "email"))
      if (ctx.path === "/request-password-reset") {
        await enforceEmailLimit("password-reset", bodyField(ctx, "email"))
      }
      if (ctx.path === "/send-verification-email") {
        await enforceEmailLimit("verification", bodyField(ctx, "email"))
      }
    }),
    // Sign-ins (and failed ones), two-factor changes and reset requests, for the activity
    // log. Never throws: a logging problem mustn't block anyone.
    after: createAuthMiddleware(async (ctx) => {
      try {
        await recordAuthEndpoint(ctx as unknown as AuthAfterContext)
      } catch (error) {
        console.error(`[activity] auth event on ${ctx.path} not recorded`, error)
      }
    }),
  },

  plugins: [
    // TOTP authenticator app + one-time backup codes. Required for admins (guards).
    twoFactor({
      issuer: siteConfig.name,
      backupCodeOptions: { amount: 10, length: 10 },
    }),
    // Must stay last: lets server actions that call auth.api set cookies.
    nextCookies(),
  ],
})

export type AuthSession = typeof auth.$Infer.Session
