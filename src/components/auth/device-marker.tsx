"use client"

import { useEffect } from "react"

import { DEVICE_ID_COOKIE, DEVICE_TRAITS_COOKIE } from "@/lib/auth-routes"

const TWO_YEARS = 2 * 365 * 24 * 60 * 60
const DEVICE_ID_PATTERN = /^[0-9a-f]{32}$/

function readCookie(name: string): string | undefined {
  const prefix = `${name}=`
  return document.cookie
    .split("; ")
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length)
}

/** Screen, time zone, language and a few hardware hints. No canvas or audio tricks. */
function browserTraits(): string {
  const width = Math.min(screen.width, screen.height)
  const height = Math.max(screen.width, screen.height)
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  return [
    `${width}x${height}@${window.devicePixelRatio}`,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    (navigator.languages ?? [navigator.language]).join(","),
    navigator.hardwareConcurrency ?? "",
    navigator.maxTouchPoints ?? "",
    screen.colorDepth,
    nav.userAgentData?.platform ?? navigator.platform ?? "",
  ].join("|")
}

/**
 * Sets the two first-party cookies the referral fraud checks use (see
 * src/server/fraud/devices.ts): a random device ID, kept for two years and mirrored in
 * local storage, and the browser traits above. The server stores only keyed hashes of
 * them. Rendered on the sign-up and sign-in pages; it draws nothing.
 */
export function DeviceMarker() {
  useEffect(() => {
    let id = readCookie(DEVICE_ID_COOKIE)
    try {
      id ??= localStorage.getItem(DEVICE_ID_COOKIE) ?? undefined
    } catch {
      // Storage blocked: the cookie alone will do.
    }
    if (!id || !DEVICE_ID_PATTERN.test(id)) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("")
    }
    const secure = location.protocol === "https:" ? "; Secure" : ""
    document.cookie = `${DEVICE_ID_COOKIE}=${id}; Path=/; Max-Age=${TWO_YEARS}; SameSite=Lax${secure}`
    document.cookie = `${DEVICE_TRAITS_COOKIE}=${encodeURIComponent(browserTraits())}; Path=/; Max-Age=${TWO_YEARS}; SameSite=Lax${secure}`
    try {
      localStorage.setItem(DEVICE_ID_COOKIE, id)
    } catch {
      // Storage blocked.
    }
  }, [])
  return null
}
