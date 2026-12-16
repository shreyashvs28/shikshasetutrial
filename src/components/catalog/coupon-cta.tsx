"use client"

import { TicketIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"
import { useActionState } from "react"

import { TextField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { Button } from "@/components/ui/button"
import { loginPath } from "@/lib/auth-routes"
import type { CatalogViewer } from "@/server/auth/viewer"
import { getCouponAction, type GetCouponState } from "@/server/coupons/actions"

import { useCourseSelection } from "./course-selection"

const INITIAL: GetCouponState = { status: "idle" }

/**
 * The page's main call to action, for whichever course the calculator shows:
 * guests sign up (and come back here), students get a coupon (or open the one they
 * have), class and admin accounts see why they can't. A student's first coupon also
 * asks for their mobile number, which the class sees.
 */
export function CouponCta({
  classSlug,
  partnerName,
  discountBps,
  viewer,
}: {
  classSlug: string
  partnerName: string
  discountBps: number
  viewer: CatalogViewer
}) {
  const { selected } = useCourseSelection()
  const [state, formAction, pending] = useActionState(getCouponAction, INITIAL)
  const returnTo = `/classes/${classSlug}?${new URLSearchParams({ course: selected.slug })}`

  if (viewer.kind === "guest") {
    return (
      <div className="grid gap-2">
        <Button
          size="lg"
          variant="brand"
          className="w-full"
          nativeButton={false}
          render={
            <Link
              href={`/signup?${new URLSearchParams({ next: returnTo })}` as Route}
              prefetch={false}
            />
          }
        >
          <TicketIcon aria-hidden />
          Get my coupon
        </Button>
        <p className="text-center text-meta text-muted-foreground">
          Free student account needed.{" "}
          <Link
            href={loginPath({ next: returnTo })}
            prefetch={false}
            className="font-medium text-foreground underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            Sign in
          </Link>{" "}
          if you have one.
        </p>
      </div>
    )
  }

  if (viewer.kind === "staff") {
    return (
      <div className="grid gap-2">
        <Button size="lg" className="w-full" disabled>
          <TicketIcon aria-hidden />
          Get my coupon
        </Button>
        <p className="text-center text-meta text-muted-foreground">
          Coupons are for student accounts. You’re signed in with a{" "}
          {viewer.role === "ADMIN" ? "admin" : "class"} account.
        </p>
      </div>
    )
  }

  const openCoupon = viewer.activeCoupons[selected.id]
  if (openCoupon) {
    return (
      <div className="grid gap-2">
        <Button
          size="lg"
          variant="outline"
          className="w-full"
          nativeButton={false}
          render={<Link href={`/student/coupons/${openCoupon}` as Route} />}
        >
          <TicketIcon aria-hidden />
          View my coupon
        </Button>
        <p className="text-center text-meta text-muted-foreground">
          You already have a coupon for this course.
        </p>
      </div>
    )
  }

  const phoneError = state.status === "error" && state.field === "phone" ? state.message : undefined
  return (
    <form
      // A new key after every response re-applies the typed number (React resets forms).
      key={state.status === "idle" ? "initial" : state.submittedAt}
      action={formAction}
      // The server explains a missing or wrong number in the app's own words.
      noValidate
      className="grid gap-3"
    >
      {state.status === "error" && !phoneError ? <FormAlert>{state.message}</FormAlert> : null}
      <input type="hidden" name="classSlug" value={classSlug} />
      <input type="hidden" name="courseSlug" value={selected.slug} />
      <input type="hidden" name="courseId" value={selected.id} />
      {/* The price shown here. The database refuses the coupon if it has changed since. */}
      <input type="hidden" name="baseFeePaise" value={selected.baseFeePaise} />
      <input type="hidden" name="discountBps" value={discountBps} />
      <input type="hidden" name="finalFeePaise" value={selected.finalFeePaise} />
      {viewer.hasPhone ? null : (
        <TextField
          label="Your mobile number"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="98220 12345"
          maxLength={20}
          required
          defaultValue={state.status === "error" ? (state.phone ?? "") : ""}
          error={phoneError}
          hint="Asked once. The class calls you on it about your admission."
        />
      )}
      <Button type="submit" size="lg" variant="brand" className="w-full" loading={pending}>
        <TicketIcon aria-hidden />
        Get my coupon
      </Button>
      <p className="text-center text-meta leading-snug text-muted-foreground">
        {partnerName} will see your name and phone number.
      </p>
    </form>
  )
}
