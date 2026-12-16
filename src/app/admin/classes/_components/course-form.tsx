"use client"

import { useRef } from "react"

import { CheckboxField, SelectField, TextareaField, TextField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import { EXAMS, MODES } from "@/lib/catalog"
import { createCourseAction, updateCourseAction } from "@/server/admin/class-actions"

export type CourseFormValues = {
  title: string
  description: string
  examTrack: string
  mode: string
  durationMonths: string
  baseFeePaise: string
  batchStartsOn: string
}

const EMPTY: CourseFormValues = {
  title: "",
  description: "",
  examTrack: "",
  mode: "CLASSROOM",
  durationMonths: "12",
  baseFeePaise: "",
  batchStartsOn: "",
}

/** Adds a course to a class, or edits one. A fee change applies to new coupons only. */
export function CourseForm(
  props:
    | { mode: "create"; partnerId: string }
    | { mode: "edit"; partnerId: string; courseId: string; initial: CourseFormValues },
) {
  const action = props.mode === "create" ? createCourseAction : updateCourseAction
  const [state, formAction, pending] = useToastAction(action)
  const formRef = useRef<HTMLFormElement>(null)
  const { errors, values, message, formKey } = useFormFeedback(state, formRef)
  const initial = props.mode === "edit" ? props.initial : EMPTY
  const v = (key: keyof CourseFormValues) => values[key] ?? initial[key]

  return (
    <form key={formKey} ref={formRef} action={formAction} noValidate className="grid gap-5">
      {message ? <FormAlert>{message}</FormAlert> : null}
      <input type="hidden" name="partnerId" value={props.partnerId} />
      {props.mode === "edit" ? (
        <input type="hidden" name="courseId" value={props.courseId} />
      ) : null}

      <TextField
        label="Title"
        name="title"
        defaultValue={v("title")}
        maxLength={160}
        required
        error={errors.title}
        hint={
          props.mode === "edit"
            ? "The course's web address stays the same, so shared links keep working."
            : undefined
        }
      />
      <TextareaField
        label="Description"
        name="description"
        rows={3}
        maxLength={2000}
        defaultValue={v("description")}
        error={errors.description}
        hint="Optional."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Exam"
          name="examTrack"
          defaultValue={v("examTrack")}
          required
          error={errors.examTrack}
        >
          <option value="" disabled>
            Choose the exam
          </option>
          {EXAMS.map((exam) => (
            <option key={exam.id} value={exam.id}>
              {exam.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Mode" name="mode" defaultValue={v("mode")} error={errors.mode}>
          {MODES.map((mode) => (
            <option key={mode.id} value={mode.id}>
              {mode.label}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          label="Fee (₹)"
          name="baseFeePaise"
          inputMode="numeric"
          defaultValue={v("baseFeePaise")}
          required
          error={errors.baseFeePaise}
          hint={
            props.mode === "edit"
              ? "Before the discount. Coupons already issued keep their fee."
              : "Before the discount, whole rupees."
          }
          inputClassName="tabular-nums"
        />
        <TextField
          label="Length (months)"
          name="durationMonths"
          inputMode="numeric"
          defaultValue={v("durationMonths")}
          required
          error={errors.durationMonths}
        />
        <TextField
          label="Batch starts"
          name="batchStartsOn"
          type="date"
          defaultValue={v("batchStartsOn")}
          error={errors.batchStartsOn}
          hint="Optional."
        />
      </div>
      {props.mode === "create" ? (
        <CheckboxField
          name="isActive"
          defaultChecked={values.isActive !== undefined ? values.isActive === "on" : true}
          label="Open for coupons straight away (once the class is approved)"
        />
      ) : null}
      <TextareaField
        label="Note for the audit log"
        name="note"
        rows={2}
        maxLength={1000}
        defaultValue={values.note ?? ""}
        error={errors.note}
        hint="Optional, e.g. where the new fee came from."
      />
      <Button type="submit" variant="brand" loading={pending} className="w-fit">
        {props.mode === "create" ? "Add course" : "Save course"}
      </Button>
    </form>
  )
}
