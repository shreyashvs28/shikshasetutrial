import "@/lib/zod-config"

import { z } from "zod"

import { EXAMS, MODES } from "@/lib/catalog"
import { COMMISSION_BPS_RANGE, DISCOUNT_BPS_RANGE } from "@/lib/pricing"

import { emailField } from "./auth"

/**
 * Admin form schemas (classes, terms, courses). The database has the same limits as
 * CHECK constraints (prisma/migrations), so these give friendly messages, not safety.
 */

export const VALIDITY_DAYS_RANGE = { min: 1, max: 90 } as const
export const REASON_LENGTH = { min: 5, max: 1000 } as const
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, { error: `${label}: up to ${max.toLocaleString("en-IN")} characters.` })
    .transform((value) => value || null)

/** "15", "12.5" or "7.25" (percent, up to two decimals) as basis points. */
export function parsePercentToBps(input: string): number | null {
  const compact = input.trim().replace(/%$/, "").trim()
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(compact)) return null
  const [whole = "0", fraction = ""] = compact.split(".")
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
}

/** 1250 -> "12.5", for prefilling a percent field. */
export function bpsInput(bps: number): string {
  const percent = bps / 100
  return Number.isInteger(percent) ? String(percent) : percent.toFixed(2).replace(/0$/, "")
}

const percentField = (range: { min: number; max: number }, label: string) =>
  z.string().transform((value, ctx) => {
    const bps = parsePercentToBps(value)
    if (bps === null || bps < range.min || bps > range.max) {
      ctx.addIssue({
        code: "custom",
        message: `${label} must be between ${bpsInput(range.min)}% and ${bpsInput(range.max)}%, with up to two decimals.`,
      })
      return z.NEVER
    }
    return bps
  })

const validityField = z.coerce
  .number({ error: "Enter the number of days." })
  .int({ error: "Use whole days." })
  .min(VALIDITY_DAYS_RANGE.min, { error: `At least ${VALIDITY_DAYS_RANGE.min} day.` })
  .max(VALIDITY_DAYS_RANGE.max, { error: `At most ${VALIDITY_DAYS_RANGE.max} days.` })

export const termsFields = {
  discountBps: percentField(DISCOUNT_BPS_RANGE, "The discount"),
  commissionBps: percentField(COMMISSION_BPS_RANGE, "The commission"),
  couponValidityDays: validityField,
}

export const reasonField = z
  .string()
  .trim()
  .min(REASON_LENGTH.min, { error: "Say why. It's saved in the audit log." })
  .max(REASON_LENGTH.max, {
    error: `Keep it under ${REASON_LENGTH.max.toLocaleString("en-IN")} characters.`,
  })

export const classDetailsSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, { error: "Enter the class's name." })
    .max(120, { error: "Up to 120 characters." }),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, { error: "At least 3 characters." })
    .max(60, { error: "Up to 60 characters." })
    .regex(SLUG_PATTERN, { error: "Use lowercase letters, numbers and single dashes." }),
  tagline: optionalText(140, "Tagline"),
  description: optionalText(2000, "Description"),
  addressLine: z
    .string()
    .trim()
    .min(5, { error: "Enter the street address." })
    .max(200, { error: "Up to 200 characters." }),
  locality: z
    .string()
    .trim()
    .min(2, { error: "Enter the area, e.g. Kothrud." })
    .max(60, { error: "Up to 60 characters." }),
  city: z
    .string()
    .trim()
    .min(2, { error: "Enter the city." })
    .max(60, { error: "Up to 60 characters." }),
  pincode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, { error: "Enter the 6-digit PIN code." }),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 ()-]{6,18}[0-9]$/, {
      error: "Enter a phone number, e.g. +91 20 4120 3301.",
    }),
  email: emailField,
  website: z
    .string()
    .trim()
    .max(200, { error: "Up to 200 characters." })
    .transform((value, ctx) => {
      if (!value) return null
      try {
        const url = new URL(value)
        if (url.protocol === "https:" || url.protocol === "http:") return url.toString()
      } catch {
        // Not a URL: reported below.
      }
      ctx.addIssue({ code: "custom", message: "Enter the full address, e.g. https://example.com" })
      return z.NEVER
    }),
  establishedYear: z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (!value) return null
      const year = Number(value)
      if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear()) {
        ctx.addIssue({ code: "custom", message: "Enter a year, e.g. 2009." })
        return z.NEVER
      }
      return year
    }),
})

export const createClassSchema = classDetailsSchema.extend(termsFields)

export const termsSchema = z.object({ ...termsFields, reason: reasonField })

const EXAM_IDS = EXAMS.map((exam) => exam.id) as [string, ...string[]]
const MODE_IDS = MODES.map((mode) => mode.id) as [string, ...string[]]

/** "1,85,000" or "185000" (whole rupees) as paise. */
export function parseWholeRupees(input: string): number | null {
  const compact = input.trim().replace(/[₹,\s]/g, "")
  if (!/^\d{1,8}$/.test(compact)) return null
  const paise = Number(compact) * 100
  return paise > 0 && paise <= 2_147_483_600 ? paise : null
}

export const courseSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, { error: "Enter the course title." })
    .max(160, { error: "Up to 160 characters." }),
  description: optionalText(2000, "Description"),
  examTrack: z.enum(EXAM_IDS, { error: "Choose the exam." }),
  mode: z.enum(MODE_IDS, { error: "Choose how it's taught." }),
  durationMonths: z.coerce
    .number({ error: "Enter the length in months." })
    .int({ error: "Use whole months." })
    .min(1, { error: "At least 1 month." })
    .max(60, { error: "At most 60 months." }),
  baseFeePaise: z.string().transform((value, ctx) => {
    const paise = parseWholeRupees(value)
    if (paise === null) {
      ctx.addIssue({ code: "custom", message: "Enter the fee in whole rupees, e.g. 185000." })
      return z.NEVER
    }
    return paise
  }),
  batchStartsOn: z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (!value) return null
      const date = new Date(`${value}T00:00:00Z`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime())) {
        ctx.addIssue({ code: "custom", message: "Pick a date." })
        return z.NEVER
      }
      return date
    }),
  note: optionalText(1000, "Note"),
})
