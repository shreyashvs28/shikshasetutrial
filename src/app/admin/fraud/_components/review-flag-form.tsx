"use client"

import { useRef, useState } from "react"

import { CheckboxField, TextareaField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import { formatINR } from "@/lib/format"
import { FRAUD_NOTE_MAX } from "@/lib/fraud"
import { cn } from "@/lib/utils"
import { reviewFlagAction } from "@/server/admin/actions"

export type AvailableFixes = {
  cancelAdmission: { commissionPaise: number } | null
  voidReferral: { referralId: string; status: string } | null
  suspendClass: { name: string } | null
}

const OUTCOMES = [
  {
    value: "DISMISSED",
    label: "Dismiss",
    description: "Checked, and it's fine. Nothing changes.",
  },
  {
    value: "CONFIRMED",
    label: "Confirm",
    description: "It's a real problem. Apply fixes below if they're needed.",
  },
] as const

/** Closes a fraud flag as dismissed or confirmed, with a note and optional fixes. */
export function ReviewFlagForm({ flagId, fixes }: { flagId: string; fixes: AvailableFixes }) {
  const [state, formAction, pending] = useToastAction(reviewFlagAction)
  const formRef = useRef<HTMLFormElement>(null)
  const { errors, values, message, formKey } = useFormFeedback(state, formRef)
  const [outcome, setOutcome] = useState(values.outcome ?? "")
  const anyFix = Boolean(fixes.cancelAdmission || fixes.voidReferral || fixes.suspendClass)

  return (
    <form key={formKey} ref={formRef} action={formAction} noValidate className="grid gap-5">
      {message ? <FormAlert>{message}</FormAlert> : null}
      <input type="hidden" name="flagId" value={flagId} />

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Decision</legend>
        {OUTCOMES.map((option) => (
          <label
            key={option.value}
            className={cn(
              "flex cursor-pointer gap-3 rounded-lg border border-input bg-card p-3 text-sm shadow-xs transition-colors dark:bg-input/20",
              "has-checked:border-brand has-checked:bg-brand/6 has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-ring",
            )}
          >
            <input
              type="radio"
              name="outcome"
              value={option.value}
              defaultChecked={outcome === option.value}
              onChange={() => setOutcome(option.value)}
              aria-describedby={errors.outcome ? `${flagId}-outcome-error` : undefined}
              className="mt-0.5 size-4 shrink-0 accent-(--brand)"
            />
            <span className="grid gap-0.5">
              <span className="font-medium">{option.label}</span>
              <span className="text-meta leading-snug text-muted-foreground">
                {option.description}
              </span>
            </span>
          </label>
        ))}
        {errors.outcome ? (
          <p id={`${flagId}-outcome-error`} className="text-meta font-medium text-destructive">
            {errors.outcome}
          </p>
        ) : null}
      </fieldset>

      {outcome === "CONFIRMED" && anyFix ? (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Fixes (optional)</legend>
          {fixes.cancelAdmission ? (
            <CheckboxField
              name="cancelAdmission"
              defaultChecked={values.cancelAdmission === "on"}
              label={`Cancel the fee-paid admission. The class then owes no commission on it (${formatINR(fixes.cancelAdmission.commissionPaise)}), and the student is told.`}
            />
          ) : null}
          {fixes.voidReferral ? (
            <CheckboxField
              name="voidReferral"
              defaultChecked={values.voidReferral === "on"}
              label="Void the referral and take back its reward, if it's still in the referrer's wallet."
            />
          ) : null}
          {fixes.suspendClass ? (
            <CheckboxField
              name="suspendClass"
              defaultChecked={values.suspendClass === "on"}
              label={`Suspend ${fixes.suspendClass.name}: hidden from students, staff signed out.`}
            />
          ) : null}
        </fieldset>
      ) : null}

      <TextareaField
        label="What you found"
        name="note"
        rows={4}
        maxLength={FRAUD_NOTE_MAX}
        defaultValue={values.note ?? ""}
        error={errors.note}
        hint="Saved with the decision and in the audit log. Fixes use it as their reason, and a cancelled admission's student sees it."
      />

      <Button type="submit" variant="brand" loading={pending} className="w-fit">
        Save decision
      </Button>
    </form>
  )
}
