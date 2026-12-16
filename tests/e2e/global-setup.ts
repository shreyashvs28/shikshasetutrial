import { openDb } from "./db"

/**
 * Sign-up and sign-in are rate limited per IP (5 sign-ups an hour), and every browser
 * here comes from the same address. Start each run with clean counters.
 */
export default async function globalSetup() {
  const db = openDb()
  try {
    await db.query("DELETE FROM rate_limits")
  } finally {
    await db.end()
  }
}
