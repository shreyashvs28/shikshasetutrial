import { ShieldCheckIcon } from "lucide-react"
import type { Metadata } from "next"

import { PublicCouponCheck } from "@/components/coupons/public-coupon-check"
import { Eyebrow } from "@/components/layout/app-shell"
import { Card, CardContent } from "@/components/ui/card"
import { siteConfig } from "@/config/site"

export const metadata: Metadata = {
  title: "Check a coupon",
  description: `Type a ${siteConfig.name} coupon code to see whether it's valid, in use, used or no longer usable.`,
  alternates: { canonical: "/verify-coupon" },
}

/**
 * Public coupon status check, for transparency: a parent, a student or anyone at a
 * class can confirm a coupon is real and see where it stands. Only the status is shown.
 */
export default function VerifyCouponPage() {
  return (
    <div className="page-container grid justify-items-center py-14 sm:py-20">
      <div className="grid w-full max-w-xl gap-8">
        <div className="grid gap-3">
          <Eyebrow>
            <ShieldCheckIcon aria-hidden />
            Coupon check
          </Eyebrow>
          <h1 className="font-display text-title font-medium text-balance">Check a coupon</h1>
          <p className="text-pretty text-muted-foreground">
            Type the code from a {siteConfig.name} coupon to see whether it&apos;s real and where it
            stands. You&apos;ll see its status only. We never show who it belongs to, the class, the
            course or the fee.
          </p>
        </div>
        <Card>
          <CardContent>
            <PublicCouponCheck />
          </CardContent>
        </Card>
        <p className="text-meta leading-relaxed text-muted-foreground">
          Classes check a student&apos;s coupon in their own dashboard, which also shows the fee to
          charge. A coupon works once, at the class it was issued for.
        </p>
      </div>
    </div>
  )
}
