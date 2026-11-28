// The app icon (Developer Portal → General Information → App Icon, and the Bot avatar): the NTTR from the real
// airspace shapes inside a circle. Writes public/icon.svg (the page icon), public/icon-512.png and art/icon-1024.png.
// usage (from the repo root): node tools/icon.mjs
import { writeFileSync } from "node:fs"
import { DEFS, mapPaths, render } from "./mapsvg.mjs"

const S = 512
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}">
<defs>
  <radialGradient id="bg" cx="50%" cy="42%" r="70%"><stop offset="0" stop-color="#1d3354"/><stop offset="1" stop-color="#0b1424"/></radialGradient>
  ${DEFS}
</defs>
<rect width="${S}" height="${S}" fill="url(#bg)"/>
${mapPaths(S * 0.8, S / 2, S / 2)}
</svg>`
writeFileSync("public/icon.svg", svg)
await render(svg, S, S, "public/icon-512.png")
// The Bot icon (its avatar: the Apps menu and the booking posts) wants 1024x1024.
await render(svg.replace(`width="${S}" height="${S}"`, 'width="1024" height="1024"'), 1024, 1024, "art/icon-1024.png")
console.log("public/icon.svg, public/icon-512.png, art/icon-1024.png")
