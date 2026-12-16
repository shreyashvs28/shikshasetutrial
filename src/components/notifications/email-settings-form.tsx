"use client"

import { useRef } from "react"

import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import type { NotificationCategory } from "@/generated/prisma/enums"
import { CATEGORY_META, NOTIFICATION_CATEGORIES } from "@/lib/notifications"
import { saveEmailSettingsAction } from "@/server/notifications/settings-actions"

/** One switch per kind of email. In-app notifications can't be turned off. */
export function EmailSettingsForm({
  values,
  disabled = false,
}: {
  values: Record<NotificationCategory, boolean>
  /** Unconfirmed address: the switches show the choice, but nothing is sent yet. */
  disabled?: boolean
}) {
  const [state, formAction, pending] = useToastAction(saveEmailSettingsAction)
  const formRef = useRef<HTMLFormElement>(null)
  const { message, formKey } = useFormFeedback(state, formRef)

  return (
    <form key={formKey} ref={formRef} action={formAction} className="grid gap-5">
      {message ? <FormAlert>{message}</FormAlert> : null}
      <fieldset className="grid gap-0" aria-describedby="email-settings-note">
        <legend className="sr-only">Emails you get</legend>
        {NOTIFICATION_CATEGORIES.map((category) => {
          const id = `email-${category}`
          return (
            <div
              key={category}
              className="flex items-start justify-between gap-6 py-4 not-last:border-b not-last:border-border/70"
            >
              <label htmlFor={id} className="grid min-w-0 gap-1">
                <span className="text-sm font-medium">{CATEGORY_META[category].label}</span>
                <span className="text-meta leading-snug text-muted-foreground">
                  {CATEGORY_META[category].description}
                </span>
              </label>
              <input
                id={id}
                type="checkbox"
                role="switch"
                name={category}
                defaultChecked={values[category]}
                className="relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-muted ring-1 ring-input outline-hidden transition-colors ring-inset before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-muted-foreground before:shadow-sm before:transition-transform checked:bg-brand checked:ring-brand checked:before:translate-x-5 checked:before:bg-brand-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              />
            </div>
          )
        })}
      </fieldset>
      <p id="email-settings-note" className="text-meta leading-snug text-muted-foreground">
        {disabled
          ? "Your choices are saved now and apply once you confirm your email address."
          : "Emails about your password, sign-in and confirming your address always go out."}
      </p>
      <Button type="submit" variant="brand" loading={pending} className="w-fit">
        Save email settings
      </Button>
    </form>
  )
}
