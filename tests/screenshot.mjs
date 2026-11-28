// Screenshots the board on the local dev server as a test user, for design review.
// usage: node tests/screenshot.mjs <out.png> [width=1280] [map=sectional] [select=comma,names]
import puppeteer from "puppeteer"
const [, , out = "shot.png", width = "1280", map = "sectional", select = ""] = process.argv
const base = process.env.BASE_URL ?? "http://127.0.0.1:8787"
const browser = await puppeteer.launch({ headless: true })
const page = await browser.newPage()
page.on("pageerror", (e) => console.log("pageerror", e.message))
await page.setViewport({ width: Number(width), height: 900 })
await page.evaluateOnNewDocument((m, a) => { localStorage.setItem("nttr-map", m); localStorage.setItem("nttr-area", a) }, map, process.env.AREA ?? "nttr")
await page.goto(`${base}/?dev=900000000000000002:Goose`, { waitUntil: "networkidle0", timeout: 90000 })
await new Promise((r) => setTimeout(r, 1500))
for (const name of select.split(",").filter(Boolean)) {
  const at = await page.evaluate((n) => {
    const t = [...document.querySelectorAll(".ap-label")].find((x) => x.textContent === n)
    const r = t?.getBoundingClientRect()
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
  }, name)
  if (at) await page.mouse.click(at.x, at.y)
}
await new Promise((r) => setTimeout(r, 1200))
await page.screenshot({ path: out, fullPage: Number(width) < 700 })
console.log(out)
await browser.close()
