import type { MetadataRoute } from "next"

import { clientEnv } from "@/env/client"

export default function robots(): MetadataRoute.Robots {
  const base = clientEnv.NEXT_PUBLIC_APP_URL
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Signed-in areas, auth flows and APIs. "/class$" and "/class/" (not "/class")
      // so the public /classes catalog stays crawlable.
      disallow: [
        "/student",
        "/class$",
        "/class/",
        "/admin",
        "/api/",
        "/auth/",
        "/login",
        "/forgot-password",
        "/reset-password",
        "/unsubscribe",
        "/design",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  }
}
