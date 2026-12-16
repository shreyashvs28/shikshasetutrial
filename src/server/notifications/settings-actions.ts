"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import { type FormState } from "@/lib/form-state"
import { CATEGORY_META, NOTIFICATION_CATEGORIES } from "@/lib/notifications"
import { logActivity } from "@/server/activity"
import { requireStudent } from "@/server/auth/session"
import { db } from "@/server/db"

import { applyUnsubscribe } from "./opt-out"
import { savePreferences } from "./preferences"
import { readUnsubscribeToken } from "./unsubscribe"

/** The email settings form: one switch per category (a checked box sends "on"). */
export async function saveEmailSettingsAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requireStudent()
  const values = Object.fromEntries(
    NOTIFICATION_CATEGORIES.map((category) => [category, formData.get(category) === "on"]),
  )
  const result = await db.$transaction(async (tx) => {
    const saved = await savePreferences(tx, user.id, "EMAIL", values)
    if (saved.changed.length > 0) {
      await logActivity(tx, {
        action: "EMAIL_SETTINGS_CHANGED",
        actor: { role: "STUDENT", userId: user.id },
        details: { channel: "EMAIL", before: saved.before, after: saved.after },
      })
    }
    return saved
  })
  refresh()
  if (result.changed.length === 0) {
    return { status: "success", message: "Nothing changed.", submittedAt: Date.now() }
  }
  const off = NOTIFICATION_CATEGORIES.filter((category) => !values[category])
  return {
    status: "success",
    message:
      off.length === 0
        ? "Saved. You'll get every kind of email."
        : off.length === NOTIFICATION_CATEGORIES.length
          ? "Saved. You won't get notification emails; you'll still see everything in the app."
          : `Saved. No more ${off.map((category) => CATEGORY_META[category].label.toLowerCase()).join(" or ")} emails.`,
    submittedAt: Date.now(),
  }
}

export type UnsubscribeState =
  { status: "idle" } | { status: "done"; all: boolean } | { status: "error"; message: string }

const unsubscribeSchema = z.object({
  token: z.string().max(400),
  scope: z.enum(["one", "all"]).default("one"),
})

/** The unsubscribe page's buttons. The token in the link is the only proof needed. */
export async function unsubscribeAction(
  _previous: UnsubscribeState,
  formData: FormData,
): Promise<UnsubscribeState> {
  const parsed = unsubscribeSchema.safeParse({
    token: formData.get("token") ?? "",
    scope: formData.get("scope") ?? undefined,
  })
  const scope = parsed.success ? readUnsubscribeToken(parsed.data.token) : null
  if (!parsed.success || !scope) {
    return {
      status: "error",
      message: "This link isn't valid. Change your emails in your settings instead.",
    }
  }
  const all = parsed.data.scope === "all"
  const ok = await applyUnsubscribe(scope, { all, via: "page" })
  return ok
    ? { status: "done", all }
    : { status: "error", message: "We couldn't find the account this link is for." }
}
