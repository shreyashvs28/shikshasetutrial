import "server-only"

import { createHmac, hkdfSync } from "node:crypto"

import { env } from "@/env/server"
import { uuidv7 } from "@/lib/ids"
import { db } from "@/server/db"

/**
 * Device sightings for the referral fraud checks. The sign-up and sign-in pages set two
 * first-party cookies (src/components/auth/device-marker.tsx): a random device ID, and a
 * short string of browser traits. At each student sign-in the server stores keyed hashes
 * of them, never the values, so the table can only say "these two accounts used the same
 * device", not which device it was.
 *
 * The key is derived from BETTER_AUTH_SECRET. Rotating that secret starts new hashes, so
 * matches with sightings from before the rotation are lost.
 */

const DEVICE_ID_PATTERN = /^[0-9a-f]{32}$/
const TRAITS_MAX_LENGTH = 300

let key: Buffer | null = null
function hashKey(): Buffer {
  key ??= Buffer.from(
    hkdfSync("sha256", env.BETTER_AUTH_SECRET, "classrefer", "device-sightings-v1", 32),
  )
  return key
}

const keyedHash = (kind: string, value: string) =>
  createHmac("sha256", hashKey()).update(`${kind}:${value}`).digest("hex")

export type DeviceSignals = { deviceId: string | undefined; traits: string | undefined }

/** The hashes to store, or null when the device ID cookie is missing or malformed. */
export function deviceHashes(signals: DeviceSignals) {
  const deviceId = signals.deviceId?.trim().toLowerCase()
  if (!deviceId || !DEVICE_ID_PATTERN.test(deviceId)) return null
  const traits = signals.traits?.trim()
  return {
    deviceHash: keyedHash("device", deviceId),
    traitsHash: traits && traits.length <= TRAITS_MAX_LENGTH ? keyedHash("traits", traits) : null,
  }
}

/** Records (or refreshes) the device a user just signed in on. */
export async function recordDeviceSighting(input: {
  userId: string
  signals: DeviceSignals
  ipAddress: string | null | undefined
}) {
  const hashes = deviceHashes(input.signals)
  if (!hashes) return false
  const ip = input.ipAddress?.slice(0, 64) || null
  await db.$executeRaw`
    INSERT INTO device_sightings (id, user_id, device_hash, traits_hash, ip_address)
    VALUES (${uuidv7()}, ${input.userId}, ${hashes.deviceHash}, ${hashes.traitsHash}, ${ip})
    ON CONFLICT (user_id, device_hash) DO UPDATE SET
      traits_hash = coalesce(EXCLUDED.traits_hash, device_sightings.traits_hash),
      ip_address = coalesce(EXCLUDED.ip_address, device_sightings.ip_address),
      sign_ins = device_sightings.sign_ins + 1,
      last_seen_at = greatest(now(), device_sightings.first_seen_at)`
  return true
}

/** Referrals a student is in (as the friend, or as the referrer), newest first. */
export async function referralsOfStudent(userId: string, limit = 50) {
  const rows = await db.referral.findMany({
    where: {
      status: { not: "VOID" },
      OR: [{ referee: { userId } }, { referrer: { userId } }],
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true },
  })
  return rows.map((row) => row.id)
}
