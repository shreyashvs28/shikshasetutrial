"use client"

import { BadgeCheckIcon, BanknoteIcon, SchoolIcon, UserXIcon, XCircleIcon } from "lucide-react"
import { useActionState, useEffect, useId, useRef } from "react"
import { toast } from "sonner"

import { TextField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { rupeesInput } from "@/lib/class-leads"
import type { CouponStatus } from "@/lib/coupon-status"
import { formatINR } from "@/lib/format"
import { type LeadActionState, updateLeadStatusAction } from "@/server/class/actions"

import { ReceiptInput } from "./receipt-input"

const INITIAL: LeadActionState = { status: "idle" }

/**
 * The lead page's "next step" panel. One click per change: the button that was pressed
 * says which status to move to. Applying needs the ID check; declining and withdrawing
 * need a reason; fee paid needs the amount (prefilled) and receipt number.
 */
export function StatusActions({
  enrollmentId,
  status,
  next,
  finalFeePaise,
  studentName,
  storageEnabled,
}: {
  enrollmentId: string
  status: CouponStatus
  next: CouponStatus[]
  finalFeePaise: number
  studentName: string
  storageEnabled: boolean
}) {
  const [state, formAction, pending] = useActionState(
    async (previous: LeadActionState, formData: FormData) => {
      const result = await updateLeadStatusAction(previous, formData)
      // Confirmed here, not in an effect: after the last step (fee paid, declined,
      // withdrew) the page re-renders without this panel, so an effect would never run.
      if (result.status === "success") toast.success(result.message)
      return result
    },
    INITIAL,
  )
  const formRef = useRef<HTMLFormElement>(null)
  const noteId = useId()
  const idCheckId = useId()
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {}
  const values = state.status === "error" ? state.values : {}

  useEffect(() => {
    if (state.status === "error") {
      const field = Object.keys(state.fieldErrors ?? {})[0]
      const target = field ? formRef.current?.querySelector<HTMLElement>(`[name="${field}"]`) : null
      target?.focus()
    }
  }, [state])

  const can = (to: CouponStatus) => next.includes(to)
  const noteRequiredHint = can("REJECTED")
    ? "Optional when admitting. Required when declining: the student sees it."
    : can("CANCELLED")
      ? "Optional when recording the fee, unless the amount differs. Required if the student withdrew."
      : "Optional. Saved in the history."

  return (
    <form
      key={state.status === "idle" ? "initial" : state.submittedAt}
      ref={formRef}
      action={formAction}
      noValidate
      className="grid gap-5"
    >
      {state.status === "error" && state.message ? <FormAlert>{state.message}</FormAlert> : null}
      <input type="hidden" name="enrollmentId" value={enrollmentId} />
      <input type="hidden" name="from" value={status} />

      {can("FEE_PAID") ? (
        <fieldset id="record-fee" className="grid gap-4">
          <legend className="mb-1 text-sm font-medium">Fee payment</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Amount collected (₹)"
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              defaultValue={values.amount ?? rupeesInput(finalFeePaise)}
              error={errors.amount}
              hint={`The coupon fee is ${formatINR(finalFeePaise)}.`}
              inputClassName="tabular-nums"
            />
            <TextField
              label="Receipt number"
              name="receiptNumber"
              autoComplete="off"
              maxLength={64}
              defaultValue={values.receiptNumber ?? ""}
              error={errors.receiptNumber}
              hint="As printed on the class’s receipt."
            />
          </div>
          {storageEnabled ? (
            <ReceiptInput error={errors.receipt} />
          ) : (
            <p className="rounded-lg bg-muted/60 px-3 py-2.5 text-meta leading-snug text-muted-foreground">
              Receipt uploads switch on once file storage is set up. The receipt number is saved
              either way.
            </p>
          )}
        </fieldset>
      ) : null}

      {can("APPLIED") ? (
        <div className="grid gap-1.5">
          <div className="flex items-start gap-3 rounded-lg border border-border bg-background p-3.5">
            <input
              id={idCheckId}
              type="checkbox"
              name="idChecked"
              defaultChecked={false}
              aria-invalid={errors.idChecked ? true : undefined}
              aria-describedby={errors.idChecked ? `${idCheckId}-error` : undefined}
              className="mt-0.5 size-4 shrink-0 accent-brand"
            />
            <label htmlFor={idCheckId} className="text-sm leading-snug">
              I’ve checked a photo ID. The name on it matches{" "}
              <span className="font-medium">{studentName}</span>.
            </label>
          </div>
          {errors.idChecked ? (
            <p id={`${idCheckId}-error`} className="text-meta font-medium text-destructive">
              {errors.idChecked}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-2">
        <Label htmlFor={noteId}>
          Note{" "}
          {can("REJECTED") || can("CANCELLED") ? null : (
            <span className="font-normal text-muted-foreground">(optional)</span>
          )}
        </Label>
        <Textarea
          id={noteId}
          name="note"
          rows={3}
          maxLength={1000}
          defaultValue={values.note ?? ""}
          aria-invalid={errors.note ? true : undefined}
          aria-describedby={`${noteId}-hint${errors.note ? ` ${noteId}-error` : ""}`}
          className="min-h-20"
        />
        <p id={`${noteId}-hint`} className="text-meta leading-snug text-muted-foreground">
          {noteRequiredHint}
        </p>
        {errors.note ? (
          <p id={`${noteId}-error`} className="text-meta font-medium text-destructive">
            {errors.note}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {can("APPLIED") ? (
          <Button type="submit" name="to" value="APPLIED" variant="brand" loading={pending}>
            <BadgeCheckIcon aria-hidden />
            Mark applied
          </Button>
        ) : null}
        {can("ADMITTED") ? (
          <Button type="submit" name="to" value="ADMITTED" variant="brand" loading={pending}>
            <SchoolIcon aria-hidden />
            Mark admitted
          </Button>
        ) : null}
        {can("FEE_PAID") ? (
          <Button type="submit" name="to" value="FEE_PAID" variant="brand" loading={pending}>
            <BanknoteIcon aria-hidden />
            Record fee paid
          </Button>
        ) : null}
        {can("REJECTED") ? (
          <Button type="submit" name="to" value="REJECTED" variant="outline" disabled={pending}>
            <XCircleIcon aria-hidden />
            Decline application
          </Button>
        ) : null}
        {can("CANCELLED") ? (
          <Button type="submit" name="to" value="CANCELLED" variant="outline" disabled={pending}>
            <UserXIcon aria-hidden />
            Student withdrew
          </Button>
        ) : null}
      </div>
      <p className="text-meta leading-snug text-muted-foreground">
        Changes can’t be undone here. If one is wrong, contact the ClassRefer team.
      </p>
    </form>
  )
}
