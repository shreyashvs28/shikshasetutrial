import "server-only"

import { getLatestNotifications } from "@/server/queries/notifications"

/** A reward worth celebrating once, keyed by the notification that announced it. */
export type CelebrationMoment = { id: string; title: string; kind: "tier" | "first-reward" }

/**
 * Rewards to celebrate, read from the student's latest notifications (display only; the
 * notifications themselves are untouched): a new tier bonus, or the very first ₹1,000
 * referral reward. Only unread ones count, so an old reward never sets it off. Which of
 * these the student has already seen is remembered in their browser (RewardCelebration).
 */
export async function getCelebrationMoments(
  userId: string,
  /** Friends rewarded so far (a promise, so both reads run at once). */
  rewardedCount: number | Promise<number>,
): Promise<CelebrationMoment[]> {
  const [{ items }, rewarded] = await Promise.all([
    getLatestNotifications(userId, 20),
    rewardedCount,
  ])
  const moments: CelebrationMoment[] = []
  for (const item of items) {
    if (item.readAt) continue
    if (item.type === "REFERRAL_TIER_UNLOCKED")
      moments.push({ id: item.id, title: item.title, kind: "tier" })
    else if (item.type === "REFERRAL_QUALIFIED" && rewarded === 1)
      moments.push({ id: item.id, title: item.title, kind: "first-reward" })
  }
  // A tier bonus outranks the reward that came with it.
  return moments.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "tier" ? -1 : 1))
}
