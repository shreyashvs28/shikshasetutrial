/**
 * Runs the test suites, each on freshly seeded data, and prints a summary.
 *
 *   npx tsx tests/run.mts            every suite (needs a server on TEST_BASE)
 *   npx tsx tests/run.mts db         only suites that need just the database (and unit)
 *   npx tsx tests/run.mts unit e2e security/http   named suites
 *
 * Seeding wipes the database: development databases only.
 */
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

type Kind = "tsx" | "vitest" | "playwright"
type Suite = {
  name: string
  needsServer: boolean
  kind: Kind
  /** Unit tests touch no database, so they skip the seed. */
  seed?: false
}

const SUITES: Suite[] = [
  { name: "unit", needsServer: false, kind: "vitest", seed: false },
  { name: "security/server", needsServer: false, kind: "tsx" },
  { name: "notifications/server", needsServer: false, kind: "tsx" },
  { name: "db/overlap", needsServer: false, kind: "tsx" },
  { name: "db/rewrite-behaviour", needsServer: false, kind: "tsx" },
  { name: "integration", needsServer: true, kind: "vitest" },
  { name: "security/http", needsServer: true, kind: "tsx" },
  { name: "auth/redirect-loops", needsServer: true, kind: "tsx" },
  { name: "notifications/http", needsServer: true, kind: "tsx" },
  { name: "security/browser", needsServer: true, kind: "tsx" },
  { name: "notifications/browser", needsServer: true, kind: "tsx" },
  { name: "auth/browser-loops", needsServer: true, kind: "tsx" },
  { name: "design/browser", needsServer: true, kind: "tsx" },
  { name: "design/a11y", needsServer: true, kind: "tsx" },
  { name: "e2e", needsServer: true, kind: "playwright" },
]

const args = process.argv.slice(2)
const selected =
  args.length === 0
    ? SUITES
    : args[0] === "db"
      ? SUITES.filter((suite) => !suite.needsServer)
      : SUITES.filter((suite) => args.includes(suite.name))

const logDir = path.join("tests", ".logs")
mkdirSync(logDir, { recursive: true })
const shell = process.platform === "win32"

/** A hosted database drops a connection now and then; the seed is one transaction, so retry. */
const SEED_ATTEMPTS = 3
const SEED_RETRY_WAIT_MS = 30_000

function seed() {
  let output = ""
  for (let attempt = 1; attempt <= SEED_ATTEMPTS; attempt++) {
    const result = spawnSync("npm", ["run", "db:seed"], {
      shell,
      encoding: "utf8",
      env: { ...process.env, SEED_DEMO_PASSWORD: "ClassRefer-demo-2026", SEED_ALLOW_WIPE: "1" },
    })
    if (/Done in/.test(result.stdout ?? "")) return
    output = (result.stdout ?? "") + (result.stderr ?? "")
    if (attempt < SEED_ATTEMPTS) {
      console.log(`     seed attempt ${attempt} failed (database unreachable?), retrying`)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, SEED_RETRY_WAIT_MS)
    }
  }
  throw new Error(`Seeding failed ${SEED_ATTEMPTS} times:\n${output}`.slice(0, 3000))
}

function command(suite: Suite): string[] {
  switch (suite.kind) {
    case "tsx":
      return ["tsx", "--conditions=react-server", `tests/${suite.name}.mts`]
    case "vitest":
      return ["vitest", "run", "--project", suite.name]
    case "playwright":
      return ["playwright", "test"]
  }
}

/** "N passed, M failed" from each tool's own summary line. */
function summarize(kind: Kind, output: string): { summary: string; failures: string[] } {
  if (kind === "tsx") {
    return {
      summary: output.match(/^\d+ passed, \d+ failed.*$/m)?.[0] ?? "did not finish (see the log)",
      failures: output.split("\n").filter((line) => line.startsWith("FAIL ")),
    }
  }
  const count = (pattern: RegExp) => Number(pattern.exec(output)?.[1] ?? 0)
  const testsLine = kind === "vitest" ? (/^\s*Tests\s+(.*)$/m.exec(output)?.[1] ?? "") : output
  // Vitest prints "Test Files  N passed" first: read the "Tests" line, not the files line.
  const passed =
    kind === "vitest"
      ? Number(/(\d+) passed/.exec(testsLine)?.[1] ?? 0)
      : count(/^\s*(\d+) passed/m)
  const failed =
    kind === "vitest"
      ? Number(/(\d+) failed/.exec(testsLine)?.[1] ?? 0)
      : count(/^\s*(\d+) failed/m)
  const finished = kind === "vitest" ? testsLine !== "" : /^\s*\d+ (passed|failed)/m.test(output)
  return {
    summary: finished ? `${passed} passed, ${failed} failed` : "did not finish (see the log)",
    failures: output
      .split("\n")
      .filter((line) => /^\s*(FAIL\s|✗|×|\d+\) )/.test(line))
      .map((line) => `FAIL ${line.trim()}`),
  }
}

const results: { name: string; summary: string; ok: boolean; failures: string[] }[] = []
for (const suite of selected) {
  if (suite.seed !== false) seed()
  const started = Date.now()
  const run = spawnSync("npx", command(suite), {
    shell,
    encoding: "utf8",
    env: process.env,
    maxBuffer: 64 * 1024 * 1024,
  })
  const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`
  writeFileSync(path.join(logDir, `${suite.name.replace("/", "-")}.log`), output)
  const { summary, failures } = summarize(suite.kind, output)
  const ok = run.status === 0 && /, 0 failed/.test(summary)
  results.push({
    name: suite.name,
    summary: `${summary} in ${Math.round((Date.now() - started) / 1000)}s`,
    ok,
    failures,
  })
  console.log(`${ok ? "ok  " : "FAIL"} ${suite.name.padEnd(24)} ${summary}`)
  for (const line of failures) console.log(`       ${line.slice(0, 220)}`)
}
seed()
const failedSuites = results.filter((result) => !result.ok)
console.log(
  `\n${results.length - failedSuites.length} of ${results.length} suites passed. Logs in ${logDir}.`,
)
process.exit(failedSuites.length > 0 ? 1 : 0)
