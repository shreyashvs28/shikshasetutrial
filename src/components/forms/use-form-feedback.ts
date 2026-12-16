"use client"

import { type RefObject, useActionState, useEffect } from "react"
import { toast } from "sonner"

import { type FormState, IDLE } from "@/lib/form-state"

import { focusFirstInvalid } from "./fields"

type FormAction = (previous: FormState, formData: FormData) => Promise<FormState>

/**
 * useActionState for a form whose server action returns a FormState, with the success
 * message shown as a toast the moment the result arrives. The toast is raised here, not
 * in an effect, because a successful change often removes the form from the page in the
 * same render (a payout leaves the queue, a coupon has no next step), and an effect in
 * an unmounted form never runs.
 */
export function useToastAction(action: FormAction) {
  return useActionState(async (previous: FormState, formData: FormData) => {
    const next = await action(previous, formData)
    if (next.status === "success") toast.success(next.message)
    return next
  }, IDLE)
}

/**
 * The usual error handling for such a form: focus on the first invalid field after an
 * error. Returns the field errors, the values to show again, and a key that remounts
 * the form after every response (React resets forms after an action, so the submitted
 * values come back through defaultValue).
 */
export function useFormFeedback(state: FormState, formRef: RefObject<HTMLFormElement | null>) {
  useEffect(() => {
    if (state.status === "error") focusFirstInvalid(formRef.current)
  }, [state, formRef])

  return {
    errors: state.status === "error" ? (state.fieldErrors ?? {}) : {},
    values: state.status === "error" ? state.values : ({} as Record<string, string>),
    message: state.status === "error" ? state.message : undefined,
    formKey: state.status === "idle" ? "initial" : String(state.submittedAt),
  }
}
