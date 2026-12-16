/**
 * What a form's server action returns to useActionState. `submittedAt` changes on every
 * response, so a form can re-key itself (React resets forms after an action) and show
 * the submitted values again after an error.
 */
export type FormState =
  | { status: "idle" }
  | { status: "success"; message: string; submittedAt: number }
  | {
      status: "error"
      message?: string
      fieldErrors?: Record<string, string>
      /** What was submitted, so the form can be shown again as typed. */
      values: Record<string, string>
      submittedAt: number
    }

export const IDLE: FormState = { status: "idle" }

/** The text fields of a submitted form, for showing them again after an error. */
export function formValues(formData: FormData, keys?: readonly string[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION")) continue
    if (keys && !keys.includes(key)) continue
    if (typeof value === "string") values[key] = value
  }
  return values
}
