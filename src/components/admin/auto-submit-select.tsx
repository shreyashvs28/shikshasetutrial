"use client"

import type { ComponentProps } from "react"

import { NativeSelect } from "@/components/ui/native-select"

/**
 * A select that submits its form when changed. Put it in a `next/form` GET form so the
 * filter lands in the URL with a client-side navigation; without JavaScript the form's
 * own submit button does the same.
 */
export function AutoSubmitSelect(props: ComponentProps<typeof NativeSelect>) {
  return (
    <NativeSelect
      {...props}
      onChange={(event) => {
        props.onChange?.(event)
        event.currentTarget.form?.requestSubmit()
      }}
    />
  )
}
