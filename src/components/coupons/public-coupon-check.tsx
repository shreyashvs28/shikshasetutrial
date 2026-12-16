"use client"

import { SearchIcon } from "lucide-react"
import { useActionState, useState } from "react"

import { StatusPill } from "@/components/brand/status-pill"
import { TextField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { Button } from "@/components/ui/button"
import type { CouponStatus } from "@/generated/prisma/enums"
import {
  checkPublicCouponAction,
  type PublicCouponCheckState,
} from "@/server/coupons/public-actions"

/** What each status means to someone checking a coupon they were shown. */
const PUBLIC_MEANING: Record<CouponStatus, { headline: string; body: string }> = {
  COUPON_ISSUED: {
    headline: "Valid and not used yet",
    body: "It can be used once, at the class it was issued for, before it expires.",
  },
  APPLIED: {
    headline: "In use",
    body: "The class has checked this coupon. It can't be used anywhere else.",
  },
  ADMITTED: {
    headline: "In use",
    body: "The class has confirmed the admission. It can't be used anywhere else.",
  },
  FEE_PAID: {
    headline: "Used",
    body: "The fee was paid at the lower price. A coupon works only once.",
  },
  REJECTED: {
    headline: "Can't be used",
    body: "The class declined the application this coupon was for.",
  },
  EXPIRED: { headline: "Can't be used", body: "It wasn't used before its expiry date." },
  CANCELLED: { headline: "Can't be used", body: "This coupon was cancelled." },
}

/**
 * Anyone can type a code and see its status, and nothing else: not whose coupon it is,
 * the class, the course or the fee. Needs JavaScript: the page is prerendered, so a
 * plain form post can't show the answer, and a GET would put the code in the URL.
 */
export function PublicCouponCheck() {
  const [state, formAction, pending] = useActionState<PublicCouponCheckState, FormData>(
    checkPublicCouponAction,
    { status: "idle" },
  )
  const [code, setCode] = useState("")

  return (
    <div className="grid gap-5">
      <noscript>
        {/* Without JavaScript the form can't show an answer, so it's hidden. */}
        <style>{"[data-public-coupon-form]{display:none}"}</style>
        <FormAlert tone="info" title="Turn on JavaScript to check a coupon">
          The check runs in your browser, so the code never appears in the page address.
        </FormAlert>
      </noscript>
      <form
        action={formAction}
        className="grid gap-3"
        role="search"
        aria-label="Check a coupon"
        data-public-coupon-form=""
      >
        <TextField
          label="Coupon code"
          name="code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="CR-7KQ4M-9XT2B"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={200}
          required
          hint="The code under the QR code on the coupon. Dashes and spaces don't matter."
          error={state.status === "invalid" ? "Coupon codes look like CR-7KQ4M-9XT2B." : undefined}
          inputClassName="font-mono tracking-wider uppercase"
        />
        <Button type="submit" variant="brand" loading={pending} className="w-fit">
          <SearchIcon aria-hidden />
          Check coupon
        </Button>
      </form>

      {/* One polite live region for every answer; the messages inside don't announce
          on their own, so each answer is read once. */}
      <div role="status" aria-atomic="true" data-coupon-result-region="">
        {state.status === "found" ? (
          <div
            className="grid animate-in gap-3 rounded-xl border border-border bg-card p-5 duration-300 ease-out-quint fade-in slide-in-from-bottom-1"
            data-testid="coupon-result"
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-sm tracking-wider">{state.code}</span>
              <StatusPill status={state.couponStatus} />
            </div>
            <p className="text-lg font-semibold tracking-tight">
              {PUBLIC_MEANING[state.couponStatus].headline}
            </p>
            <p className="text-sm text-muted-foreground">
              {PUBLIC_MEANING[state.couponStatus].body}
            </p>
          </div>
        ) : state.status === "not-found" ? (
          <FormAlert tone="info" title="No coupon has this code" announce={false}>
            Check it against the coupon: <span className="font-mono">{state.code}</span>. Codes
            start with CR- and have 10 letters and digits after that.
          </FormAlert>
        ) : state.status === "limited" ? (
          <FormAlert title="Too many checks" announce={false}>
            You&apos;ve checked a lot of codes. Wait a minute and try again.
          </FormAlert>
        ) : null}
      </div>
    </div>
  )
}
