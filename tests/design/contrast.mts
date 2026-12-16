/**
 * OKLCH → sRGB → WCAG contrast helpers, shared by the design checks. Colours may carry
 * alpha; translucent colours are composited over the backdrop before the ratio is taken.
 */

export type Oklch = { l: number; c: number; h: number; alpha: number }
export type Rgb = [number, number, number]

export function parseOklch(value: string): Oklch {
  const match = value
    .trim()
    .match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/)
  if (!match) throw new Error(`Not an oklch() colour: ${value}`)
  const l = Number(match[1]) / (match[2] ? 100 : 1)
  const alpha = match[5] === undefined ? 1 : Number(match[5]) / (match[6] ? 100 : 1)
  return { l, c: Number(match[3]), h: Number(match[4]), alpha }
}

function toLinearSrgb({ l, c, h }: Oklch): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  return [
    clamp(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    clamp(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    clamp(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  ]
}

const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

/** Gamma-encoded sRGB of an opaque colour. */
export function srgb(value: string | Oklch): Rgb {
  const color = typeof value === "string" ? parseOklch(value) : value
  const [r, g, b] = toLinearSrgb(color).map(encode) as Rgb
  return [r, g, b]
}

/** `top` at `alpha` (times its own alpha) painted over the opaque `bottom`. */
export function over(top: string, bottom: Rgb, alpha = 1): Rgb {
  const color = parseOklch(top)
  const a = color.alpha * alpha
  const [r1, g1, b1] = srgb(color)
  const mix = (t: number, u: number) => t * a + u * (1 - a)
  return [mix(r1, bottom[0]), mix(g1, bottom[1]), mix(b1, bottom[2])]
}

function luminance([r, g, b]: Rgb) {
  return 0.2126 * decode(r) + 0.7152 * decode(g) + 0.0722 * decode(b)
}

export function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** Contrast of `fg` (may be translucent) over the opaque `bg`. */
export function contrast(fgValue: string, bgValue: string): number {
  const bg = srgb(bgValue)
  return ratio(over(fgValue, bg), bg)
}
