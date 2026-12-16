import { connection } from "next/server"
import { z } from "zod"

import { consumeClientLimit } from "@/server/client-limit"
import { reportError, safePath } from "@/server/monitoring"

const NO_STORE = { "Cache-Control": "no-store" }
const MAX_BODY_BYTES = 8_000

const reportSchema = z.object({
  kind: z.enum(["boundary", "global-boundary", "window", "unhandled-rejection"]),
  name: z.string().max(100),
  message: z.string().max(500),
  stack: z.string().max(4_000).optional(),
  path: z.string().max(200),
})

/**
 * Browser error reports from src/lib/client-errors.ts. Same-origin only, small bodies,
 * 10 a minute and 200 a day per client, so it can't be used to flood the logs or the
 * alert webhook.
 */
export async function POST(request: Request) {
  await connection()

  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return new Response(null, { status: 403, headers: NO_STORE })
  }
  const body = await request.text()
  if (body.length > MAX_BODY_BYTES) return new Response(null, { status: 413, headers: NO_STORE })

  let parsed: z.infer<typeof reportSchema>
  try {
    parsed = reportSchema.parse(JSON.parse(body))
  } catch {
    return new Response(null, { status: 400, headers: NO_STORE })
  }

  const limit = await consumeClientLimit("client-errors", [
    { windowSeconds: 60, max: 10 },
    { windowSeconds: 86_400, max: 200 },
  ])
  if (!limit.allowed) {
    return new Response(null, {
      status: 429,
      headers: { ...NO_STORE, "Retry-After": String(limit.retryAfterSeconds) },
    })
  }

  const error = Object.assign(new Error(parsed.message), { name: parsed.name })
  error.stack = parsed.stack
  void reportError(error, { source: "client", kind: parsed.kind, path: safePath(parsed.path) })
  return new Response(null, { status: 204, headers: NO_STORE })
}
