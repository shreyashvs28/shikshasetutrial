"use client"

import { useRef, useState } from "react"

import { TextareaField, TextField } from "@/components/forms/fields"
import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import { slugify } from "@/lib/catalog"
import { createClassAction, updateClassDetailsAction } from "@/server/admin/class-actions"

export type ClassFormValues = {
  name: string
  slug: string
  tagline: string
  description: string
  addressLine: string
  locality: string
  city: string
  pincode: string
  phone: string
  email: string
  website: string
  establishedYear: string
}

const EMPTY: ClassFormValues = {
  name: "",
  slug: "",
  tagline: "",
  description: "",
  addressLine: "",
  locality: "",
  city: "Pune",
  pincode: "",
  phone: "",
  email: "",
  website: "",
  establishedYear: "",
}

/**
 * A class's public details. Creating a class also sets its first terms; afterwards terms
 * change on the class page, with a reason. The web address can change only while the
 * class is pending review.
 */
export function ClassForm(
  props:
    | { mode: "create" }
    | { mode: "edit"; partnerId: string; initial: ClassFormValues; slugLocked: boolean },
) {
  const action = props.mode === "create" ? createClassAction : updateClassDetailsAction
  const [state, formAction, pending] = useToastAction(action)
  const formRef = useRef<HTMLFormElement>(null)
  const { errors, values, message, formKey } = useFormFeedback(state, formRef)
  const initial = props.mode === "edit" ? props.initial : EMPTY
  const v = (key: keyof ClassFormValues) => values[key] ?? initial[key]
  const slugLocked = props.mode === "edit" && props.slugLocked
  // While creating, the web address follows the name until someone edits it.
  const [slugTouched, setSlugTouched] = useState(props.mode === "edit")
  const [slug, setSlug] = useState(v("slug"))

  return (
    <form key={formKey} ref={formRef} action={formAction} noValidate className="grid gap-8">
      {message ? <FormAlert>{message}</FormAlert> : null}
      {props.mode === "edit" ? (
        <input type="hidden" name="partnerId" value={props.partnerId} />
      ) : null}

      <fieldset className="grid gap-4">
        <legend className="mb-1 font-display text-lg font-medium">The class</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Name"
            name="name"
            defaultValue={v("name")}
            maxLength={120}
            required
            error={errors.name}
            onChange={(event) => {
              if (!slugTouched) setSlug(slugify(event.target.value).slice(0, 60))
            }}
          />
          <TextField
            label="Web address"
            name="slug"
            value={slug}
            onChange={(event) => {
              setSlugTouched(true)
              setSlug(event.target.value.toLowerCase())
            }}
            readOnly={slugLocked}
            maxLength={60}
            required
            spellCheck={false}
            autoCapitalize="none"
            error={errors.slug}
            hint={
              slugLocked
                ? "Fixed once the class has been reviewed, because links to it are shared."
                : `The class page will be /classes/${slug || "…"}`
            }
          />
        </div>
        <TextField
          label="Tagline"
          name="tagline"
          defaultValue={v("tagline")}
          maxLength={140}
          error={errors.tagline}
          hint="One line on the catalog card. Optional."
        />
        <TextareaField
          label="Description"
          name="description"
          defaultValue={v("description")}
          rows={4}
          maxLength={2000}
          error={errors.description}
          hint="Shown on the class page. Optional."
        />
        <TextField
          label="Established"
          name="establishedYear"
          inputMode="numeric"
          defaultValue={v("establishedYear")}
          maxLength={4}
          error={errors.establishedYear}
          hint="Year, optional."
          className="sm:max-w-48"
        />
      </fieldset>

      <fieldset className="grid gap-4">
        <legend className="mb-1 font-display text-lg font-medium">Address and contact</legend>
        <TextField
          label="Street address"
          name="addressLine"
          defaultValue={v("addressLine")}
          maxLength={200}
          required
          error={errors.addressLine}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField
            label="Area"
            name="locality"
            defaultValue={v("locality")}
            maxLength={60}
            required
            error={errors.locality}
          />
          <TextField
            label="City"
            name="city"
            defaultValue={v("city")}
            maxLength={60}
            required
            error={errors.city}
          />
          <TextField
            label="PIN code"
            name="pincode"
            inputMode="numeric"
            defaultValue={v("pincode")}
            maxLength={6}
            required
            error={errors.pincode}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Phone"
            name="phone"
            type="tel"
            defaultValue={v("phone")}
            maxLength={20}
            required
            error={errors.phone}
            hint="Shown to students with their coupon."
          />
          <TextField
            label="Email"
            name="email"
            type="email"
            defaultValue={v("email")}
            autoCapitalize="none"
            spellCheck={false}
            required
            error={errors.email}
          />
        </div>
        <TextField
          label="Website"
          name="website"
          type="url"
          defaultValue={v("website")}
          maxLength={200}
          autoCapitalize="none"
          spellCheck={false}
          error={errors.website}
          hint="Optional."
        />
      </fieldset>

      {props.mode === "create" ? (
        <fieldset className="grid gap-4">
          <legend className="mb-1 font-display text-lg font-medium">Terms</legend>
          <p className="-mt-2 text-sm text-muted-foreground">
            Every coupon copies these when it&apos;s issued. You can change them later, for coupons
            issued after the change.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField
              label="Student discount (%)"
              name="discountBps"
              inputMode="decimal"
              defaultValue={values.discountBps ?? "15"}
              required
              error={errors.discountBps}
              hint="0.01 to 75"
            />
            <TextField
              label="ClassRefer commission (%)"
              name="commissionBps"
              inputMode="decimal"
              defaultValue={values.commissionBps ?? "8"}
              required
              error={errors.commissionBps}
              hint="0 to 50, of the discounted fee"
            />
            <TextField
              label="Coupon validity (days)"
              name="couponValidityDays"
              inputMode="numeric"
              defaultValue={values.couponValidityDays ?? "14"}
              required
              error={errors.couponValidityDays}
              hint="1 to 90"
            />
          </div>
        </fieldset>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="brand" loading={pending}>
          {props.mode === "create" ? "Add class (pending review)" : "Save details"}
        </Button>
        {props.mode === "create" ? (
          <p className="text-meta text-muted-foreground">
            It stays hidden from students until you approve it.
          </p>
        ) : null}
      </div>
    </form>
  )
}
