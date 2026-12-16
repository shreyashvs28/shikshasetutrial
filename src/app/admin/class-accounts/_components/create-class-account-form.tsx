"use client"

import { useActionState, useEffect, useId, useRef } from "react"
import { toast } from "sonner"

import { FormAlert } from "@/components/forms/form-alert"
import { focusFirstInvalid, TextField } from "@/components/forms/fields"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { cn } from "@/lib/utils"
import { NAME_MAX_LENGTH } from "@/lib/validation/auth"
import type { PartnerOption } from "@/server/queries/class-accounts"

import { type ClassAccountFormState, createClassAccount } from "../actions"

const ROLE_OPTIONS = [
  { value: "OWNER", label: "Owner", description: "Runs the class. Sees every admission." },
  { value: "STAFF", label: "Staff", description: "Front desk or counsellor. Updates admissions." },
] as const

const INITIAL_STATE: ClassAccountFormState = { status: "idle" }

export function CreateClassAccountForm({
  partners,
  fixedPartnerId,
}: {
  partners: PartnerOption[]
  /** On a class's own page: the person is added to that class (no class picker). */
  fixedPartnerId?: string
}) {
  const [state, formAction, pending] = useActionState(createClassAccount, INITIAL_STATE)
  const formRef = useRef<HTMLFormElement>(null)
  const partnerFieldId = useId()
  const roleErrorId = useId()

  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {}
  const values = state.status === "error" ? state.values : {}

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message, {
        description: state.warning ?? "We emailed them a link to set a password.",
      })
    }
    if (state.status === "error") focusFirstInvalid(formRef.current)
  }, [state])

  return (
    <form
      // A new key after every response re-applies the submitted values (React resets
      // forms after an action) and clears them after a success.
      key={state.status === "idle" ? "initial" : state.submittedAt}
      ref={formRef}
      action={formAction}
      noValidate
      className="grid gap-5"
    >
      {state.status === "success" && state.warning ? (
        <FormAlert tone="error" title="Account created, invite not sent">
          {state.warning}
        </FormAlert>
      ) : null}

      {fixedPartnerId ? (
        <>
          <input type="hidden" name="partnerId" value={fixedPartnerId} />
          {errors.partnerId ? <FormAlert>{errors.partnerId}</FormAlert> : null}
        </>
      ) : (
        <div className="grid gap-2">
          <Label htmlFor={partnerFieldId}>Class</Label>
          <NativeSelect
            id={partnerFieldId}
            name="partnerId"
            defaultValue={values.partnerId ?? ""}
            required
            aria-invalid={errors.partnerId ? true : undefined}
            aria-describedby={errors.partnerId ? `${partnerFieldId}-error` : undefined}
          >
            <option value="" disabled>
              Choose a class
            </option>
            {partners.map((partner) => (
              <option key={partner.id} value={partner.id}>
                {partner.name} · {partner.locality}
                {partner.status === "PENDING" ? " (pending review)" : ""}
              </option>
            ))}
          </NativeSelect>
          {errors.partnerId ? (
            <p id={`${partnerFieldId}-error`} className="text-meta font-medium text-destructive">
              {errors.partnerId}
            </p>
          ) : null}
        </div>
      )}

      <TextField
        label="Full name"
        name="name"
        autoComplete="off"
        maxLength={NAME_MAX_LENGTH}
        defaultValue={values.name}
        required
        error={errors.name}
      />
      <TextField
        label="Work email"
        name="email"
        type="email"
        autoComplete="off"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        defaultValue={values.email}
        required
        hint="They sign in with this email. The invite link goes here."
        error={errors.email}
      />

      <fieldset
        className="grid gap-2"
        aria-describedby={errors.partnerRole ? roleErrorId : undefined}
        aria-invalid={errors.partnerRole ? true : undefined}
      >
        <legend className="mb-2 text-sm font-medium">Role</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {ROLE_OPTIONS.map((option) => (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer gap-3 rounded-lg border border-input bg-card p-3 text-sm shadow-xs transition-colors dark:bg-input/20",
                "has-checked:border-brand has-checked:bg-brand/6 has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-ring",
              )}
            >
              <input
                type="radio"
                name="partnerRole"
                value={option.value}
                defaultChecked={(values.partnerRole ?? "STAFF") === option.value}
                className="mt-0.5 size-4 accent-(--brand)"
              />
              <span className="grid gap-0.5">
                <span className="font-medium">{option.label}</span>
                <span className="text-meta leading-snug text-muted-foreground">
                  {option.description}
                </span>
              </span>
            </label>
          ))}
        </div>
        {errors.partnerRole ? (
          <p id={roleErrorId} className="text-meta font-medium text-destructive">
            {errors.partnerRole}
          </p>
        ) : null}
      </fieldset>

      <Button type="submit" loading={pending} className="w-full sm:w-fit">
        Create account and send invite
      </Button>
    </form>
  )
}
