"use client"

import { CheckIcon } from "lucide-react"
import { useActionState, useEffect, useId, useRef } from "react"

import { focusFirstInvalid } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { DISPUTE_REPLY_MAX } from "@/lib/disputes"
import { cn } from "@/lib/utils"
import { closeDisputeAction, type DisputeFormState } from "@/server/disputes/actions"

const INITIAL: DisputeFormState = { status: "idle" }

const OUTCOMES = [
  {
    value: "RESOLVED",
    label: "Resolved",
    description: "The problem was real and has been sorted out.",
  },
  {
    value: "DISMISSED",
    label: "Dismissed",
    description: "Nothing to change. Explain why in the reply.",
  },
] as const

/** Closes an open dispute with an outcome and a reply the student sees. */
export function CloseDisputeForm({
  disputeId,
  studentName,
}: {
  disputeId: string
  studentName: string
}) {
  const [state, formAction, pending] = useActionState(closeDisputeAction, INITIAL)
  const formRef = useRef<HTMLFormElement>(null)
  const replyId = useId()
  const outcomeErrorId = useId()
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {}
  const values = state.status === "error" ? state.values : {}

  useEffect(() => {
    if (state.status !== "error") return
    if (state.fieldErrors?.outcome) {
      formRef.current?.querySelector<HTMLInputElement>("input[name=outcome]")?.focus()
    } else {
      focusFirstInvalid(formRef.current)
    }
  }, [state])

  return (
    <form
      key={state.status === "idle" ? "initial" : state.submittedAt}
      ref={formRef}
      action={formAction}
      noValidate
      className="grid gap-5"
    >
      {state.status === "error" && state.message ? <FormAlert>{state.message}</FormAlert> : null}
      <input type="hidden" name="disputeId" value={disputeId} />

      <fieldset
        className="grid gap-2"
        aria-describedby={errors.outcome ? outcomeErrorId : undefined}
      >
        <legend className="mb-2 text-sm font-medium">Outcome</legend>
        {OUTCOMES.map((outcome) => (
          <label
            key={outcome.value}
            className={cn(
              "flex cursor-pointer gap-3 rounded-lg border border-input bg-card p-3 text-sm shadow-xs transition-colors dark:bg-input/20",
              "has-checked:border-brand has-checked:bg-brand/6 has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-ring",
            )}
          >
            <input
              type="radio"
              name="outcome"
              value={outcome.value}
              required
              defaultChecked={values.outcome === outcome.value}
              className="mt-0.5 size-4 shrink-0 accent-(--brand)"
            />
            <span className="grid gap-0.5">
              <span className="font-medium">{outcome.label}</span>
              <span className="text-meta leading-snug text-muted-foreground">
                {outcome.description}
              </span>
            </span>
          </label>
        ))}
        {errors.outcome ? (
          <p id={outcomeErrorId} className="text-meta font-medium text-destructive">
            {errors.outcome}
          </p>
        ) : null}
      </fieldset>

      <div className="grid gap-2">
        <Label htmlFor={replyId}>Reply to {studentName}</Label>
        <Textarea
          id={replyId}
          name="reply"
          rows={5}
          required
          maxLength={DISPUTE_REPLY_MAX}
          defaultValue={values.reply}
          aria-invalid={errors.reply ? true : undefined}
          aria-describedby={`${replyId}-hint${errors.reply ? ` ${replyId}-error` : ""}`}
        />
        <p id={`${replyId}-hint`} className="text-meta leading-snug text-muted-foreground">
          Shown on their coupon page and sent as a notification. Say what you found and what happens
          next.
        </p>
        {errors.reply ? (
          <p id={`${replyId}-error`} className="text-meta font-medium text-destructive">
            {errors.reply}
          </p>
        ) : null}
      </div>

      <Button type="submit" loading={pending} className="w-full sm:w-fit">
        <CheckIcon aria-hidden />
        Close and notify the student
      </Button>
    </form>
  )
}
