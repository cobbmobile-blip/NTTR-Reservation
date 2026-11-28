// Bundles client/main.ts (with Leaflet and the Discord SDK) into public/app.js, and copies Leaflet's stylesheet.
import { build } from "esbuild"
import { createHash } from "node:crypto"
import { copyFileSync, mkdirSync, readFileSync } from "node:fs"

mkdirSync("public/vendor", { recursive: true })
copyFileSync("node_modules/leaflet/dist/leaflet.css", "public/vendor/leaflet.css")
await build({
  entryPoints: ["client/main.ts"],
  bundle: true,
  format: "iife",
  target: "es2022",
  minify: true,
  sourcemap: true,
  outfile: "public/app.js",
  logLevel: "warning",
  // The airspace data is cached for an hour; its URL carries a hash of the data so a new release fetches it fresh.
  define: { DATA_VERSION: JSON.stringify(createHash("sha256").update(readFileSync("src/data/nttr-ranges.json")).update(readFileSync("src/data/faa-airspace.json")).digest("hex").slice(0, 10)) },
})
