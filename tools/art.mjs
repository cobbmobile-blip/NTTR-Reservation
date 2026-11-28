// The Activity artwork (Developer Portal → Activities → Art Assets), 1024x576:
//   art/cover.png       the Activity Shelf tile: the title and the map.
//   art/background.png  the grid view overlay: map art at the edges, the centre left clear for Discord's UI.
// usage (from the repo root): node tools/art.mjs
import { mkdirSync } from "node:fs"
import { DEFS, mapPaths, render } from "./mapsvg.mjs"

const W = 1024, H = 576
const BG = `<radialGradient id="bg" cx="65%" cy="45%" r="80%"><stop offset="0" stop-color="#1d3354"/><stop offset="1" stop-color="#0b1424"/></radialGradient>`
mkdirSync("art", { recursive: true })

const cover = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>${BG}${DEFS}</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
${mapPaths(470, 760, 290, 1.3)}
<g font-family="Segoe UI, system-ui, sans-serif" fill="#ffffff">
  <text x="64" y="232" font-size="88" font-weight="800" letter-spacing="2">NTTR</text>
  <text x="64" y="318" font-size="64" font-weight="700" letter-spacing="2">AIRSPACE</text>
  <text x="68" y="372" font-size="28" font-weight="600" fill="#9fb3d1" letter-spacing="1">v366th range scheduling</text>
</g>
<g font-family="Segoe UI, system-ui, sans-serif" font-size="22" font-weight="600" fill="#c9d6ea">
  <rect x="68" y="420" width="18" height="18" rx="3" fill="#8fb4ff" fill-opacity="0.25" stroke="#8fb4ff" stroke-width="2"/><text x="96" y="437">Open</text>
  <rect x="178" y="420" width="18" height="18" rx="3" fill="#f0a13a"/><text x="206" y="437">Booked</text>
  <rect x="312" y="420" width="18" height="18" rx="3" fill="#ff5a4f"/><text x="340" y="437">In use</text>
</g>
</svg>`

// Background: two large map crops at the left and right edges, faded towards the centre.
const background = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>${BG}${DEFS}
  <linearGradient id="fade" x1="0" x2="1"><stop offset="0" stop-color="#0b1424" stop-opacity="0"/><stop offset="0.28" stop-color="#0b1424" stop-opacity="1"/><stop offset="0.72" stop-color="#0b1424" stop-opacity="1"/><stop offset="1" stop-color="#0b1424" stop-opacity="0"/></linearGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
${mapPaths(900, 120, 300, 1.6)}
${mapPaths(900, 930, 280, 1.6)}
<rect width="${W}" height="${H}" fill="url(#fade)"/>
</svg>`

await render(cover, W, H, "art/cover.png")
await render(background, W, H, "art/background.png")
console.log("art/cover.png, art/background.png")
