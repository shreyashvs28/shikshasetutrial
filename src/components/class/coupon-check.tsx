"use client"

import { ArrowRightIcon, BadgeCheckIcon, PhoneIcon, SearchIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"
import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react"
import { toast } from "sonner"

import { StatusPill } from "@/components/brand/status-pill"
import { FormAlert } from "@/components/forms/form-alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { normalizeCouponCode } from "@/lib/codes"
import { COUPON_STATUS_META } from "@/lib/coupon-status"
import { formatDateTime, formatINR, formatPercentFromBps } from "@/lib/format"
import {
  checkCouponAction,
  type CouponCheckResult,
  type LeadActionState,
  updateLeadStatusAction,
} from "@/server/class/actions"
import type { CouponCheck as CouponCheckData } from "@/server/class/leads"

const DEBOUNCE_MS = 200

/**
 * The front desk's coupon check. As soon as a full code is typed or pasted (or the QR
 * link opens this page), it shows who the coupon belongs to, the course, the discount
 * locked on the coupon and the fee to charge, and lets staff mark it applied after
 * checking an ID. Without JavaScript the form submits to /class/verify instead.
 */
export function CouponCheck({
  initialCode = "",
  initialResult = null,
  autoFocus = false,
}: {
  initialCode?: string
  initialResult?: CouponCheckResult | null
  autoFocus?: boolean
}) {
  const inputId = useId()
  const [value, setValue] = useState(initialCode)
  const [result, setResult] = useState<CouponCheckResult | null>(initialResult)
  const [checking, startChecking] = useTransition()
  const latest = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  function check(code: string) {
    const request = ++latest.current
    startChecking(async () => {
      const next = await checkCouponAction(code)
      // A slower, older answer never replaces a newer one.
      if (request === latest.current) setResult(next)
    })
  }

  useEffect(() => () => clearTimeout(timer.current), [])

  function onChange(next: string) {
    setValue(next)
    clearTimeout(timer.current)
    const code = normalizeCouponCode(next)
    if (code) {
      timer.current = setTimeout(() => check(code), DEBOUNCE_MS)
    } else {
      latest.current++
      setResult(null)
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    clearTimeout(timer.current)
    const code = normalizeCouponCode(value)
    if (code) check(code)
    else setResult({ status: "invalid" })
  }

  return (
    <div className="grid gap-4">
      <form
        action="/class/verify"
        method="get"
        onSubmit={onSubmit}
        className="grid gap-2"
        role="search"
      >
        <Label htmlFor={inputId}>Coupon code</Label>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-0 flex-1 basis-56">
            <Input
              id={inputId}
              name="code"
              value={value}
              onChange={(event) => onChange(event.target.value)}
              placeholder="CR-7KQ4M-9XT2B"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              autoFocus={autoFocus}
              maxLength={200}
              aria-describedby={`${inputId}-hint`}
              className="pr-10 font-mono tracking-wider uppercase"
            />
            {checking ? (
              <span className="absolute inset-y-0 right-3 grid place-items-center text-muted-foreground">
                <Spinner />
                <span className="sr-only">Checking</span>
              </span>
            ) : null}
          </div>
          <Button type="submit" variant="outline">
            <SearchIcon aria-hidden />
            Check
          </Button>
        </div>
        <p id={`${inputId}-hint`} className="text-meta text-muted-foreground">
          Type or paste the code from the student’s coupon. It’s checked as soon as it’s complete.
        </p>
      </form>

      <div aria-live="polite" className="grid">
        {result?.status === "found" ? (
          <CheckedCoupon
            key={`${result.lead.enrollmentId}:${result.lead.status}`}
            lead={result.lead}
            onChanged={() => check(result.lead.code)}
          />
        ) : null}
        {result?.status === "not-found" ? (
          <FormAlert title={`No coupon ${result.code} for your class`}>
            Check the code, or ask the student to open the coupon in their ClassRefer account. A
            coupon only works at the class it was issued for.
          </FormAlert>
        ) : null}
        {/* Only set by pressing Check or opening ?code=; typing a partial code clears it. */}
        {result?.status === "invalid" ? (
          <FormAlert title="That isn’t a ClassRefer coupon code">
            Codes look like CR-7KQ4M-9XT2B: “CR” and ten letters or digits.
          </FormAlert>
        ) : null}
        {result?.status === "limited" ? (
          <FormAlert title="Too many checks in a minute">Wait a moment, then try again.</FormAlert>
        ) : null}
      </div>
    </div>
  )
}

const INITIAL: LeadActionState = { status: "idle" }

function CheckedCoupon({ lead, onChanged }: { lead: CouponCheckData; onChanged: () => void }) {
  const [state, formAction, pending] = useActionState(updateLeadStatusAction, INITIAL)
  const checkboxId = useId()
  const canApply = lead.next.includes("APPLIED")
  const leadHref = `/class/admissions/${lead.enrollmentId}` as Route

  // Re-check once per successful change, so the card shows the new status.
  const handled = useRef(0)
  useEffect(() => {
    if (state.status !== "success" || handled.current === state.submittedAt) return
    handled.current = state.submittedAt
    toast.success(state.message)
    onChanged()
  }, [state, onChanged])

  return (
    <article
      aria-label={`Coupon ${lead.code}`}
      className="grid gap-5 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-sm tracking-[0.12em] text-muted-foreground">{lead.code}</p>
          <p className="mt-1 text-lg font-semibold">{lead.studentName}</p>
          <p className="text-sm text-muted-foreground">{lead.courseTitle}</p>
          {lead.phone ? (
            <a
              href={`tel:${lead.phone.replace(/\s/g, "")}`}
              className="mt-1 inline-flex items-center gap-1.5 rounded-sm text-sm underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              <PhoneIcon className="size-3.5" aria-hidden />
              {lead.phone}
            </a>
          ) : null}
        </div>
        <StatusPill status={lead.status} />
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-muted/60 p-4 sm:grid-cols-4">
        <div>
          <dt className="text-meta text-muted-foreground">Course fee</dt>
          <dd className="mt-1 tabular-nums line-through decoration-muted-foreground/60">
            {formatINR(lead.baseFeePaise)}
          </dd>
        </div>
        <div>
          <dt className="text-meta text-muted-foreground">
            Locked discount ({formatPercentFromBps(lead.discountBps)})
          </dt>
          <dd className="mt-1 font-medium text-success tabular-nums">
            −{formatINR(lead.discountPaise)}
          </dd>
        </div>
        <div>
          <dt className="text-meta text-muted-foreground">Charge the student</dt>
          <dd className="mt-1 font-display text-xl font-semibold tabular-nums">
            {formatINR(lead.finalFeePaise)}
          </dd>
        </div>
        <div>
          <dt className="text-meta text-muted-foreground">Valid until</dt>
          <dd className="mt-1 text-sm">{formatDateTime(lead.expiresAt)}</dd>
        </div>
      </dl>

      {lead.status === "EXPIRED" ? (
        <FormAlert title="Expired, so it can’t be applied">
          The student can get a new coupon for this course from their ClassRefer account.
        </FormAlert>
      ) : null}

      {canApply ? (
        <form action={formAction} className="grid gap-3">
          {state.status === "error" ? (
            <FormAlert>
              {state.fieldErrors?.idChecked ?? state.message ?? "Something went wrong. Try again."}
            </FormAlert>
          ) : null}
          <input type="hidden" name="enrollmentId" value={lead.enrollmentId} />
          <input type="hidden" name="from" value="COUPON_ISSUED" />
          <div className="flex items-start gap-3 rounded-lg border border-border bg-background p-3.5">
            <input
              id={checkboxId}
              type="checkbox"
              name="idChecked"
              className="mt-0.5 size-4 shrink-0 accent-brand"
            />
            <label htmlFor={checkboxId} className="text-sm leading-snug">
              I’ve checked a photo ID. The name on it matches{" "}
              <span className="font-medium">{lead.studentName}</span>.
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" name="to" value="APPLIED" variant="brand" loading={pending}>
              <BadgeCheckIcon aria-hidden />
              Mark applied
            </Button>
            <Link
              href={leadHref}
              className="inline-flex items-center gap-1 rounded-sm text-sm font-medium underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              Open lead
              <ArrowRightIcon className="size-4" aria-hidden />
            </Link>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {state.status === "success"
              ? state.message
              : lead.status === "EXPIRED"
                ? ""
                : COUPON_STATUS_META[lead.status].description}
          </p>
          <Button variant="outline" nativeButton={false} render={<Link href={leadHref} />}>
            Open lead
            <ArrowRightIcon aria-hidden />
          </Button>
        </div>
      )}
    </article>
  )
}
