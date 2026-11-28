// The NTTR drawn from the real airspace shapes, as SVG paths, for the app's artwork (icon.mjs, art.mjs).
// Open cells blue (ranges) and pink (MOAs), a few booked (amber) and in use (red), R-4808N hatched.
import { readFileSync } from "node:fs"

const data = JSON.parse(readFileSync("src/data/nttr-ranges.json", "utf8"))
const NTTR = data.features.filter((f) => {
  const [lng, lat] = f.geometry.coordinates[0][0]
  return !["AR", "ATCAA"].includes(f.properties.kind) && f.properties.use !== "ref" && lng > -117.2 && lat > 36.4
})
const BOOKED = new Set(["COYB", "75W"])
const HOT = new Set(["CALB"])
const kx = Math.cos((37.3 * Math.PI) / 180)

/** SVG defs the map needs (the hatch for R-4808N). */
export const DEFS = `<pattern id="hatch" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
  <rect width="16" height="16" fill="#d42a1f" fill-opacity="0.25"/><rect width="7" height="16" fill="#e5483c" fill-opacity="0.85"/>
</pattern>`

/** The map fitted to a box of the given size (the larger side), centred on (cx, cy). */
export function mapPaths(size, cx, cy, strokeScale = 1) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const f of NTTR)
    for (const [lng, lat] of f.geometry.coordinates[0]) {
      minX = Math.min(minX, lng * kx); maxX = Math.max(maxX, lng * kx); minY = Math.min(minY, -lat); maxY = Math.max(maxY, -lat)
    }
  const scale = size / Math.max(maxX - minX, maxY - minY)
  const ox = cx - ((minX + maxX) / 2) * scale
  const oy = cy - ((minY + maxY) / 2) * scale
  const path = (ring) => "M" + ring.map(([lng, lat]) => `${(lng * kx * scale + ox).toFixed(1)},${(-lat * scale + oy).toFixed(1)}`).join("L") + "Z"
  const w = (n) => (n * strokeScale).toFixed(1)
  return `<g stroke-linejoin="round">${NTTR.map((f) => {
    const { name, kind, use } = f.properties
    const d = path(f.geometry.coordinates[0])
    if (use === "avoid") return `<path d="${d}" fill="url(#hatch)" stroke="#e5483c" stroke-width="${w(3)}"/>`
    if (use === "transit") return ""
    if (HOT.has(name)) return `<path d="${d}" fill="#ff5a4f" stroke="#ffd0ca" stroke-width="${w(3)}"/>`
    if (BOOKED.has(name)) return `<path d="${d}" fill="#f0a13a" stroke="#ffe2b8" stroke-width="${w(3)}"/>`
    const c = kind === "MOA" ? "#e07ac4" : "#8fb4ff"
    return `<path d="${d}" fill="${c}" fill-opacity="0.12" stroke="${c}" stroke-width="${w(2.6)}"/>`
  }).join("")}</g>`
}

/** Screenshots an SVG string to a PNG of its size. */
export async function render(svg, width, height, out) {
  const { default: puppeteer } = await import("puppeteer")
  const browser = await puppeteer.launch({ headless: true })
  const page = await browser.newPage()
  await page.setViewport({ width, height })
  await page.setContent(`<html><body style="margin:0">${svg}</body></html>`, { waitUntil: "networkidle0" })
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width, height } })
  await browser.close()
}
