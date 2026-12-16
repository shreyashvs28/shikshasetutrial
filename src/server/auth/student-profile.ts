import "server-only"

import { generateReferralCode } from "@/lib/codes"
import { formatINR } from "@/lib/format"
import { mailbox } from "@/lib/mailbox"
import { REFERRAL_REWARD_PAISE } from "@/lib/referrals"
import { db } from "@/server/db"
import { databaseError } from "@/server/db/errors"
import { notify } from "@/server/notifications/notify"

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002"
}

export async function referralCodeExists(code: string): Promise<boolean> {
  return (await db.studentProfile.count({ where: { referralCode: code } })) > 0
}

/**
 * True when `email` delivers to the same mailbox as the code owner's address
 * (aarav.k+2@gmail.com and aaravk@gmail.com are one person): a self-referral.
 */
export async function referrerUsesSameMailbox(code: string, email: string): Promise<boolean> {
  const referrer = await db.studentProfile.findUnique({
    where: { referralCode: code },
    select: { user: { select: { email: true } } },
  })
  return referrer ? mailbox(referrer.user.email) === mailbox(email) : false
}

/**
 * Every student has a profile with a permanent referral code. Idempotent: safe to
 * call from the sign-up hook and again from the student guard as a repair.
 */
export async function ensureStudentProfile(user: { id: string; name: string }) {
  const existing = await db.studentProfile.findUnique({ where: { userId: user.id } })
  if (existing) return existing

  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await db.studentProfile.create({
        data: { userId: user.id, referralCode: generateReferralCode(firstName(user.name)) },
      })
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      // Either another request created the profile, or the code was taken. Re-check.
      const raced = await db.studentProfile.findUnique({ where: { userId: user.id } })
      if (raced) return raced
    }
  }
  throw new Error("Could not allocate a unique referral code")
}

/**
 * Records who referred a new student. Attribution happens once, at sign-up, and can
 * never change afterwards (referrals.referee_id is unique). A student can't refer
 * themselves, by the same account or by another address of the same mailbox; the
 * database refuses both too (referrals_not_self, cr_referrals_guard).
 */
export async function attributeReferral(refereeProfileId: string, code: string): Promise<void> {
  const referrer = await db.studentProfile.findUnique({
    where: { referralCode: code },
    select: { id: true, userId: true, user: { select: { email: true } } },
  })
  if (!referrer || referrer.id === refereeProfileId) return

  const referee = await db.studentProfile.findUniqueOrThrow({
    where: { id: refereeProfileId },
    select: { user: { select: { name: true, email: true } } },
  })
  if (mailbox(referrer.user.email) === mailbox(referee.user.email)) return

  try {
    const referral = await db.referral.create({
      data: { referrerId: referrer.id, refereeId: refereeProfileId },
    })
    const friend = firstName(referee.user.name)
    await notify(db, {
      userId: referrer.userId,
      type: "REFERRAL_JOINED",
      title: `${friend} joined with your code`,
      body: `You'll earn ${formatINR(REFERRAL_REWARD_PAISE)} when ${friend} pays their fee at a partner class.`,
      href: "/student/referrals",
      dedupeKey: `referral-joined:${referral.id}`,
    })
  } catch (error) {
    if (isUniqueViolation(error)) return
    // The database's self-referral check (another address of the same mailbox).
    if (databaseError(error).code === "CR012") return
    throw error
  }
}
