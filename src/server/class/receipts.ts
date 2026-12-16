import "server-only"

import { createHash } from "node:crypto"

import type { Prisma } from "@/generated/prisma/client"
import { uuidv7 } from "@/lib/ids"
import { logActivity } from "@/server/activity"
import { db } from "@/server/db"
import { databaseError } from "@/server/db/errors"
import { reportError } from "@/server/monitoring"
import { consumeFixedWindow, rateLimitKey } from "@/server/rate-limit"
import {
  cleanFileName,
  deleteReceiptObject,
  detectReceiptType,
  isReceiptStorageConfigured,
  RECEIPT_MAX_BYTES,
  RECEIPT_TYPES,
  type ReceiptContentType,
  RECEIPTS_PER_ADMISSION,
  uploadReceiptObject,
} from "@/server/storage/receipts"

import type { ClassScope } from "./scope"

/**
 * Receipt files for a class's fee-paid admissions. A file is checked (size, real type
 * from its bytes), stored under "<class>/<admission>/<id>.<ext>", and only then
 * recorded. If recording fails, the stored file is removed again.
 */

export type PreparedReceipt = {
  id: string
  storagePath: string
  bytes: Uint8Array
  contentType: ReceiptContentType
  fileName: string
  sizeBytes: number
  sha256: string
}

export type ReceiptCheck = { ok: true; receipt: PreparedReceipt } | { ok: false; message: string }

const MB = 1024 * 1024

/** A browser file field holds a File, or an empty one when nothing was picked. */
export function pickedFile(value: FormDataEntryValue | null): File | null {
  return value instanceof File && value.size > 0 ? value : null
}

/** Receipt files one staff member can upload per hour: a busy front desk, not a script. */
const UPLOAD_LIMIT = { windowSeconds: 60 * 60, max: 60 }

/**
 * Checks a file before it is stored: the admission must be this class's (so nothing is
 * written to storage for another class's admission, even under this class's folder),
 * the hourly upload limit, the size, and the real type from the file's first bytes.
 */
export async function prepareReceipt(
  scope: ClassScope,
  enrollmentId: string,
  file: File,
): Promise<ReceiptCheck> {
  if (!isReceiptStorageConfigured()) {
    return {
      ok: false,
      message: "Receipt uploads aren’t switched on yet. Record the fee without a file.",
    }
  }
  const owned = await db.enrollment.findFirst({
    where: { id: enrollmentId, partnerId: scope.partnerId },
    select: { id: true },
  })
  if (!owned) return { ok: false, message: "We couldn’t find that admission." }
  const limit = await consumeFixedWindow(
    rateLimitKey("user:receipt-upload", scope.userId),
    UPLOAD_LIMIT,
  )
  if (!limit.allowed) {
    return { ok: false, message: "That's a lot of uploads this hour. Try again later." }
  }
  if (file.size > RECEIPT_MAX_BYTES) {
    return {
      ok: false,
      message: `The file is ${(file.size / MB).toFixed(1)} MB. Receipts can be up to ${RECEIPT_MAX_BYTES / MB} MB.`,
    }
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const contentType = detectReceiptType(bytes)
  if (!contentType) {
    return { ok: false, message: "Upload a photo (JPG, PNG or WebP) or a PDF of the receipt." }
  }
  const id = uuidv7()
  return {
    ok: true,
    receipt: {
      id,
      storagePath: `${scope.partnerId}/${enrollmentId}/${id}.${RECEIPT_TYPES[contentType]}`,
      bytes,
      contentType,
      fileName: cleanFileName(file.name, contentType),
      sizeBytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
  }
}

export function receiptRow(
  scope: ClassScope,
  enrollmentId: string,
  receipt: PreparedReceipt,
): Prisma.ReceiptFileUncheckedCreateInput {
  return {
    id: receipt.id,
    enrollmentId,
    partnerId: scope.partnerId,
    storagePath: receipt.storagePath,
    fileName: receipt.fileName,
    contentType: receipt.contentType,
    sizeBytes: receipt.sizeBytes,
    sha256: receipt.sha256,
    uploadedById: scope.userId,
  }
}

/** Writes the receipt row and its activity-log entry, in the caller's transaction. */
export async function recordReceipt(
  tx: Prisma.TransactionClient,
  scope: ClassScope,
  enrollmentId: string,
  receipt: PreparedReceipt,
) {
  await tx.receiptFile.create({
    data: receiptRow(scope, enrollmentId, receipt),
    select: { id: true },
  })
  await logActivity(tx, {
    action: "RECEIPT_UPLOADED",
    actor: { role: "CLASS", userId: scope.userId },
    target: { type: "RECEIPT", id: receipt.id },
    partnerId: scope.partnerId,
    details: {
      enrollmentId,
      fileName: receipt.fileName,
      contentType: receipt.contentType,
      sizeBytes: receipt.sizeBytes,
      sha256: receipt.sha256,
    },
  })
}

/** Best-effort removal of a stored file whose database row was never written. */
export async function discardStoredReceipt(receipt: PreparedReceipt) {
  try {
    await deleteReceiptObject(receipt.storagePath)
  } catch (error) {
    console.error("[receipts] could not remove an unrecorded file", receipt.storagePath, error)
  }
}

export type AttachResult = { ok: true } | { ok: false; message: string }

/** Adds a receipt to an admission that is already fee paid. */
export async function attachReceipt(
  scope: ClassScope,
  enrollmentId: string,
  file: File,
): Promise<AttachResult> {
  const lead = await db.enrollment.findFirst({
    where: { id: enrollmentId, partnerId: scope.partnerId },
    select: { status: true, _count: { select: { receipts: true } } },
  })
  if (!lead) return { ok: false, message: "We couldn’t find that admission." }
  if (lead.status !== "FEE_PAID") {
    return { ok: false, message: "Receipts can be attached once the fee is recorded." }
  }
  if (lead._count.receipts >= RECEIPTS_PER_ADMISSION) {
    return {
      ok: false,
      message: `An admission can have up to ${RECEIPTS_PER_ADMISSION} receipt files.`,
    }
  }

  const prepared = await prepareReceipt(scope, enrollmentId, file)
  if (!prepared.ok) return prepared
  try {
    await uploadReceiptObject(
      prepared.receipt.storagePath,
      prepared.receipt.bytes,
      prepared.receipt.contentType,
    )
  } catch (error) {
    void reportError(error, { source: "receipts", action: "upload" })
    return { ok: false, message: "The receipt couldn’t be uploaded. Try again in a moment." }
  }
  try {
    await db.$transaction((tx) => recordReceipt(tx, scope, enrollmentId, prepared.receipt))
    return { ok: true }
  } catch (error) {
    await discardStoredReceipt(prepared.receipt)
    if (databaseError(error).code === "CR017") {
      return {
        ok: false,
        message: `An admission can have up to ${RECEIPTS_PER_ADMISSION} receipt files.`,
      }
    }
    void reportError(error, { source: "receipts", action: "record", enrollmentId })
    return { ok: false, message: "The receipt couldn’t be saved. Try again in a moment." }
  }
}

/** One of this class's receipts, for download. Null when it isn't the class's. */
export async function findClassReceipt(scope: ClassScope, enrollmentId: string, receiptId: string) {
  return db.receiptFile.findFirst({
    where: { id: receiptId, enrollmentId, partnerId: scope.partnerId },
    select: { storagePath: true, fileName: true },
  })
}
