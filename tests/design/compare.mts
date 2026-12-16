/**
 * Side-by-side before/after images from two screenshot runs, into design-review/compare/.
 * Uses the preview images and keeps every composite within 4000px on its longest side.
 *
 *   npx tsx tests/design/compare.mts before after
 */
import { mkdirSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"

import puppeteer from "puppeteer-core"

import { EDGE } from "../support.mts"

const [beforeLabel = "before", afterLabel = "after"] = process.argv.slice(2)
const MAX_PX = 4000
const beforeDir = path.join("design-review", beforeLabel, "preview")
const afterDir = path.join("design-review", afterLabel, "preview")
const outDir = path.join("design-review", "compare")
mkdirSync(outDir, { recursive: true })

const names = readdirSync(afterDir).filter((name) => name.endsWith(".png"))
const browser = await puppeteer.launch({ executablePath: EDGE, headless: true })
const page = await browser.newPage()
let count = 0
for (const name of names) {
  let before: string
  try {
    before = readFileSync(path.join(beforeDir, name)).toString("base64")
  } catch {
    continue
  }
  const after = readFileSync(path.join(afterDir, name)).toString("base64")
  await page.setViewport({ width: 800, height: 600 })
  await page.setContent(
    `<!doctype html><html><body style="margin:0;background:#e9e6e1;font:600 28px system-ui,sans-serif;color:#2a2622">
      <div id="frame" style="display:inline-flex;gap:32px;padding:32px;align-items:flex-start">
        ${[
          ["Before", before],
          ["After", after],
        ]
          .map(
            ([label, data]) =>
              `<figure style="margin:0"><figcaption style="margin:0 0 16px">${label}</figcaption><img src="data:image/png;base64,${data}" style="display:block;box-shadow:0 2px 12px rgb(0 0 0 / .15)"></figure>`,
          )
          .join("")}
      </div></body></html>`,
    { waitUntil: "load" },
  )
  const box = await page.$eval("#frame", (element) => {
    const rect = element.getBoundingClientRect()
    return { width: Math.ceil(rect.width), height: Math.ceil(rect.height) }
  })
  const scale = Math.min(1, MAX_PX / box.width, MAX_PX / box.height)
  await page.screenshot({
    path: path.join(outDir, name) as `${string}.png`,
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: box.width, height: box.height, scale },
  })
  count++
}
await browser.close()
console.log(`${count} comparisons in ${outDir}`)
process.exit(0)
