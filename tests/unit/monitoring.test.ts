import { describe, expect, test, vi } from "vitest"

import { createErrorReporter, describeError, safePath, scrub } from "@/server/monitoring"

function setup(webhookUrl?: string) {
  const lines: string[] = []
  const sent: { url: string; body: { text: string; content: string } }[] = []
  let clock = Date.parse("2026-11-24T10:00:00Z")
  const fetchStub = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), body: JSON.parse(String(init?.body)) })
    return new Response(null, { status: 200 })
  }) as unknown as typeof fetch
  const report = createErrorReporter({
    webhookUrl: () => webhookUrl,
    fetch: fetchStub,
    log: (line) => lines.push(line),
    now: () => clock,
    defer: () => {},
  })
  return {
    report,
    lines,
    sent,
    advance: (ms: number) => {
      clock += ms
    },
  }
}

describe("scrub", () => {
  test("removes email addresses and long tokens", () => {
    expect(scrub("no user aarav.k@example.com, token abcdefghijklmnopqrstuvwxyz0123456789")).toBe(
      "no user [email], token [redacted]",
    )
  })

  test("leaves ordinary text alone", () => {
    expect(scrub("Unique constraint failed on the fields: (`code`)")).toBe(
      "Unique constraint failed on the fields: (`code`)",
    )
  })
})

describe("describeError", () => {
  test("reads name, message, digest and a short stack", () => {
    const error = Object.assign(new TypeError("bad input"), { digest: "12345" })
    const described = describeError(error)
    expect(described).toMatchObject({ name: "TypeError", message: "bad input", digest: "12345" })
    expect(described.stack?.split("\n").length).toBeLessThanOrEqual(15)
  })

  test("scrubs the stack's message line but keeps long frame names readable", () => {
    const error = new Error("token abcdefghijklmnopqrstuvwxyz0123456789 for a@b.co")
    error.stack = [
      "Error: token abcdefghijklmnopqrstuvwxyz0123456789 for a@b.co",
      "    at NextNodeServer.renderToResponseWithComponentsImpl (base-server.js:1:1)",
      "    at handler (/app/users/a@b.co/route.js:2:2)",
    ].join("\n")
    expect(describeError(error).stack).toBe(
      [
        "Error: token [redacted] for [email]",
        "    at NextNodeServer.renderToResponseWithComponentsImpl (base-server.js:1:1)",
        "    at handler (/app/users/[email]/route.js:2:2)",
      ].join("\n"),
    )
  })

  test("handles thrown strings and other values", () => {
    expect(describeError("plain")).toEqual({ name: "Error", message: "plain" })
    expect(describeError(42)).toEqual({ name: "Error", message: "42" })
    expect(describeError(null)).toEqual({ name: "Error", message: "null" })
  })

  test("caps the message length", () => {
    expect(describeError(new Error("word ".repeat(400))).message).toHaveLength(500)
  })
})

describe("safePath", () => {
  test("drops the query string and fragment", () => {
    expect(safePath("/reset-password?token=secret#top")).toBe("/reset-password")
  })
})

describe("reportError", () => {
  test("logs one JSON line with the context, and no alert without a webhook", async () => {
    const { report, lines, sent } = setup()
    await report(new Error("boom"), { source: "payouts", studentId: "s1", skipped: undefined })
    expect(lines).toHaveLength(1)
    const event = JSON.parse(lines[0]!)
    expect(event).toMatchObject({
      level: "error",
      source: "payouts",
      context: { studentId: "s1" },
      error: { name: "Error", message: "boom" },
    })
    expect("skipped" in event.context).toBe(false)
    expect(sent).toHaveLength(0)
  })

  test("scrubs string context values", async () => {
    const { report, lines } = setup()
    await report(new Error("x"), { source: "admin", note: "for priya@example.com" })
    expect(JSON.parse(lines[0]!).context.note).toBe("for [email]")
  })

  test("alerts once per distinct error per 10 minutes", async () => {
    const { report, sent, advance } = setup("https://hooks.example.test/abc")
    await report(new Error("db down"), { source: "request", path: "/student" })
    await report(new Error("db down"), { source: "request", path: "/class" })
    await report(new Error("other"), { source: "request" })
    expect(sent).toHaveLength(2)
    expect(sent[0]!.url).toBe("https://hooks.example.test/abc")
    expect(sent[0]!.body.text).toContain("Error: db down")
    expect(sent[0]!.body.text).toContain("path: /student")
    expect(sent[0]!.body.content).toBe(sent[0]!.body.text)

    advance(10 * 60_000 + 1)
    await report(new Error("db down"), { source: "request" })
    expect(sent).toHaveLength(3)
  })

  test("keeps alerts under Discord's 2,000-character limit", async () => {
    const { report, sent } = setup("https://hooks.example.test/abc")
    await report(new Error("y ".repeat(250)), { source: "job", detail: "z ".repeat(1_500) })
    expect(sent[0]!.body.text.length).toBeLessThanOrEqual(1_900)
  })

  test("never throws, even when the webhook fails", async () => {
    const lines: string[] = []
    const report = createErrorReporter({
      webhookUrl: () => "https://hooks.example.test/abc",
      fetch: (async () => {
        throw new Error("network down")
      }) as unknown as typeof fetch,
      log: (line) => lines.push(line),
      defer: () => {},
    })
    await expect(report(new Error("boom"), { source: "job" })).resolves.toBeUndefined()
    expect(lines.at(-1)).toContain("error webhook failed: network down")
  })

  test("reports a failing webhook response", async () => {
    const lines: string[] = []
    const report = createErrorReporter({
      webhookUrl: () => "https://hooks.example.test/abc",
      fetch: (async () => new Response(null, { status: 404 })) as unknown as typeof fetch,
      log: (line) => lines.push(line),
      defer: () => {},
    })
    await report(new Error("boom"), { source: "job" })
    expect(lines.at(-1)).toBe("[monitoring] error webhook answered 404")
  })
})
