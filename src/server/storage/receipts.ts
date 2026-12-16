import "server-only"

import { env } from "@/env/server"

/**
 * Fee receipt files in a private Supabase Storage bucket, through the Storage REST API
 * (no SDK). The server holds the secret key; browsers never talk to Storage except
 * through a signed download link that lasts one minute, handed out after the app has
 * checked the class.
 *
 * Switched off until SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set.
 */

export const RECEIPTS_BUCKET = "receipts"
/** Keeps an upload under hosting request limits (about 4.5 MB on Vercel). */
export const RECEIPT_MAX_BYTES = 4 * 1024 * 1024
export const RECEIPTS_PER_ADMISSION = 5

export const RECEIPT_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const

export type ReceiptContentType = keyof typeof RECEIPT_TYPES

export class StorageError extends Error {
  override readonly name = "StorageError"
}

export function isReceiptStorageConfigured(): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY)
}

function config() {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new StorageError("Receipt storage isn't configured")
  }
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  // New secret keys aren't JWTs and go only in `apikey`; the legacy service_role key
  // is a JWT that Storage also expects as the bearer token.
  const headers: Record<string, string> = { apikey: key }
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`
  return { base: `${env.SUPABASE_URL}/storage/v1`, headers }
}

const objectPath = (path: string) => path.split("/").map(encodeURIComponent).join("/")

async function storageRequest(
  method: string,
  path: string,
  init: { body?: BodyInit; headers?: Record<string, string>; json?: unknown } = {},
): Promise<Response> {
  const { base, headers } = config()
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...headers,
      ...(init.json !== undefined ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  })
  return response
}

async function failure(response: Response, what: string): Promise<StorageError> {
  const text = await response.text().catch(() => "")
  return new StorageError(`${what} failed: ${response.status} ${text.slice(0, 200)}`)
}

/** "Not found" comes back as 404, or as 400 with a JSON body that says 404. */
async function isNotFound(response: Response): Promise<boolean> {
  if (response.status === 404) return true
  if (response.status !== 400) return false
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { statusCode?: string } | null
  return body?.statusCode === "404"
}

let bucketReady: Promise<void> | null = null

/**
 * Makes sure the bucket exists and is private (creating it on first use). Refuses to
 * store anything in a bucket someone has made public.
 */
export function ensureReceiptsBucket(): Promise<void> {
  bucketReady ??= (async () => {
    const found = await storageRequest("GET", `/bucket/${RECEIPTS_BUCKET}`)
    if (found.ok) {
      const bucket = (await found.json()) as {
        public?: boolean
        file_size_limit?: number | null
        allowed_mime_types?: string[] | null
      }
      if (bucket.public) {
        throw new StorageError(
          `The "${RECEIPTS_BUCKET}" bucket is public. Make it private in Supabase before storing receipts.`,
        )
      }
      // A bucket made by hand may accept any size or type. The app checks both itself;
      // the bucket's own limits are a second line, so tighten them when they're looser.
      const allowed = Object.keys(RECEIPT_TYPES)
      const looser =
        !bucket.file_size_limit ||
        bucket.file_size_limit > RECEIPT_MAX_BYTES ||
        !bucket.allowed_mime_types?.length ||
        bucket.allowed_mime_types.some((type) => !allowed.includes(type))
      if (looser) {
        const updated = await storageRequest("PUT", `/bucket/${RECEIPTS_BUCKET}`, {
          json: {
            id: RECEIPTS_BUCKET,
            name: RECEIPTS_BUCKET,
            public: false,
            file_size_limit: RECEIPT_MAX_BYTES,
            allowed_mime_types: allowed,
          },
        })
        if (!updated.ok) {
          console.warn(
            `[receipts] couldn't tighten the "${RECEIPTS_BUCKET}" bucket's limits (${updated.status}); the app's own checks still apply`,
          )
        }
      }
      return
    }
    if (!(await isNotFound(found))) throw await failure(found, "Checking the receipts bucket")
    const created = await storageRequest("POST", "/bucket", {
      json: {
        id: RECEIPTS_BUCKET,
        name: RECEIPTS_BUCKET,
        public: false,
        file_size_limit: RECEIPT_MAX_BYTES,
        allowed_mime_types: Object.keys(RECEIPT_TYPES),
      },
    })
    // 409: someone else created it in the meantime.
    if (!created.ok && created.status !== 409) {
      throw await failure(created, "Creating the receipts bucket")
    }
  })().catch((error: unknown) => {
    bucketReady = null
    throw error
  })
  return bucketReady
}

export async function uploadReceiptObject(
  path: string,
  bytes: Uint8Array,
  contentType: ReceiptContentType,
): Promise<void> {
  const send = () =>
    storageRequest("POST", `/object/${RECEIPTS_BUCKET}/${objectPath(path)}`, {
      body: new Blob([bytes as BlobPart], { type: contentType }),
      headers: {
        "content-type": contentType,
        "x-upsert": "false",
        "cache-control": "max-age=3600",
      },
    })
  await ensureReceiptsBucket()
  let response = await send()
  if (await isNotFound(response)) {
    // The bucket was removed since this server last checked: set it up again, once.
    bucketReady = null
    await ensureReceiptsBucket()
    response = await send()
  }
  if (!response.ok) throw await failure(response, "Uploading a receipt")
}

/** A one-minute link that downloads the file under `downloadName`. */
export async function signedReceiptUrl(path: string, downloadName: string): Promise<string> {
  const response = await storageRequest(
    "POST",
    `/object/sign/${RECEIPTS_BUCKET}/${objectPath(path)}`,
    { json: { expiresIn: 60 } },
  )
  if (!response.ok) throw await failure(response, "Signing a receipt link")
  const { signedURL } = (await response.json()) as { signedURL?: string }
  if (!signedURL) throw new StorageError("Storage didn't return a signed link")
  const { base } = config()
  const url = new URL(`${base}${signedURL}`)
  url.searchParams.set("download", downloadName)
  return url.toString()
}

/** Removes an object (used to clean up when the database write after an upload fails). */
export async function deleteReceiptObject(path: string): Promise<void> {
  const response = await storageRequest("DELETE", `/object/${RECEIPTS_BUCKET}`, {
    json: { prefixes: [path] },
  })
  if (!response.ok) throw await failure(response, "Deleting a receipt")
}

/**
 * The file type from its first bytes (JPEG, PNG, WebP or PDF), ignoring whatever the
 * browser claimed. Null for anything else.
 */
export function detectReceiptType(bytes: Uint8Array): ReceiptContentType | null {
  const starts = (...values: number[]) => values.every((value, index) => bytes[index] === value)
  const ascii = (from: number, text: string) =>
    [...text].every((char, index) => bytes[from + index] === char.charCodeAt(0))
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg"
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png"
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp"
  if (ascii(0, "%PDF-")) return "application/pdf"
  return null
}

/** A file name that is safe to show and to use as a download name. */
export function cleanFileName(name: string, contentType: ReceiptContentType): string {
  const base = name
    .replace(/[\\/]/g, "_")
    // Control characters, quotes and characters Windows refuses in file names.
    .replace(/[\u0000-\u001f\u007f"<>:|?*]/g, "")
    // Zero-width and text-direction characters, which can make "gpj.exe" read as
    // "exe.jpg" on screen.
    .replace(/[\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .trim()
    .slice(0, 120)
  const extension = RECEIPT_TYPES[contentType]
  const stem = base.replace(/\.[A-Za-z0-9]{1,5}$/, "") || "receipt"
  return `${stem}.${extension}`
}
