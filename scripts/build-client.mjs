// Bundles client/main.ts (with Leaflet and the Discord SDK) into public/app.js, and copies Leaflet's stylesheet.
import { build } from "esbuild"
import { copyFileSync, mkdirSync } from "node:fs"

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
})
