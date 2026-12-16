"use client"

import { FlagIcon } from "lucide-react"
import { useRef } from "react"

import { TextareaField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import { FRAUD_SUMMARY_LENGTH } from "@/lib/fraud"
import { raiseFlagAction } from "@/server/admin/actions"

/** "Flag for review": puts an admission, class, payout or referral in the fraud queue. */
export function RaiseFlagForm({
  subjectType,
  subjectId,
}: {
  subjectType: "ENROLLMENT" | "CLASS" | "PAYOUT" | "REFERRAL"
  subjectId: string
}) {
  const [state, formAction, pending] = useToastAction(raiseFlagAction)
  const formRef = useRef<HTMLFormElement>(null)
  const { errors, values, message, formKey } = useFormFeedback(state, formRef)

  return (
    <form key={formKey} ref={formRef} action={formAction} noValidate className="grid gap-3">
      {message ? <FormAlert>{message}</FormAlert> : null}
      <input type="hidden" name="subjectType" value={subjectType} />
      <input type="hidden" name="subjectId" value={subjectId} />
      <TextareaField
        label="What looks wrong?"
        name="summary"
        rows={3}
        maxLength={FRAUD_SUMMARY_LENGTH.max}
        defaultValue={values.summary ?? ""}
        error={errors.summary}
        hint="It goes to the fraud queue, where an admin dismisses or confirms it."
      />
      <Button type="submit" variant="outline" loading={pending} className="w-fit">
        <FlagIcon aria-hidden />
        Flag for review
      </Button>
    </form>
  )
}
