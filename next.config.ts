import type { NextConfig } from "next"

const isDev = process.env.NODE_ENV === "development"
/** HTTPS-only headers (HSTS, upgrading requests) only when the app is served over HTTPS. */
const isHttps = process.env.BETTER_AUTH_URL?.startsWith("https://") ?? false

/**
 * Content Security Policy. Scripts need 'unsafe-inline': Next.js puts small inline
 * scripts in every page, and with Partial Prerendering the static shell can't carry a
 * per-request nonce (see the Next.js CSP guide). Everything else is locked to this
 * origin: no plugins, no framing by other sites, forms and <base> only to this site.
 * Development adds 'unsafe-eval' (React's error overlay) and the HMR websocket.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "frame-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isHttps ? ["upgrade-insecure-requests"] : []),
].join("; ")

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  // Older browsers that don't know frame-ancestors.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isHttps ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
]

/** Pages and endpoints whose URL carries a token: never send it on as a referrer. */
const TOKEN_IN_URL = ["/reset-password", "/unsubscribe", "/api/auth/:path*", "/api/unsubscribe"]

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  typedRoutes: true,
  poweredByHeader: false,
  experimental: {
    // Fee receipts (up to 4 MB) are sent with the "fee paid" form. The default is 1 MB.
    serverActions: { bodySizeLimit: "5mb" },
  },
  // The database CA is read from disk at runtime (src/server/db/connection.ts), so
  // ship it with every server route in standalone/serverless output.
  outputFileTracingIncludes: {
    "/**": ["./src/server/db/certs/*.crt", "./src/server/og/fonts/*.ttf"],
    // The health check compares these folder names with the database's applied list.
    "/api/health": ["./prisma/migrations/*/migration.sql"],
  },
  headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      ...TOKEN_IN_URL.map((source) => ({
        source,
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      })),
    ]
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
}

export default nextConfig
