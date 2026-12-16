"use client"

import { CheckIcon, XIcon } from "lucide-react"
import { useRef } from "react"

import { CheckboxField, TextareaField, TextField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import { formatINR } from "@/lib/format"
import { markPayoutPaidAction, rejectPayoutAction } from "@/server/admin/actions"

/**
 * Review of one waiting payout: record the bank reference once the money is sent, or
 * reject it with a reason (the money goes back to the student's wallet).
 */
export function PayoutReview({
  payoutId,
  amountPaise,
  upiId,
}: {
  payoutId: string
  amountPaise: number
  upiId: string
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <MarkPaidForm payoutId={payoutId} amountPaise={amountPaise} upiId={upiId} />
      <RejectForm payoutId={payoutId} />
    </div>
  )
}

function MarkPaidForm({
  payoutId,
  amountPaise,
  upiId,
}: {
  payoutId: string
  amountPaise: number
  upiId: string
}) {
  const [state, formAction, pending] = useToastAction(markPayoutPaidAction)
  const formRef = useRef<HTMLFormElement>(null)
  const { errors, values, message, formKey } = useFormFeedback(state, formRef)
  return (
    <form
      key={formKey}
      ref={formRef}
      action={formAction}
      noValidate
      className="grid content-start gap-3 rounded-lg border border-border bg-background p-4"
    >
      <p className="text-sm font-medium">Paid</p>
      {message ? <FormAlert>{message}</FormAlert> : null}
      <input type="hidden" name="payoutId" value={payoutId} />
      <TextField
        label="Bank reference (UTR)"
        name="reference"
        autoComplete="off"
        spellCheck={false}
        maxLength={40}
        defaultValue={values.reference ?? ""}
        error={errors.reference}
        hint="From your bank or UPI app after sending."
        inputClassName="font-mono"
      />
      <CheckboxField
        name="confirmSent"
        defaultChecked={values.confirmSent === "on"}
        error={errors.confirmSent}
        label={`I've sent ${formatINR(amountPaise)} to ${upiId}.`}
      />
      <Button type="submit" variant="brand" size="sm" loading={pending} className="w-fit">
        <CheckIcon aria-hidden />
        Mark as paid
      </Button>
    </form>
  )
}

function RejectForm({ payoutId }: { payoutId: string }) {
  const [state, formAction, pending] = useToastAction(rejectPayoutAction)
  const formRef = useRef<HTMLFormElement>(null)
  const { errors, values, message, formKey } = useFormFeedback(state, formRef)
  return (
    <form
      key={formKey}
      ref={formRef}
      action={formAction}
      noValidate
      className="grid content-start gap-3 rounded-lg border border-border bg-background p-4"
    >
      <p className="text-sm font-medium">Not paid</p>
      {message ? <FormAlert>{message}</FormAlert> : null}
      <input type="hidden" name="payoutId" value={payoutId} />
      <TextareaField
        label="Reason for the student"
        name="note"
        rows={3}
        maxLength={500}
        defaultValue={values.note ?? ""}
        error={errors.note}
        hint="They see this. The money goes back to their wallet."
      />
      <Button type="submit" variant="destructive" size="sm" disabled={pending} className="w-fit">
        <XIcon aria-hidden />
        Reject
      </Button>
    </form>
  )
}
