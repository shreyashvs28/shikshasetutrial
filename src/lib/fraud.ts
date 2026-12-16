import type { FraudFlagStatus, FraudSignal } from "@/generated/prisma/enums"

/**
 * The fraud queue's vocabulary and thresholds. Automatic signals are detected in
 * src/server/fraud/signals.ts; an admin closes every flag by dismissing or confirming it.
 */

export const FRAUD_RULES = {
  /** A class declined or lost this many applied students, and this share of them... */
  declineMin: 3,
  declineShare: 0.4,
  /** ...in this many days. */
  declineWindowDays: 30,
  /** Admitted with no fee recorded after this many days. */
  admittedNoFeeDays: 21,
  /** This many of one referrer's friends paid within this many days. */
  referralBurstMin: 3,
  referralBurstDays: 7,
  /** This many "wrong fee" reports against one class in this many days. */
  wrongFeeReportsMin: 2,
  wrongFeeWindowDays: 30,
} as const

export const FRAUD_SIGNAL_META: Record<FraudSignal, { label: string; description: string }> = {
  HIGH_DECLINE_RATE: {
    label: "Many students declined",
    description: `The class declined or lost ${FRAUD_RULES.declineMin} or more applied students (${FRAUD_RULES.declineShare * 100}% or more of them) in ${FRAUD_RULES.declineWindowDays} days. It may be admitting them outside ClassRefer to avoid commission.`,
  },
  ADMITTED_NO_FEE: {
    label: "Admitted, no fee recorded",
    description: `The student was admitted more than ${FRAUD_RULES.admittedNoFeeDays} days ago and the class hasn't recorded a fee.`,
  },
  OVERCHARGED: {
    label: "Charged more than the coupon fee",
    description: "The class recorded more than the fee locked on the coupon.",
  },
  SHARED_UPI: {
    label: "Shared UPI ID",
    description: "The same UPI ID is on payout requests from different students.",
  },
  SAME_IP_REFERRAL: {
    label: "Referral from the same network",
    description:
      "A referrer and their friend signed in from the same IP address. The reward is held until you decide.",
  },
  REFERRAL_BURST: {
    label: "Burst of paid referrals",
    description: `${FRAUD_RULES.referralBurstMin} or more of one referrer's friends paid within ${FRAUD_RULES.referralBurstDays} days.`,
  },
  WRONG_FEE_REPORTS: {
    label: "Repeated wrong-fee reports",
    description: `${FRAUD_RULES.wrongFeeReportsMin} or more students reported being charged a different fee by the class in ${FRAUD_RULES.wrongFeeWindowDays} days.`,
  },
  REWARD_NOT_RECOVERED: {
    label: "Reward already withdrawn",
    description:
      "A referral was voided after the referrer had withdrawn its reward or tier bonus, so that money couldn't be taken back automatically.",
  },
  SAME_DEVICE_REFERRAL: {
    label: "Referral from the same device",
    description:
      "A referrer and their friend signed in on the same device (the same device ID, or the same browser traits on the same IP address). Siblings often share a phone, so check before acting. The reward is held until you decide.",
  },
  SAME_MAILBOX: {
    label: "Same mailbox as another account",
    description:
      "The referred friend's email delivers to the same mailbox as another account (Gmail ignores dots, and most providers ignore a +tag). The reward is held until you decide.",
  },
  PHONE_IN_UPI: {
    label: "Friend's phone in a UPI ID",
    description:
      "The friend's phone number is in a UPI ID the referrer asked to be paid to, or the referrer's number is in the friend's. The reward is held until you decide.",
  },
  MANUAL: {
    label: "Raised by an admin",
    description: "A member of the ClassRefer team flagged this for review.",
  },
}

export const FRAUD_FLAG_STATUS_LABEL: Record<FraudFlagStatus, string> = {
  OPEN: "Open",
  DISMISSED: "Dismissed",
  CONFIRMED: "Confirmed",
}

export const FRAUD_SUMMARY_LENGTH = { min: 10, max: 500 } as const
export const FRAUD_NOTE_MAX = 1000
