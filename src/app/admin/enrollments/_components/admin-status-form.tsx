"use client"

import { useRef } from "react"

import { TextareaField, TextField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import { rupeesInput } from "@/lib/class-leads"
import { COUPON_STATUS_META, type CouponStatus } from "@/lib/coupon-status"
import { formatINR } from "@/lib/format"
import { adminTransitionAction } from "@/server/admin/actions"

const BUTTON_LABEL: Partial<Record<CouponStatus, string>> = {
  APPLIED: "Mark applied",
  ADMITTED: "Mark admitted",
  FEE_PAID: "Record fee paid",
  REJECTED: "Mark declined",
  CANCELLED: "Cancel",
}

/**
 * An admin override of a coupon's status. Every admin change needs a note (the student
 * is told about it), and goes through the same state machine as the class's changes.
 */
export function AdminStatusForm({
  enrollmentId,
  status,
  next,
  finalFeePaise,
}: {
  enrollmentId: string
  status: CouponStatus
  next: CouponStatus[]
  finalFeePaise: number
}) {
  const [state, formAction, pending] = useToastAction(adminTransitionAction)
  const formRef = useRef<HTMLFormElement>(null)
  const { errors, values, message, formKey } = useFormFeedback(state, formRef)

  return (
    <form key={formKey} ref={formRef} action={formAction} noValidate className="grid gap-4">
      {message ? <FormAlert>{message}</FormAlert> : null}
      <input type="hidden" name="enrollmentId" value={enrollmentId} />
      <input type="hidden" name="from" value={status} />

      {next.includes("FEE_PAID") ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Amount collected (₹)"
            name="amount"
            inputMode="decimal"
            defaultValue={values.amount ?? rupeesInput(finalFeePaise)}
            error={errors.amount}
            hint={`Only for "Record fee paid". The coupon fee is ${formatINR(finalFeePaise)}.`}
          />
          <TextField
            label="Receipt number"
            name="receiptNumber"
            maxLength={64}
            defaultValue={values.receiptNumber ?? ""}
            error={errors.receiptNumber}
          />
        </div>
      ) : null}

      <TextareaField
        label="Note"
        name="note"
        rows={3}
        maxLength={1000}
        defaultValue={values.note ?? ""}
        error={errors.note}
        hint="Required. Saved in the coupon's history, which the class can read, and in the audit log. The student is notified."
      />

      {status === "FEE_PAID" && next.includes("CANCELLED") ? (
        <p className="rounded-lg bg-warning/10 px-3 py-2.5 text-meta leading-snug text-foreground/90">
          Cancelling a fee-paid admission removes its commission from the statement, and voids the
          referral it earned (the reward is taken back if it&apos;s still in the wallet). Use it for
          refunds and fraud.
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {next.map((to) => (
          <Button
            key={to}
            type="submit"
            name="to"
            value={to}
            variant={to === "CANCELLED" || to === "REJECTED" ? "destructive" : "outline"}
            disabled={pending}
          >
            {BUTTON_LABEL[to] ?? COUPON_STATUS_META[to].label}
          </Button>
        ))}
      </div>
    </form>
  )
}
