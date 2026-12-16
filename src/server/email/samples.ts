import "server-only"

import { clientEnv } from "@/env/client"
import type { NotificationType } from "@/generated/prisma/enums"
import { EMAIL_SETTINGS_PATH, NOTIFICATION_CATEGORY } from "@/lib/notifications"
import type { NotificationDataFor } from "@/server/notifications/data"

import { notificationEmail } from "./notification-email"
import type { EmailContent } from "./templates"

/**
 * Sample notifications for the admin template previews (/admin/emails/templates): every
 * kind that is emailed, with fictional data, rendered by the same code as real emails.
 */

type Sample = {
  [T in NotificationType]: {
    id: string
    label: string
    type: T
    title: string
    body: string
    href: string
    data: NotificationDataFor<T>
  }
}[NotificationType]

const DAY = 24 * 60 * 60 * 1000
const at = (days: number) => new Date(Date.UTC(2026, 10, 24, 12, 30) + days * DAY).toISOString()

const COUPON = {
  className: "Vidya Academy",
  courseTitle: "JEE Main + Advanced 2027 (two-year)",
  code: "VIDYA-7K2Q-M4XP",
  baseFeePaise: 18_500_000,
  finalFeePaise: 16_650_000,
  expiresAt: at(14),
  classAddress: "2nd floor, Karve Road, near Nal Stop, Kothrud",
  classPhone: "+912025430011",
}

export const EMAIL_SAMPLES: Sample[] = [
  {
    id: "coupon-issued",
    label: "Coupon issued",
    type: "COUPON_ISSUED",
    title: "Your coupon for Vidya Academy is ready",
    body: "Show VIDYA-7K2Q-M4XP at the front desk before 8 Dec, 6:00 pm. You pay ₹1,66,500 instead of ₹1,85,000.",
    href: "/student/coupons/sample",
    data: COUPON,
  },
  {
    id: "coupon-applied",
    label: "Coupon verified",
    type: "COUPON_STATUS_CHANGED",
    title: "Vidya Academy verified your coupon",
    body: "Next, Vidya Academy confirms your admission to JEE Main + Advanced 2027 (two-year). Then you pay ₹1,66,500 at the class.",
    href: "/student/coupons/sample",
    data: { ...pick(COUPON), status: "APPLIED", finalFeePaise: COUPON.finalFeePaise },
  },
  {
    id: "coupon-admitted",
    label: "Admitted",
    type: "COUPON_STATUS_CHANGED",
    title: "You're admitted to JEE Main + Advanced 2027 (two-year)",
    body: "Pay ₹1,66,500 at Vidya Academy to complete your admission, and ask for a receipt.",
    href: "/student/coupons/sample",
    data: { ...pick(COUPON), status: "ADMITTED", finalFeePaise: COUPON.finalFeePaise },
  },
  {
    id: "coupon-fee-paid",
    label: "Fee recorded",
    type: "COUPON_STATUS_CHANGED",
    title: "Admission complete at Vidya Academy",
    body: "Vidya Academy recorded your payment of ₹1,66,500 (receipt VA/2026/0412).",
    href: "/student/coupons/sample",
    data: {
      ...pick(COUPON),
      status: "FEE_PAID",
      finalFeePaise: COUPON.finalFeePaise,
      amountCollectedPaise: COUPON.finalFeePaise,
      receiptNumber: "VA/2026/0412",
    },
  },
  {
    id: "coupon-rejected",
    label: "Application declined",
    type: "COUPON_STATUS_CHANGED",
    title: "Vidya Academy declined your application",
    body: "Reason given: The batch is full. We can offer a seat in the January batch.",
    href: "/student/coupons/sample",
    data: {
      ...pick(COUPON),
      status: "REJECTED",
      note: "The batch is full. We can offer a seat in the January batch.",
    },
  },
  {
    id: "coupon-expired",
    label: "Coupon expired",
    type: "COUPON_STATUS_CHANGED",
    title: "Your coupon for Vidya Academy has expired",
    body: "VIDYA-7K2Q-M4XP wasn't used before 8 Dec 2026. You can get a new coupon for JEE Main + Advanced 2027 (two-year) at any time.",
    href: "/student/coupons/sample",
    data: { ...pick(COUPON), status: "EXPIRED" },
  },
  {
    id: "coupon-expiring",
    label: "Expiry reminder",
    type: "COUPON_EXPIRING",
    title: "Your coupon for Vidya Academy expires soon",
    body: "Use VIDYA-7K2Q-M4XP at the front desk before 8 Dec, 6:00 pm to pay ₹1,66,500 instead of ₹1,85,000 for JEE Main + Advanced 2027 (two-year).",
    href: "/student/coupons/sample",
    data: { ...COUPON, expiresAt: at(1) },
  },
  {
    id: "reward-earned",
    label: "Reward earned",
    type: "REFERRAL_QUALIFIED",
    title: "You earned ₹1,000",
    body: "Rohan paid their fee at Vidya Academy. You can withdraw the reward from 9 Dec 2026.",
    href: "/student/wallet",
    data: {
      friendName: "Rohan Mehta",
      className: "Vidya Academy",
      amountPaise: 100_000,
      availableAt: at(15),
    },
  },
  {
    id: "tier-bonus",
    label: "Tier bonus",
    type: "REFERRAL_TIER_UNLOCKED",
    title: "Bronze badge: ₹300 bonus",
    body: "3 friends have joined and paid, so you earned a ₹300 bonus on top of your rewards. You can withdraw it from 9 Dec 2026. Silver unlocks at 5 friends.",
    href: "/student/referrals",
    data: {
      tier: 3,
      badge: "Bronze",
      bonusPaise: 30_000,
      availableAt: at(15),
      nextTier: 5,
      nextBadge: "Silver",
    },
  },
  {
    id: "reward-reversed",
    label: "Reward taken back",
    type: "REFERRAL_REVERSED",
    title: "Your ₹1,000 referral reward was reversed",
    body: "Sneha's admission no longer counts, so the reward has been taken back from your wallet. Contact the ClassRefer team if you think this is a mistake.",
    href: "/student/wallet",
    data: { kind: "reward", amountPaise: 100_000, friendName: "Sneha Iyer" },
  },
  {
    id: "payout-paid",
    label: "Payout sent",
    type: "PAYOUT_PAID",
    title: "Payout sent",
    body: "₹1,000 was sent to aarav.k@okhdfc. Bank reference 629817364510.",
    href: "/student/wallet",
    data: { amountPaise: 100_000, upiId: "aarav.k@okhdfc", reference: "629817364510" },
  },
  {
    id: "payout-rejected",
    label: "Payout not sent",
    type: "PAYOUT_REJECTED",
    title: "Payout not sent",
    body: "The UPI ID did not match the account holder's name. Please check it and request again. The ₹1,000 is back in your wallet.",
    href: "/student/wallet",
    data: {
      amountPaise: 100_000,
      upiId: "kabir.s@ybl",
      note: "The UPI ID did not match the account holder's name. Please check it and request again.",
    },
  },
  {
    id: "dispute-closed",
    label: "Reply to a problem report",
    type: "DISPUTE_CLOSED",
    title: "We’ve resolved your report about Disha Competitive Academy",
    body: "We spoke to Disha. The ₹2,500 registration fee isn't allowed on a ClassRefer coupon, and they've agreed to refund it at your next visit.",
    href: "/student/coupons/sample#problem-reports",
    data: {
      outcome: "RESOLVED",
      className: "Disha Competitive Academy",
      courseTitle: "MPSC Rajyaseva Prelims + Mains",
      code: "DISHA-3PQ8-T2WN",
      reply:
        "We spoke to Disha. The ₹2,500 registration fee isn't allowed on a ClassRefer coupon, and they've agreed to refund it at your next visit. If they don't, reply to this report from your coupon page and we'll step in.",
    },
  },
]

/** The coupon facts a status change keeps. */
function pick(coupon: typeof COUPON) {
  return { className: coupon.className, courseTitle: coupon.courseTitle, code: coupon.code }
}

export function renderSample(sample: Sample): EmailContent {
  const base = clientEnv.NEXT_PUBLIC_APP_URL
  return notificationEmail({
    type: sample.type,
    title: sample.title,
    body: sample.body,
    href: sample.href,
    data: sample.data,
    recipientName: "Aarav Kulkarni",
    category: NOTIFICATION_CATEGORY[sample.type] ?? "COUPON_UPDATES",
    appUrl: base,
    links: {
      settings: `${base}${EMAIL_SETTINGS_PATH}`,
      unsubscribe: `${base}/unsubscribe?t=sample`,
    },
  })
}
