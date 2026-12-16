"use client"

import { BadgeCheckIcon, BanIcon, RotateCcwIcon } from "lucide-react"
import { useRef } from "react"

import { TextareaField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import type { ClassPartnerStatus } from "@/generated/prisma/enums"
import { changeClassStatusAction } from "@/server/admin/class-actions"

/** Approve, suspend (with a reason) or reactivate a class. */
export function ClassStatusForm({
  partnerId,
  status,
  hasActiveCourse,
}: {
  partnerId: string
  status: ClassPartnerStatus
  hasActiveCourse: boolean
}) {
  const [state, formAction, pending] = useToastAction(changeClassStatusAction)
  const formRef = useRef<HTMLFormElement>(null)
  const { errors, values, message, formKey } = useFormFeedback(state, formRef)

  return (
    <form key={formKey} ref={formRef} action={formAction} noValidate className="grid gap-4">
      {message ? <FormAlert>{message}</FormAlert> : null}
      <input type="hidden" name="partnerId" value={partnerId} />

      {status === "PENDING" ? (
        <div className="grid gap-2">
          <Button type="submit" name="change" value="APPROVE" variant="brand" loading={pending}>
            <BadgeCheckIcon aria-hidden />
            Approve and go live
          </Button>
          <p className="text-meta leading-snug text-muted-foreground">
            {hasActiveCourse
              ? "Students can find the class and get coupons as soon as you approve it."
              : "It has no open courses yet, so students will see it but can't get coupons."}
          </p>
        </div>
      ) : null}

      {status === "SUSPENDED" ? (
        <div className="grid gap-2">
          <Button type="submit" name="change" value="REACTIVATE" variant="brand" loading={pending}>
            <RotateCcwIcon aria-hidden />
            Reactivate
          </Button>
          <p className="text-meta leading-snug text-muted-foreground">
            The class goes back into the catalog and its staff can sign in again.
          </p>
        </div>
      ) : (
        <div
          className={
            status === "PENDING" ? "grid gap-3 border-t border-border/70 pt-4" : "grid gap-3"
          }
        >
          <TextareaField
            label={status === "PENDING" ? "Reason, if you suspend it" : "Reason for suspending"}
            name="reason"
            rows={2}
            maxLength={1000}
            defaultValue={values.reason ?? ""}
            error={errors.reason}
            hint="Saved in the audit log."
          />
          <Button
            type="submit"
            name="change"
            value="SUSPEND"
            variant="destructive"
            disabled={pending}
            className="w-fit"
          >
            <BanIcon aria-hidden />
            Suspend
          </Button>
          <p className="text-meta leading-snug text-muted-foreground">
            Suspending hides the class from students and signs its staff out. Open coupons stay as
            they are, and nothing is deleted.
          </p>
        </div>
      )}
    </form>
  )
}
