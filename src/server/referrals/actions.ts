"use server"

import { refresh } from "next/cache"

import type { FormState } from "@/lib/form-state"
import { logActivity } from "@/server/activity"
import { requireStudent } from "@/server/auth/session"
import { db } from "@/server/db"

/** Shows or hides the student on the referral leaderboard. Off until they turn it on. */
export async function setLeaderboardOptInAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user, profile } = await requireStudent()
  const show = formData.get("show") === "on"
  await db.$transaction(async (tx) => {
    const before = await tx.studentProfile.findUniqueOrThrow({
      where: { id: profile.id },
      select: { leaderboardOptIn: true },
    })
    await tx.studentProfile.update({
      where: { id: profile.id },
      data: { leaderboardOptIn: show },
      select: { id: true },
    })
    if (before.leaderboardOptIn !== show) {
      await logActivity(tx, {
        action: "LEADERBOARD_CHANGED",
        actor: { role: "STUDENT", userId: user.id },
        details: { shown: show },
      })
    }
  })
  refresh()
  return {
    status: "success",
    message: show
      ? "You're on the leaderboard. Other students see your first name, last initial and area."
      : "You're off the leaderboard.",
    submittedAt: Date.now(),
  }
}
