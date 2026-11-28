// Draws the app icon from the real airspace shapes: the NTTR cells on a dark field, one booked (amber), one in use
// (red), R-4808N hatched. Writes public/icon.svg and public/icon-512.png (Discord App Icon, also the page icon).
// usage (from the repo root): node tools/icon.mjs
import puppeteer from "puppeteer"
import { readFileSync, writeFileSync } from "node:fs"

const data = JSON.parse(readFileSync("src/data/nttr-ranges.json", "utf8"))
const SIZE = 512
// The NTTR only (not R-2508 or the tanker tracks), framed to fill a circle.
const nttr = data.features.filter((f) => {
  const [lng, lat] = f.geometry.coordinates[0][0]
  return f.properties.kind !== "AR" && f.properties.kind !== "ATCAA" && lng > -117.2 && lat > 36.4 && f.properties.use !== "ref"
})
const lat0 = 37.3
const kx = Math.cos((lat0 * Math.PI) / 180)
let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
for (const f of nttr)
  for (const [lng, lat] of f.geometry.coordinates[0]) {
    const x = lng * kx, y = -lat
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  }
const box = SIZE * 0.8 // the map fits inside the circle with a margin
const scale = box / Math.max(maxX - minX, maxY - minY)
const ox = (SIZE - (maxX - minX) * scale) / 2 - minX * scale
const oy = (SIZE - (maxY - minY) * scale) / 2 - minY * scale + SIZE * 0.02
const path = (ring) => "M" + ring.map(([lng, lat]) => `${(lng * kx * scale + ox).toFixed(1)},${(-lat * scale + oy).toFixed(1)}`).join("L") + "Z"

const BOOKED = new Set(["COYB", "75W"])
const HOT = new Set(["CALB"])
const shapes = nttr
  .map((f) => {
    const { name, kind, use } = f.properties
    const d = path(f.geometry.coordinates[0])
    if (use === "avoid") return `<path d="${d}" fill="url(#hatch)" stroke="#e5483c" stroke-width="3"/>`
    if (use === "transit") return ""
    if (HOT.has(name)) return `<path d="${d}" fill="#ff5a4f" stroke="#ffd0ca" stroke-width="3"/>`
    if (BOOKED.has(name)) return `<path d="${d}" fill="#f0a13a" stroke="#ffe2b8" stroke-width="3"/>`
    const c = kind === "MOA" ? "#e07ac4" : "#8fb4ff"
    return `<path d="${d}" fill="${c}" fill-opacity="0.12" stroke="${c}" stroke-width="2.6"/>`
  })
  .join("")

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">
<defs>
  <radialGradient id="bg" cx="50%" cy="42%" r="70%"><stop offset="0" stop-color="#1d3354"/><stop offset="1" stop-color="#0b1424"/></radialGradient>
  <pattern id="hatch" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <rect width="16" height="16" fill="#d42a1f" fill-opacity="0.25"/><rect width="7" height="16" fill="#e5483c" fill-opacity="0.85"/>
  </pattern>
</defs>
<rect width="${SIZE}" height="${SIZE}" fill="url(#bg)"/>
<g stroke-linejoin="round">${shapes}</g>
</svg>`

writeFileSync("public/icon.svg", svg)
const browser = await puppeteer.launch({ headless: true })
const page = await browser.newPage()
await page.setViewport({ width: SIZE, height: SIZE })
await page.setContent(`<html><body style="margin:0">${svg}</body></html>`)
await page.screenshot({ path: "public/icon-512.png", clip: { x: 0, y: 0, width: SIZE, height: SIZE } })
await browser.close()
console.log("public/icon.svg, public/icon-512.png")
