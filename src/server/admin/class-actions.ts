"use server"

import type { Route } from "next"
import { refresh, updateTag } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import { type FormState, formValues } from "@/lib/form-state"
import { fieldErrors } from "@/lib/validation/auth"
import {
  classDetailsSchema,
  courseSchema,
  createClassSchema,
  REASON_LENGTH,
  termsSchema,
} from "@/lib/validation/admin"
import { requireAdmin } from "@/server/auth/session"
import { db } from "@/server/db"
import { reportError } from "@/server/monitoring"
import { CATALOG_TAG, classTag } from "@/server/queries/catalog"

import {
  changeClassStatus,
  changeClassTerms,
  ClassChangeError,
  createClass,
  createCourse,
  type CourseInput,
  setCourseOpen,
  type StatusChange,
  updateClassDetails,
  updateCourse,
} from "./classes"

/**
 * Admin server actions for classes and courses. Each starts with requireAdmin(), makes
 * its change and its audit record in one transaction (src/server/admin/classes.ts), then
 * refreshes the public catalog so students see the change at once.
 */

const now = () => Date.now()

function failed(values: Record<string, string>, error: unknown, what: string): FormState {
  if (error instanceof ClassChangeError) {
    return error.field
      ? {
          status: "error",
          fieldErrors: { [error.field]: error.message },
          values,
          submittedAt: now(),
        }
      : { status: "error", message: error.message, values, submittedAt: now() }
  }
  void reportError(error, { source: "admin", action: what })
  return {
    status: "error",
    message: "That didn't save. Try again in a moment.",
    values,
    submittedAt: now(),
  }
}

function invalid(values: Record<string, string>, error: z.ZodError): FormState {
  return { status: "error", fieldErrors: fieldErrors(error), values, submittedAt: now() }
}

function refreshCatalog(slugs: string[]) {
  updateTag(CATALOG_TAG)
  for (const slug of slugs) updateTag(classTag(slug))
}

const idSchema = z.uuid()
const classPage = (id: string, query?: string) =>
  `/admin/classes/${id}${query ? `?${query}` : ""}` as Route

export async function createClassAction(_previous: FormState, formData: FormData) {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const parsed = createClassSchema.safeParse(values)
  if (!parsed.success) return invalid(values, parsed.error)

  let id: string
  try {
    const created = await db.$transaction((tx) => createClass(tx, user.id, parsed.data))
    id = created.id
  } catch (error) {
    return failed(values, error, "create class")
  }
  // Pending classes aren't public, but the catalog's counts and lists are refreshed anyway.
  refreshCatalog([])
  redirect(classPage(id, "saved=created"))
}

export async function updateClassDetailsAction(_previous: FormState, formData: FormData) {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const partnerId = idSchema.safeParse(values.partnerId)
  const parsed = classDetailsSchema.safeParse(values)
  if (!partnerId.success) return failed(values, new ClassChangeError("Reload the page."), "")
  if (!parsed.success) return invalid(values, parsed.error)

  try {
    const result = await db.$transaction((tx) =>
      updateClassDetails(tx, user.id, partnerId.data, parsed.data),
    )
    refreshCatalog(result.slugs)
  } catch (error) {
    return failed(values, error, "update class")
  }
  redirect(classPage(partnerId.data, "saved=details"))
}

export async function changeTermsAction(_previous: FormState, formData: FormData) {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const partnerId = idSchema.safeParse(values.partnerId)
  const expected = z
    .object({
      expectedDiscountBps: z.coerce.number().int(),
      expectedCommissionBps: z.coerce.number().int(),
      expectedValidityDays: z.coerce.number().int(),
    })
    .safeParse(values)
  if (!partnerId.success || !expected.success) {
    return failed(values, new ClassChangeError("Reload the page and try again."), "")
  }
  const parsed = termsSchema.safeParse(values)
  if (!parsed.success) return invalid(values, parsed.error)

  let openCoupons = 0
  try {
    const { reason, ...next } = parsed.data
    const result = await db.$transaction((tx) =>
      changeClassTerms(tx, user.id, {
        partnerId: partnerId.data,
        expected: {
          discountBps: expected.data.expectedDiscountBps,
          commissionBps: expected.data.expectedCommissionBps,
          couponValidityDays: expected.data.expectedValidityDays,
        },
        next,
        reason,
      }),
    )
    openCoupons = result.openCoupons
    refreshCatalog([result.slug])
  } catch (error) {
    return failed(values, error, "change terms")
  }
  redirect(classPage(partnerId.data, `saved=terms&kept=${openCoupons}`))
}

const statusSchema = z.object({
  partnerId: z.uuid(),
  change: z.enum(["APPROVE", "SUSPEND", "REACTIVATE"]),
  reason: z
    .string()
    .trim()
    .max(REASON_LENGTH.max, { error: `Keep it under ${REASON_LENGTH.max} characters.` })
    .optional(),
})

const STATUS_DONE: Record<StatusChange, string> = {
  APPROVE: "Approved. The class is live and accepting coupons.",
  SUSPEND: "Suspended. The class is hidden and its staff are signed out.",
  REACTIVATE: "Reactivated. The class is live again.",
}

export async function changeClassStatusAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const parsed = statusSchema.safeParse(values)
  if (!parsed.success) return invalid(values, parsed.error)
  const { change, partnerId } = parsed.data
  const reason = parsed.data.reason || null
  if (change === "SUSPEND" && (!reason || reason.length < REASON_LENGTH.min)) {
    return {
      status: "error",
      fieldErrors: { reason: "Say why. The reason is saved in the audit log." },
      values,
      submittedAt: now(),
    }
  }

  try {
    const result = await db.$transaction((tx) =>
      changeClassStatus(tx, user.id, { partnerId, change, reason }),
    )
    refreshCatalog([result.slug])
  } catch (error) {
    return failed(values, error, "change class status")
  }
  refresh()
  return { status: "success", message: STATUS_DONE[change], submittedAt: now() }
}

function courseInput(data: z.infer<typeof courseSchema>): CourseInput & { note: string | null } {
  return {
    title: data.title,
    description: data.description,
    examTrack: data.examTrack as CourseInput["examTrack"],
    mode: data.mode as CourseInput["mode"],
    durationMonths: data.durationMonths,
    baseFeePaise: data.baseFeePaise,
    batchStartsOn: data.batchStartsOn,
    note: data.note,
  }
}

export async function createCourseAction(_previous: FormState, formData: FormData) {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const partnerId = idSchema.safeParse(values.partnerId)
  const parsed = courseSchema.safeParse(values)
  if (!partnerId.success) return failed(values, new ClassChangeError("Reload the page."), "")
  if (!parsed.success) return invalid(values, parsed.error)

  try {
    const result = await db.$transaction((tx) =>
      createCourse(tx, user.id, {
        ...courseInput(parsed.data),
        partnerId: partnerId.data,
        isActive: values.isActive === "on",
      }),
    )
    refreshCatalog([result.classSlug])
  } catch (error) {
    return failed(values, error, "create course")
  }
  redirect(classPage(partnerId.data, "saved=course#courses"))
}

export async function updateCourseAction(_previous: FormState, formData: FormData) {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const ids = z.object({ partnerId: z.uuid(), courseId: z.uuid() }).safeParse(values)
  const parsed = courseSchema.safeParse(values)
  if (!ids.success) return failed(values, new ClassChangeError("Reload the page."), "")
  if (!parsed.success) return invalid(values, parsed.error)

  try {
    const result = await db.$transaction((tx) =>
      updateCourse(tx, user.id, { ...courseInput(parsed.data), ...ids.data }),
    )
    refreshCatalog([result.classSlug])
  } catch (error) {
    return failed(values, error, "update course")
  }
  redirect(classPage(ids.data.partnerId, "saved=course#courses"))
}

export async function setCourseOpenAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requireAdmin()
  const values = formValues(formData)
  const parsed = z
    .object({ partnerId: z.uuid(), courseId: z.uuid(), open: z.enum(["true", "false"]) })
    .safeParse(values)
  if (!parsed.success) return failed(values, new ClassChangeError("Reload the page."), "")
  const open = parsed.data.open === "true"
  try {
    const result = await db.$transaction((tx) =>
      setCourseOpen(tx, user.id, { ...parsed.data, open }),
    )
    refreshCatalog([result.classSlug])
  } catch (error) {
    return failed(values, error, "open or close course")
  }
  refresh()
  return {
    status: "success",
    message: open
      ? "Course opened. Students can get coupons for it."
      : "Course closed. No new coupons; issued ones stay valid.",
    submittedAt: now(),
  }
}
