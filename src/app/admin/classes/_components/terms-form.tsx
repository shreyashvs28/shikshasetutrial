"use client"

import { ArrowRightIcon } from "lucide-react"
import { useId, useRef, useState } from "react"

import { TextareaField, TextField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { formatINR, formatPercentFromBps } from "@/lib/format"
import { COMMISSION_BPS_RANGE, computeCouponPricing, DISCOUNT_BPS_RANGE } from "@/lib/pricing"
import { bpsInput, parsePercentToBps, VALIDITY_DAYS_RANGE } from "@/lib/validation/admin"
import { changeTermsAction } from "@/server/admin/class-actions"

type Terms = { discountBps: number; commissionBps: number; couponValidityDays: number }

function inRange(value: number | null, range: { min: number; max: number }) {
  return value !== null && value >= range.min && value <= range.max ? value : null
}

/**
 * Changes a class's discount, commission and coupon validity for coupons issued from
 * now on. Shows what a sample course would cost before and after, and how many open
 * coupons keep the current terms, before anything is saved.
 */
export function TermsForm({
  partnerId,
  current,
  courses,
  openCoupons,
}: {
  partnerId: string
  current: Terms
  courses: { id: string; title: string; baseFeePaise: number }[]
  openCoupons: number
}) {
  const [state, formAction, pending] = useToastAction(changeTermsAction)
  const formRef = useRef<HTMLFormElement>(null)
  const { errors, values, message, formKey } = useFormFeedback(state, formRef)
  const sampleId = useId()
  const [discount, setDiscount] = useState(values.discountBps ?? bpsInput(current.discountBps))
  const [commission, setCommission] = useState(
    values.commissionBps ?? bpsInput(current.commissionBps),
  )
  const [validity, setValidity] = useState(
    values.couponValidityDays ?? String(current.couponValidityDays),
  )
  const [sample, setSample] = useState(courses[0]?.id ?? "")

  const nextDiscount = inRange(parsePercentToBps(discount), DISCOUNT_BPS_RANGE)
  const nextCommission = inRange(parsePercentToBps(commission), COMMISSION_BPS_RANGE)
  const days = /^\d{1,2}$/.test(validity.trim()) ? Number(validity) : null
  const nextValidity = inRange(days, VALIDITY_DAYS_RANGE)
  const course = courses.find((item) => item.id === sample) ?? courses[0]
  const changed =
    nextDiscount !== current.discountBps ||
    nextCommission !== current.commissionBps ||
    nextValidity !== current.couponValidityDays

  const before = course
    ? computeCouponPricing({
        baseFeePaise: course.baseFeePaise,
        discountBps: current.discountBps,
        commissionBps: current.commissionBps,
      })
    : null
  const after =
    course && nextDiscount !== null && nextCommission !== null
      ? computeCouponPricing({
          baseFeePaise: course.baseFeePaise,
          discountBps: nextDiscount,
          commissionBps: nextCommission,
        })
      : null

  return (
    <form key={formKey} ref={formRef} action={formAction} noValidate className="grid gap-5">
      {message ? <FormAlert>{message}</FormAlert> : null}
      <input type="hidden" name="partnerId" value={partnerId} />
      <input type="hidden" name="expectedDiscountBps" value={current.discountBps} />
      <input type="hidden" name="expectedCommissionBps" value={current.commissionBps} />
      <input type="hidden" name="expectedValidityDays" value={current.couponValidityDays} />

      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          label="Student discount (%)"
          name="discountBps"
          inputMode="decimal"
          value={discount}
          onChange={(event) => setDiscount(event.target.value)}
          error={errors.discountBps}
          hint="0.01 to 75"
        />
        <TextField
          label="Commission (%)"
          name="commissionBps"
          inputMode="decimal"
          value={commission}
          onChange={(event) => setCommission(event.target.value)}
          error={errors.commissionBps}
          hint="0 to 50, of the fee after discount"
        />
        <TextField
          label="Coupon validity (days)"
          name="couponValidityDays"
          inputMode="numeric"
          value={validity}
          onChange={(event) => setValidity(event.target.value)}
          error={errors.couponValidityDays}
          hint="1 to 90"
        />
      </div>

      <section
        aria-label="What changes"
        className="grid gap-3 rounded-lg border border-border bg-muted/40 p-4"
      >
        <p className="text-sm font-medium">What changes</p>
        {course && before ? (
          <>
            {courses.length > 1 ? (
              <div className="grid gap-1.5">
                <Label htmlFor={sampleId} className="text-meta font-normal text-muted-foreground">
                  Sample course
                </Label>
                <NativeSelect
                  id={sampleId}
                  value={sample}
                  onChange={(event) => setSample(event.target.value)}
                >
                  {courses.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title} ({formatINR(item.baseFeePaise)})
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : (
              <p className="text-meta text-muted-foreground">
                {course.title}, fee {formatINR(course.baseFeePaise)}
              </p>
            )}
            <dl className="grid gap-2 text-sm tabular-nums">
              <Comparison
                label="Student pays"
                before={formatINR(before.finalFeePaise)}
                after={after ? formatINR(after.finalFeePaise) : "—"}
              />
              <Comparison
                label="Student saves"
                before={`${formatINR(before.discountPaise)} (${formatPercentFromBps(current.discountBps)})`}
                after={
                  after && nextDiscount !== null
                    ? `${formatINR(after.discountPaise)} (${formatPercentFromBps(nextDiscount)})`
                    : "—"
                }
              />
              <Comparison
                label="ClassRefer commission"
                before={formatINR(before.commissionPaise)}
                after={after ? formatINR(after.commissionPaise) : "—"}
              />
              <Comparison
                label="Coupon valid for"
                before={`${current.couponValidityDays} days`}
                after={nextValidity !== null ? `${nextValidity} days` : "—"}
              />
            </dl>
          </>
        ) : (
          <p className="text-meta text-muted-foreground">Add a course to see a sample fee.</p>
        )}
        <p className="text-meta leading-snug text-muted-foreground">
          Applies to coupons issued from now on.{" "}
          {openCoupons > 0
            ? `${openCoupons} open coupon${openCoupons === 1 ? "" : "s"} keep${openCoupons === 1 ? "s" : ""} the current terms.`
            : "No open coupons use the current terms."}{" "}
          The class page updates at once.
        </p>
      </section>

      <TextareaField
        label="Reason"
        name="reason"
        rows={2}
        maxLength={1000}
        defaultValue={values.reason ?? ""}
        error={errors.reason}
        hint="Saved in the audit log, e.g. “Class asked for 12% from the new term.”"
      />

      <Button type="submit" variant="brand" loading={pending} disabled={!changed} className="w-fit">
        Apply to new coupons
      </Button>
    </form>
  )
}

function Comparison({ label, before, after }: { label: string; before: string; after: string }) {
  const same = before === after
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap items-baseline justify-end gap-1.5 text-right">
        {same ? (
          <span>{after}</span>
        ) : (
          <>
            <span className="text-muted-foreground line-through">{before}</span>
            <ArrowRightIcon className="size-3 self-center text-muted-foreground" aria-label="to" />
            <span className="font-semibold">{after}</span>
          </>
        )}
      </dd>
    </div>
  )
}
