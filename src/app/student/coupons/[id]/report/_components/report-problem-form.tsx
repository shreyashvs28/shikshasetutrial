"use client"

import { SendIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"
import { useActionState, useEffect, useId, useRef, useState } from "react"

import { FormAlert } from "@/components/forms/form-alert"
import { focusFirstInvalid } from "@/components/forms/fields"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { DISPUTE_CATEGORIES, DISPUTE_CATEGORY_META, DISPUTE_MESSAGE_LENGTH } from "@/lib/disputes"
import { cn } from "@/lib/utils"
import { type DisputeFormState, reportProblemAction } from "@/server/disputes/actions"

const INITIAL: DisputeFormState = { status: "idle" }

export function ReportProblemForm({
  enrollmentId,
  cancelHref,
}: {
  enrollmentId: string
  cancelHref: Route
}) {
  const [state, formAction, pending] = useActionState(reportProblemAction, INITIAL)
  const formRef = useRef<HTMLFormElement>(null)
  const messageId = useId()
  const categoryErrorId = useId()
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {}
  const values = state.status === "error" ? state.values : {}

  useEffect(() => {
    if (state.status !== "error") return
    // Radios can't carry aria-invalid, so a missing category focuses the first option.
    if (state.fieldErrors?.category) {
      formRef.current?.querySelector<HTMLInputElement>("input[name=category]")?.focus()
    } else {
      focusFirstInvalid(formRef.current)
    }
  }, [state])

  return (
    <form
      // A new key after every response re-applies the submitted values (React resets
      // forms after an action).
      key={state.status === "idle" ? "initial" : state.submittedAt}
      ref={formRef}
      action={formAction}
      noValidate
      className="grid gap-6"
    >
      {state.status === "error" && state.message ? <FormAlert>{state.message}</FormAlert> : null}
      <input type="hidden" name="enrollmentId" value={enrollmentId} />

      <fieldset
        className="grid gap-2"
        aria-describedby={errors.category ? categoryErrorId : undefined}
        aria-invalid={errors.category ? true : undefined}
      >
        <legend className="mb-2 text-sm font-medium">What’s the problem about?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {DISPUTE_CATEGORIES.map((category) => (
            <label
              key={category}
              className={cn(
                "flex cursor-pointer gap-3 rounded-lg border border-input bg-card p-3 text-sm shadow-xs transition-colors dark:bg-input/20",
                "has-checked:border-brand has-checked:bg-brand/6 has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-ring",
              )}
            >
              <input
                type="radio"
                name="category"
                value={category}
                required
                defaultChecked={values.category === category}
                className="mt-0.5 size-4 shrink-0 accent-(--brand)"
              />
              <span className="grid gap-0.5">
                <span className="font-medium">{DISPUTE_CATEGORY_META[category].label}</span>
                <span className="text-meta leading-snug text-muted-foreground">
                  {DISPUTE_CATEGORY_META[category].hint}
                </span>
              </span>
            </label>
          ))}
        </div>
        {errors.category ? (
          <p id={categoryErrorId} className="text-meta font-medium text-destructive">
            {errors.category}
          </p>
        ) : null}
      </fieldset>

      <MessageField id={messageId} defaultValue={values.message ?? ""} error={errors.message} />

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="brand" loading={pending}>
          <SendIcon aria-hidden />
          Send report
        </Button>
        <Button variant="ghost" nativeButton={false} render={<Link href={cancelHref} />}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function MessageField({
  id,
  defaultValue,
  error,
}: {
  id: string
  defaultValue: string
  error?: string
}) {
  const [length, setLength] = useState(defaultValue.trim().length)
  const { min, max } = DISPUTE_MESSAGE_LENGTH
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>What happened?</Label>
      <Textarea
        id={id}
        name="message"
        rows={6}
        required
        minLength={min}
        maxLength={max}
        defaultValue={defaultValue}
        onChange={(event) => setLength(event.currentTarget.value.trim().length)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, error ? errorId : null].filter(Boolean).join(" ")}
        placeholder="For example: On 12 Dec the front desk said they only accept the coupon for the 2-year course, and asked me to pay the full fee."
      />
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
        <p id={hintId} className="text-meta leading-snug text-muted-foreground">
          Include dates, names and amounts if you have them. Never share passwords or card details.
        </p>
        <p
          aria-hidden
          className={cn(
            "text-meta text-muted-foreground tabular-nums",
            length > 0 && length < min && "text-warning",
          )}
        >
          {length < min ? `${min - length} more characters needed` : `${length} / ${max}`}
        </p>
      </div>
      {error ? (
        <p id={errorId} className="text-meta font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
