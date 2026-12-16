import { connection } from "next/server"

import { getSavingsStats } from "@/server/queries/catalog"

/** Live total for the landing page counter. The value itself is cached for a minute. */
export async function GET() {
  await connection()
  const stats = await getSavingsStats()
  return Response.json(stats, {
    headers: { "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300" },
  })
}
