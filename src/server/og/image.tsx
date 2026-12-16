import "server-only"

import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { cacheLife } from "next/cache"
import { ImageResponse } from "next/og"
import type { ReactNode } from "react"

import { siteConfig } from "@/config/site"

export const OG_SIZE = { width: 1200, height: 630 }
export const OG_CONTENT_TYPE = "image/png"

// Brand colours from globals.css (light theme), as hex for Satori.
const COLORS = {
  paper: "#fbfaf7",
  ink: "#211c18",
  muted: "#6f665e",
  border: "#e7e2db",
  brand: "#f2a33a",
  brandInk: "#a8541c",
  brandTint: "#fdf0dc",
}

const fontsDir = join(process.cwd(), "src/server/og/fonts")

/**
 * Font bytes, cached. With Cache Components, an uncached file read would make the
 * image route dynamic and fail when it revalidates.
 */
async function readFont(file: string): Promise<Uint8Array> {
  "use cache"
  cacheLife("max")
  return new Uint8Array(await readFile(join(fontsDir, file)))
}

async function loadFonts() {
  const [fraunces, geistMedium, geistSemiBold] = await Promise.all([
    readFont("Fraunces-SemiBold.ttf"),
    readFont("Geist-Medium.ttf"),
    readFont("Geist-SemiBold.ttf"),
  ])
  // slice(): an exact-size copy, in case the cached view sits inside a larger buffer.
  const bytes = (view: Uint8Array) => view.slice().buffer
  return [
    { name: "Fraunces", data: bytes(fraunces), weight: 600 as const, style: "normal" as const },
    { name: "Geist", data: bytes(geistMedium), weight: 500 as const, style: "normal" as const },
    { name: "Geist", data: bytes(geistSemiBold), weight: 600 as const, style: "normal" as const },
  ]
}

/** The ticket-shaped logo mark, drawn for Satori. */
function LogoMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <path
        fill={COLORS.brand}
        d="M5 5h14a3 3 0 0 1 3 3v1.5a2.5 2.5 0 0 0 0 5V16a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-1.5a2.5 2.5 0 0 0 0-5V8a3 3 0 0 1 3-3Z"
      />
      <path
        d="m6.9 12.1 1.7 1.7 3.2-3.6"
        stroke="#3a2412"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}

/** Shared frame for every social image: logo row, content, and a footer line. */
export async function renderOgImage({
  eyebrow,
  title,
  body,
  aside,
  footer,
}: {
  eyebrow: string
  title: string
  body?: string
  aside?: ReactNode
  footer: string
}) {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "64px 72px",
        background: COLORS.paper,
        color: COLORS.ink,
        fontFamily: "Geist",
        position: "relative",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: -180,
          right: -160,
          width: 620,
          height: 620,
          borderRadius: 9999,
          background: "radial-gradient(circle, rgba(242,163,58,0.45), rgba(242,163,58,0) 70%)",
        }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <LogoMark size={44} />
        <span style={{ fontFamily: "Fraunces", fontSize: 34, fontWeight: 600 }}>
          {siteConfig.name}
        </span>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 48,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", maxWidth: aside ? 700 : 1000 }}>
          <span
            style={{
              fontSize: 22,
              fontWeight: 600,
              letterSpacing: 2.5,
              textTransform: "uppercase",
              color: COLORS.brandInk,
            }}
          >
            {eyebrow}
          </span>
          <span
            style={{
              marginTop: 18,
              fontFamily: "Fraunces",
              fontSize: title.length > 40 ? 60 : 72,
              fontWeight: 600,
              lineHeight: 1.05,
              letterSpacing: -1.5,
            }}
          >
            {title}
          </span>
          {body ? (
            <span style={{ marginTop: 22, fontSize: 28, lineHeight: 1.35, color: COLORS.muted }}>
              {body}
            </span>
          ) : null}
        </div>
        {aside}
      </div>

      <div
        style={{
          display: "flex",
          borderTop: `2px dashed ${COLORS.border}`,
          paddingTop: 24,
          fontSize: 22,
          color: COLORS.muted,
        }}
      >
        {footer}
      </div>
    </div>,
    { ...OG_SIZE, fonts: await loadFonts() },
  )
}

/** A discount "ticket" for the right side of an image. */
export function OgDiscountTicket({ percent, caption }: { percent: string; caption: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "28px 36px",
        borderRadius: 28,
        border: `2px solid ${COLORS.brand}`,
        background: COLORS.brandTint,
        transform: "rotate(-3deg)",
      }}
    >
      <span
        style={{
          fontFamily: "Fraunces",
          fontSize: 88,
          fontWeight: 600,
          color: COLORS.brandInk,
          lineHeight: 1,
        }}
      >
        {percent}
      </span>
      <span style={{ marginTop: 8, fontSize: 24, fontWeight: 600, color: COLORS.brandInk }}>
        {caption}
      </span>
    </div>
  )
}
