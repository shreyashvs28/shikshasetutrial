"use client"

import { CheckCircle2Icon } from "lucide-react"
import Link from "next/link"
import { useActionState } from "react"

import { FormAlert } from "@/components/forms/form-alert"
import { Button } from "@/components/ui/button"
import { EMAIL_SETTINGS_PATH } from "@/lib/notifications"
import { type UnsubscribeState, unsubscribeAction } from "@/server/notifications/settings-actions"

/**
 * The unsubscribe page's choice. Opening the link changes nothing (mail scanners open
 * links); pressing a button does.
 */
export function UnsubscribeForm({
  token,
  categoryLabel,
}: {
  token: string
  categoryLabel: string
}) {
  const [state, formAction, pending] = useActionState<UnsubscribeState, FormData>(
    unsubscribeAction,
    { status: "idle" },
  )

  if (state.status === "done") {
    return (
      <div role="status" className="grid gap-3">
        <p className="flex items-center gap-2 font-medium">
          <CheckCircle2Icon className="size-5 text-success" aria-hidden />
          {state.all
            ? "Done. We won't send you notification emails."
            : `Done. We won't email you about ${categoryLabel.toLowerCase()}.`}
        </p>
        <p className="text-sm text-muted-foreground">
          You&apos;ll still see every update in the app, under the bell. You can turn emails back on
          in your{" "}
          <Link
            href={EMAIL_SETTINGS_PATH}
            className="font-medium text-brand-ink underline-offset-4 hover:underline"
          >
            email settings
          </Link>
          .
        </p>
      </div>
    )
  }

  return (
    <form action={formAction} className="grid gap-4">
      {state.status === "error" ? <FormAlert>{state.message}</FormAlert> : null}
      <input type="hidden" name="token" value={token} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="scope" value="one" variant="brand" loading={pending}>
          Stop {categoryLabel.toLowerCase()} emails
        </Button>
        <Button type="submit" name="scope" value="all" variant="outline" disabled={pending}>
          Stop all notification emails
        </Button>
      </div>
    </form>
  )
}
