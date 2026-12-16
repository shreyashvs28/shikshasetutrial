"use server"

import { APIError } from "better-auth/api"
import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { z } from "zod"

import { emailField, fieldErrors, nameField } from "@/lib/validation/auth"
import { recordAdminAction } from "@/server/admin/audit"
import { auth, INVITE_RESET_PATH } from "@/server/auth"
import { requireAdmin } from "@/server/auth/session"
import { db } from "@/server/db"
import { maskEmail } from "@/server/email"
import { reportError } from "@/server/monitoring"

const PAGE = "/admin/class-accounts"

const createClassAccountSchema = z.object({
  partnerId: z.uuid({ error: "Choose the class this person works at." }),
  name: nameField,
  email: emailField,
  partnerRole: z.enum(["OWNER", "STAFF"], { error: "Choose owner or staff." }),
})

export type ClassAccountFormState =
  | { status: "idle" }
  | {
      status: "error"
      message?: string
      fieldErrors?: Record<string, string>
      /** What was submitted, so the form can be shown again as typed. */
      values: Record<string, string>
      submittedAt: number
    }
  | { status: "success"; message: string; warning?: string; submittedAt: number }

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002"
}

/**
 * Emails a one-hour link to choose a password. It's Better Auth's password reset
 * with an invite template; the reset creates the password login on first use.
 */
async function sendInvite(email: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await auth.api.requestPasswordReset({
      body: { email, redirectTo: INVITE_RESET_PATH },
      headers: await headers(),
    })
    return { ok: true }
  } catch (error) {
    if (error instanceof APIError && error.statusCode === 429) {
      return {
        ok: false,
        message:
          "This email has had several invite or reset emails in the last hour. Try again later.",
      }
    }
    void reportError(error, { source: "admin", action: "invite-email", email: maskEmail(email) })
    return {
      ok: false,
      message: "The invite email couldn't be sent. Try “Resend invite” in a few minutes.",
    }
  }
}

/** Records a sent invite in the audit log. A failure here doesn't undo the email. */
async function recordInvite(adminId: string, memberId: string, partnerId: string | null) {
  try {
    await db.$transaction((tx) =>
      recordAdminAction(tx, adminId, {
        action: "CLASS_INVITE_SENT",
        target: { type: "USER", id: memberId },
        partnerId,
      }),
    )
  } catch (error) {
    console.error("[admin] could not record an invite in the audit log", error)
  }
}

/** Creates a CLASS login for a member of a partner class and emails them an invite. */
export async function createClassAccount(
  _previous: ClassAccountFormState,
  formData: FormData,
): Promise<ClassAccountFormState> {
  const { user: admin } = await requireAdmin()

  const values = {
    partnerId: String(formData.get("partnerId") ?? ""),
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    partnerRole: String(formData.get("partnerRole") ?? ""),
  }
  const rejected = (errors: Record<string, string>): ClassAccountFormState => ({
    status: "error",
    fieldErrors: errors,
    values,
    submittedAt: Date.now(),
  })

  const parsed = createClassAccountSchema.safeParse(values)
  if (!parsed.success) return rejected(fieldErrors(parsed.error))
  const input = parsed.data

  const partner = await db.classPartner.findUnique({
    where: { id: input.partnerId },
    select: { slug: true, name: true, status: true },
  })
  if (!partner) return rejected({ partnerId: "That class no longer exists." })
  if (partner.status === "SUSPENDED") {
    return rejected({
      partnerId: `${partner.name} is suspended. Reactivate it before adding people.`,
    })
  }

  const taken = await db.user.findUnique({ where: { email: input.email }, select: { id: true } })
  if (taken)
    return rejected({ email: "An account with this email already exists. Use a different email." })

  let memberId: string
  try {
    memberId = await db.$transaction(async (tx) => {
      const member = await tx.user.create({
        data: {
          name: input.name,
          email: input.email,
          role: "CLASS",
          partnerId: input.partnerId,
          partnerRole: input.partnerRole,
        },
        select: { id: true },
      })
      await recordAdminAction(tx, admin.id, {
        action: "CLASS_ACCOUNT_CREATED",
        target: { type: "USER", id: member.id },
        partnerId: input.partnerId,
        after: { name: input.name, email: input.email, partnerRole: input.partnerRole },
      })
      return member.id
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      return rejected({
        email: "An account with this email already exists. Use a different email.",
      })
    }
    throw error
  }

  const invite = await sendInvite(input.email)
  if (invite.ok) await recordInvite(admin.id, memberId, input.partnerId)
  revalidatePath(PAGE)
  revalidatePath(`/admin/classes/${input.partnerId}`)
  return {
    status: "success",
    message: `${input.name} was added to ${partner.name}.`,
    warning: invite.ok ? undefined : invite.message,
    submittedAt: Date.now(),
  }
}

export type ResendInviteResult = { ok: boolean; message: string }

/** Sends a fresh invite to a class member who hasn't set a password yet. */
export async function resendClassInvite(userId: string): Promise<ResendInviteResult> {
  const { user: admin } = await requireAdmin()

  const id = z.uuid().safeParse(userId)
  if (!id.success) return { ok: false, message: "That account no longer exists." }

  const member = await db.user.findUnique({
    where: { id: id.data },
    select: {
      email: true,
      role: true,
      partnerId: true,
      accounts: { where: { providerId: "credential" }, select: { id: true } },
    },
  })
  if (!member || member.role !== "CLASS")
    return { ok: false, message: "That account no longer exists." }
  if (member.accounts.length > 0) {
    return {
      ok: false,
      message: "They've already set a password. They can use “Forgot password” if needed.",
    }
  }

  const invite = await sendInvite(member.email)
  if (invite.ok) await recordInvite(admin.id, id.data, member.partnerId)
  revalidatePath(PAGE)
  if (member.partnerId) revalidatePath(`/admin/classes/${member.partnerId}`)
  return invite.ok ? { ok: true, message: `Invite sent to ${member.email}.` } : invite
}
