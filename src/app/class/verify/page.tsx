import type { Metadata } from "next"
import { after } from "next/server"
import { Suspense } from "react"

import { CouponCheck } from "@/components/class/coupon-check"
import { PageHeader } from "@/components/layout/app-shell"
import { Card, CardContent } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { firstParam } from "@/lib/search-params"
import { recordActivity, requestInfo } from "@/server/activity"
import type { CouponCheckResult } from "@/server/class/actions"
import { checkCoupon } from "@/server/class/leads"
import { couponLookupEntry } from "@/server/class/lookups"
import { getClassScope } from "@/server/class/scope"
import { db } from "@/server/db"
import { consumeFixedWindow, rateLimitKey } from "@/server/rate-limit"

export const metadata: Metadata = { title: "Verify a coupon" }

export default function VerifyCouponPage(props: PageProps<"/class/verify">) {
  return (
    <div className="page-narrow stack-6">
      <PageHeader
        title="Verify a coupon"
        description="Scan the QR code on the student’s coupon with your phone camera, or type the code shown under it."
      />
      <Suspense
        fallback={
          <LoadingRegion label="Loading coupon">
            <Skeleton className="h-64 rounded-xl" />
          </LoadingRegion>
        }
      >
        <Verify {...props} />
      </Suspense>
    </div>
  )
}

/** Same limit as the instant check, so opening ?code= links can't be used to guess codes. */
const CHECK_LIMIT = { windowSeconds: 60, max: 60 }

async function Verify({ searchParams }: PageProps<"/class/verify">) {
  const scope = await getClassScope()
  const typed = (firstParam((await searchParams).code) ?? "").slice(0, 200)

  let initial: CouponCheckResult | null = null
  if (typed) {
    const limit = await consumeFixedWindow(
      rateLimitKey("user:coupon-check", scope.userId),
      CHECK_LIMIT,
    )
    if (!limit.allowed) {
      initial = { status: "limited" }
    } else {
      const { code, lead } = await checkCoupon(scope, typed, new Date())
      initial = !code
        ? { status: "invalid" }
        : lead
          ? { status: "found", lead }
          : { status: "not-found", code }
      if (code) {
        // Request details are read now; the write happens after the response.
        const info = await requestInfo()
        const entry = { ...couponLookupEntry(scope, code, lead, "link"), ...info }
        after(() =>
          recordActivity(db, entry).catch((error: unknown) =>
            console.error("[activity] coupon lookup not recorded", error),
          ),
        )
      }
    }
  }

  return (
    <Card size="sm">
      <CardContent>
        <CouponCheck initialCode={typed} initialResult={initial} autoFocus={!typed} />
      </CardContent>
    </Card>
  )
}
