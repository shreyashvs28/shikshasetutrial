/**
 * A short confetti burst on a full-screen canvas, built by hand (no library): about 140
 * paper pieces thrown up from a point, falling with gravity, air drag and a flutter. The
 * canvas ignores the pointer and removes itself when the pieces are gone (about 2.4s).
 * Callers check prefers-reduced-motion first.
 */

type Piece = {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  rotation: number
  spin: number
  flutter: number
  flutterSpeed: number
  color: string
  shape: "rect" | "circle" | "strip"
}

const DURATION_MS = 2400
const FADE_MS = 500
const GRAVITY = 0.32
const DRAG = 0.986

/** Theme colours for the pieces, read from the CSS tokens so they suit light and dark. */
function themeColors(): string[] {
  const style = getComputedStyle(document.documentElement)
  const colors = ["--brand", "--brand", "--success", "--info", "--progress", "--warning"]
    .map((name) => style.getPropertyValue(name).trim())
    .filter(Boolean)
  return colors.length > 0 ? colors : ["#f59e0b", "#10b981", "#3b82f6", "#8b5cf6"]
}

export function confettiBurst(origin: { x: number; y: number }, count = 140): Promise<void> {
  return new Promise((resolve) => {
    const canvas = document.createElement("canvas")
    canvas.setAttribute("aria-hidden", "true")
    canvas.dataset.confetti = ""
    Object.assign(canvas.style, {
      position: "fixed",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      zIndex: "60",
    })
    document.body.append(canvas)
    const context = canvas.getContext("2d")
    if (!context) {
      canvas.remove()
      resolve()
      return
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const resize = () => {
      canvas.width = Math.round(window.innerWidth * dpr)
      canvas.height = Math.round(window.innerHeight * dpr)
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener("resize", resize)

    const colors = themeColors()
    const shapes: Piece["shape"][] = ["rect", "rect", "strip", "circle"]
    // Stronger throw on bigger screens, so pieces reach the top on a desktop too.
    const power = Math.min(1.35, Math.max(0.85, window.innerHeight / 750))
    const pieces: Piece[] = Array.from({ length: count }, () => {
      // Mostly upward, fanned out to both sides.
      const angle = (-90 + (Math.random() - 0.5) * 110) * (Math.PI / 180)
      const speed = (7 + Math.random() * 9) * power
      return {
        x: origin.x + (Math.random() - 0.5) * 24,
        y: origin.y + (Math.random() - 0.5) * 12,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 5 + Math.random() * 6,
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.35,
        flutter: Math.random() * Math.PI * 2,
        flutterSpeed: 0.08 + Math.random() * 0.12,
        color: colors[Math.floor(Math.random() * colors.length)]!,
        shape: shapes[Math.floor(Math.random() * shapes.length)]!,
      }
    })

    const start = performance.now()
    let last = start
    let frame = 0
    const tick = (now: number) => {
      // Frame-rate independent: step in units of a 60fps frame.
      const step = Math.min(3, (now - last) / (1000 / 60))
      last = now
      const elapsed = now - start
      context.clearRect(0, 0, window.innerWidth, window.innerHeight)
      context.globalAlpha =
        elapsed > DURATION_MS - FADE_MS ? Math.max(0, (DURATION_MS - elapsed) / FADE_MS) : 1

      for (const piece of pieces) {
        piece.vx *= DRAG ** step
        piece.vy = piece.vy * DRAG ** step + GRAVITY * step
        piece.x += piece.vx * step + Math.sin(piece.flutter) * 0.6
        piece.y += piece.vy * step
        piece.rotation += piece.spin * step
        piece.flutter += piece.flutterSpeed * step

        context.save()
        context.translate(piece.x, piece.y)
        context.rotate(piece.rotation)
        // The flutter squashes the piece, as paper turning in the air.
        context.scale(1, Math.cos(piece.flutter))
        context.fillStyle = piece.color
        if (piece.shape === "circle") {
          context.beginPath()
          context.arc(0, 0, piece.size * 0.45, 0, Math.PI * 2)
          context.fill()
        } else if (piece.shape === "strip") {
          context.fillRect(-piece.size * 0.2, -piece.size, piece.size * 0.4, piece.size * 2)
        } else {
          context.fillRect(-piece.size / 2, -piece.size * 0.35, piece.size, piece.size * 0.7)
        }
        context.restore()
      }

      if (elapsed < DURATION_MS) frame = requestAnimationFrame(tick)
      else finish()
    }
    const finish = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", resize)
      canvas.remove()
      resolve()
    }
    frame = requestAnimationFrame(tick)
  })
}
