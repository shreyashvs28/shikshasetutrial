import QRCode from "qrcode"

import { cn } from "@/lib/utils"

/** Blank modules around the code. Scanners need a light border to find it. */
const QUIET_ZONE = 3

/**
 * A QR code drawn as one SVG path, on the server: no image request, no client
 * JavaScript, sharp at any size. Always black on white, even in dark mode, because
 * phone scanners read that most reliably.
 */
export function QrCode({
  value,
  label,
  className,
}: {
  value: string
  /** Accessible name, e.g. what scanning it does. */
  label: string
  className?: string
}) {
  const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" })
  const { size } = modules
  let path = ""
  for (let row = 0; row < size; row++) {
    // One rectangle per run of dark modules keeps the path short.
    for (let col = 0; col < size; col++) {
      if (!modules.get(row, col)) continue
      let run = 1
      while (col + run < size && modules.get(row, col + run)) run++
      path += `M${col + QUIET_ZONE} ${row + QUIET_ZONE}h${run}v1h-${run}z`
      col += run - 1
    }
  }
  const total = size + QUIET_ZONE * 2

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      className={cn("rounded-lg", className)}
    >
      <rect width={total} height={total} rx={1} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}
