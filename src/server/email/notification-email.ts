import { siteConfig } from "@/config/site"
import type { NotificationCategory, NotificationType } from "@/generated/prisma/enums"
import { COUPON_STATUS_META } from "@/lib/coupon-status"
import { formatDate, formatINR } from "@/lib/format"
import { CATEGORY_META } from "@/lib/notifications"
import { formatIndianMobile } from "@/lib/phone"
import { type NotificationData, readNotificationData } from "@/server/notifications/data"

import { composedEmail, type DetailRow, type EmailContent, firstName } from "./templates"

/**
 * The email for a notification: its title and text, a details block built from the
 * facts stored with it (notifications.data), one button to the page it's about, and a
 * footer saying why it was sent, with email settings and unsubscribe links.
 */

export type NotificationEmailInput = {
  type: NotificationType
  title: string
  body: string
  /** In-app path, made absolute with `appUrl`. */
  href: string | null
  data: unknown
  recipientName: string
  category: NotificationCategory
  appUrl: string
  links: { settings: string; unsubscribe: string }
}

const IST_DATE_TIME = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
})

/** "2026-11-24T06:30:00Z" -> "24 Nov 2026, 12:00 pm IST" (emails are read anywhere). */
function istDateTime(value: unknown): string | null {
  if (typeof value !== "string") return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : `${IST_DATE_TIME.format(date)} IST`
}

function day(value: unknown): string | null {
  if (typeof value !== "string") return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : formatDate(date)
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null)
const money = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) ? formatINR(value) : null

/** Rows whose value is known; the rest are left out. */
function rows(...entries: [label: string, value: string | null, mono?: boolean][]): DetailRow[] {
  return entries.flatMap(([label, value, mono]) => (value ? [{ label, value, mono }] : []))
}

type Parts = {
  preheader: string
  paragraphs?: string[]
  details?: DetailRow[]
  notes?: string[]
  action: string
}

function couponParts(
  data: Partial<NotificationData["COUPON_ISSUED"]>,
  body: string,
  kind: "issued" | "expiring",
): Parts {
  return {
    preheader:
      kind === "issued"
        ? `Show ${text(data.code) ?? "your code"} at the front desk to pay ${money(data.finalFeePaise) ?? "less"}.`
        : `Use it before ${istDateTime(data.expiresAt) ?? "it expires"}.`,
    paragraphs: [body],
    details: rows(
      ["Class", text(data.className)],
      ["Course", text(data.courseTitle)],
      ["Coupon code", text(data.code), true],
      ["Course fee", money(data.baseFeePaise)],
      ["You pay", money(data.finalFeePaise)],
      ["Valid until", istDateTime(data.expiresAt)],
      ["Address", text(data.classAddress)],
      ["Phone", text(data.classPhone) ? formatIndianMobile(text(data.classPhone)!) : null],
    ),
    notes: [
      "At the front desk, show the code (or the QR code on the coupon page) and a photo ID. You pay the class directly; ClassRefer never asks you for the fee.",
    ],
    action: "Open your coupon",
  }
}

function partsFor(type: NotificationType, body: string, raw: unknown): Parts {
  switch (type) {
    case "COUPON_ISSUED":
      return couponParts(readNotificationData(type, raw), body, "issued")
    case "COUPON_EXPIRING":
      return couponParts(readNotificationData(type, raw), body, "expiring")
    case "COUPON_STATUS_CHANGED": {
      const data = readNotificationData(type, raw)
      const status = data.status && COUPON_STATUS_META[data.status]
      return {
        preheader: body,
        paragraphs: [body],
        details: rows(
          ["Class", text(data.className)],
          ["Course", text(data.courseTitle)],
          ["Coupon code", text(data.code), true],
          ["Status", status ? status.label : null],
          ["Fee recorded", money(data.amountCollectedPaise)],
          ["Receipt number", text(data.receiptNumber)],
        ),
        action: "Open your coupon",
      }
    }
    case "REFERRAL_QUALIFIED": {
      const data = readNotificationData(type, raw)
      return {
        preheader: body,
        paragraphs: [body],
        details: rows(
          ["Friend", text(data.friendName)],
          ["Class", text(data.className)],
          ["Reward", money(data.amountPaise)],
          ["Withdraw from", day(data.availableAt)],
        ),
        notes: [
          "Rewards wait 15 days in case an admission is refunded. Then you can withdraw them to UPI.",
        ],
        action: "See your wallet",
      }
    }
    case "REFERRAL_TIER_UNLOCKED": {
      const data = readNotificationData(type, raw)
      return {
        preheader: body,
        paragraphs: [body],
        details: rows(
          ["Badge", text(data.badge)],
          ["Bonus", money(data.bonusPaise)],
          ["Withdraw from", day(data.availableAt)],
          [
            "Next badge",
            text(data.nextBadge) && typeof data.nextTier === "number"
              ? `${data.nextBadge} at ${data.nextTier} friends`
              : null,
          ],
        ),
        action: "See your referrals",
      }
    }
    case "REFERRAL_REVERSED": {
      const data = readNotificationData(type, raw)
      return {
        preheader: body,
        paragraphs: [body],
        details: rows(
          ["Taken back", money(data.amountPaise)],
          [
            data.kind === "bonus" ? "Bonus" : "Friend",
            text(data.kind === "bonus" ? data.badge : data.friendName),
          ],
        ),
        action: "See your wallet",
      }
    }
    case "PAYOUT_PAID": {
      const data = readNotificationData(type, raw)
      return {
        preheader: body,
        paragraphs: [body],
        details: rows(
          ["Amount", money(data.amountPaise)],
          ["UPI ID", text(data.upiId)],
          ["Bank reference", text(data.reference), true],
        ),
        notes: [
          "It can take a few hours to show in your bank app. Quote the bank reference if you ask your bank about it.",
        ],
        action: "See your wallet",
      }
    }
    case "PAYOUT_REJECTED": {
      const data = readNotificationData(type, raw)
      return {
        preheader: body,
        paragraphs: [body],
        details: rows(
          ["Amount", money(data.amountPaise)],
          ["UPI ID", text(data.upiId)],
          ["Reason", text(data.note)],
        ),
        action: "See your wallet",
      }
    }
    case "DISPUTE_CLOSED": {
      const data = readNotificationData(type, raw)
      const reply = text(data.reply)
      return {
        preheader: reply ?? body,
        paragraphs: [reply ? "Here is our reply:" : body],
        notes: reply ? [reply] : [],
        details: rows(
          ["Class", text(data.className)],
          ["Course", text(data.courseTitle)],
          ["Coupon code", text(data.code), true],
          [
            "Outcome",
            data.outcome === "RESOLVED"
              ? "Resolved"
              : data.outcome === "DISMISSED"
                ? "Closed"
                : null,
          ],
        ),
        action: "Open the coupon",
      }
    }
    default:
      return { preheader: body, paragraphs: [body], action: `Open ${siteConfig.name}` }
  }
}

export function notificationEmail(input: NotificationEmailInput): EmailContent {
  const parts = partsFor(input.type, input.body, input.data)
  const category = CATEGORY_META[input.category].label.toLowerCase()
  return composedEmail({
    subject: input.title,
    preheader: parts.preheader,
    heading: input.title,
    paragraphs: [`Hi ${firstName(input.recipientName)},`, ...(parts.paragraphs ?? [])],
    details: parts.details,
    notes: parts.notes,
    action: { label: parts.action, url: `${input.appUrl}${input.href ?? "/"}` },
    footnote: `You're getting this because ${category} are on in your ${siteConfig.name} email settings. You'll always see it in the app too.`,
    footerLinks: [
      { label: "Email settings", url: input.links.settings },
      { label: `Stop ${category} emails`, url: input.links.unsubscribe },
    ],
  })
}
