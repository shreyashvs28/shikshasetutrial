"use client"

import { useRef } from "react"

import { TextField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import { formatINR } from "@/lib/format"
import { PAYOUT_MIN_PAISE } from "@/lib/payouts"
import { requestPayoutAction } from "@/server/wallet/actions"

/** "Withdraw to UPI": asks ClassRefer to send available wallet money to a UPI ID. */
export function WithdrawForm({ availablePaise }: { availablePaise: number }) {
  const [state, formAction, pending] = useToastAction(requestPayoutAction)
  const formRef = useRef<HTMLFormElement>(null)
  const { errors, values, message, formKey } = useFormFeedback(state, formRef)

  return (
    <form key={formKey} ref={formRef} action={formAction} noValidate className="grid gap-3">
      {message ? <FormAlert>{message}</FormAlert> : null}
      <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
        <TextField
          label="Amount (₹)"
          name="amount"
          inputMode="numeric"
          autoComplete="off"
          defaultValue={values.amount ?? String(Math.floor(availablePaise / 100))}
          error={errors.amount}
          inputClassName="tabular-nums"
        />
        <TextField
          label="Your UPI ID"
          name="upiId"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="yourname@okaxis"
          defaultValue={values.upiId ?? ""}
          error={errors.upiId}
        />
      </div>
      <p className="text-meta leading-snug text-muted-foreground">
        At least {formatINR(PAYOUT_MIN_PAISE)}. The ClassRefer team sends it by UPI and tells you
        the bank reference. Use a UPI ID in your own name.
      </p>
      <Button type="submit" variant="brand" loading={pending} className="w-fit">
        Withdraw to UPI
      </Button>
    </form>
  )
}
