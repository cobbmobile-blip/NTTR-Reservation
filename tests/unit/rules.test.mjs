// The booking rules, the airspace data and the sign-in token.
import assert from "node:assert/strict"
import { buildSync } from "esbuild"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { before, test } from "node:test"

let r, w
before(async () => {
  const dir = mkdtempSync(join(tmpdir(), "nttr-"))
  buildSync({ entryPoints: ["src/rules.ts"], bundle: true, format: "esm", platform: "neutral", outfile: join(dir, "r.mjs"), logLevel: "silent" })
  buildSync({ entryPoints: ["src/worker.ts"], bundle: true, format: "esm", platform: "neutral", outfile: join(dir, "w.mjs"), logLevel: "silent" })
  r = await import(pathToFileURL(join(dir, "r.mjs")).href)
  w = await import(pathToFileURL(join(dir, "w.mjs")).href)
})

const NOW = Date.UTC(2026, 10, 13, 20, 0)

test("the airspace data: every NTTR sub-range on the diagram, once, as a closed polygon", () => {
  const data = JSON.parse(readFileSync("src/data/nttr-ranges.json", "utf8"))
  const names = data.features.map((f) => f.properties.name)
  const by = Object.fromEntries(data.features.map((f) => [f.properties.name, f.properties]))
  assert.equal(new Set(names).size, names.length, "no duplicates")
  for (const n of ["61A", "61B", "62A", "62B", "63A", "63B", "63C", "63B HIGH", "64A", "64B", "64C", "64D", "64F", "65A", "65B", "65C", "65D",
    "71N", "71S", "74A", "74B", "74C", "75E", "75W", "76", "4808S", "4809A", "ECE", "ECW", "ECS",
    "FAC A", "FAC B", "TPECR", "PAHUTE A", "PAHUTE B", "ALAMO A", "ALAMO B", "ALAMO C", "COYA", "COYB", "COYC", "COYD", "CALA", "CALB", "CALC",
    "ELGIN", "REV NORTH", "REV SOUTH", "OWENS", "R-2505", "MONTEZUMA",
    "AR-624", "AR-625", "AR-635", "AR-641A", "AR-641B", "AR-230V", "AR-231V"]) assert.equal(by[n]?.use ?? "book", "book", `${n} is bookable`)
  assert.equal(by.SALLY.use, "transit", "Sally is a transit corridor")
  assert.equal(by["R-4808N"].use, "avoid", "R-4808N is restricted: avoid")
  for (const n of ["4808A", "4808B", "4808C", "4808D", "4808E"]) assert.ok(!names.includes(n), `${n} lies inside R-4808N`)
  for (const f of data.features) {
    const ring = f.geometry.coordinates[0]
    assert.ok(ring.length >= 4, `${f.properties.name} has a shape`)
    assert.deepEqual(ring[0], ring.at(-1), `${f.properties.name} is closed`)
    for (const [lng, lat] of ring) assert.ok(lng > -119.5 && lng < -111.5 && lat > 34.5 && lat < 39.2, `${f.properties.name} is in the area`)
    assert.ok(["Restricted", "MOA", "ATCAA", "AR"].includes(f.properties.kind), f.properties.name)
  }
})

test("Zulu times and booking windows: past midnight, too long, too far, already over", () => {
  assert.equal(r.zuluMinutes("23:00Z"), 1380)
  assert.equal(r.zuluMinutes("2400"), null)
  assert.deepEqual(r.bookingWindow({ date: "2026-11-13", start: "2300", end: "0000" }, NOW), { startsAt: "2026-11-13T23:00:00.000Z", endsAt: "2026-11-14T00:00:00.000Z" })
  assert.match(r.bookingWindow({ date: "2026-11-13", start: "1000", end: "1100" }, NOW).error, /passed/)
  assert.match(r.bookingWindow({ date: "2026-11-13", start: "2100", end: "1000" }, NOW).error, /12 hours/)
  assert.match(r.bookingWindow({ date: "2027-03-01", start: "2100", end: "2200" }, NOW).error, /days ahead/)
  assert.match(r.bookingWindow({ date: "x", start: "2100", end: "2200" }, NOW).error, /date/)
})

test("the map colour: in use now, booked within a day, else open", () => {
  const at = (h) => new Date(NOW + h * 3600_000).toISOString()
  assert.equal(r.airspaceStatus([], NOW), "open")
  assert.equal(r.airspaceStatus([{ startsAt: at(-1), endsAt: at(1) }], NOW), "hot")
  assert.equal(r.airspaceStatus([{ startsAt: at(3), endsAt: at(4) }], NOW), "booked")
  assert.equal(r.airspaceStatus([{ startsAt: at(30), endsAt: at(31) }], NOW), "open")
})

test("the bot's post and its cancelled form", () => {
  const b = { airspaces: ["63B", "64A"], startsAt: "2026-11-13T23:00:00.000Z", endsAt: "2026-11-14T00:00:00.000Z", callsign: "Viper 11", squadron: "Stingers", notes: "quals" }
  const [e] = r.bookingMessage(b).embeds
  assert.equal(e.title, "63B, 64A reserved")
  assert.match(e.description, /\*\*2300–0000Z\*\* Fri 13 Nov · <t:\d+:t>–<t:\d+:t> local · <t:\d+:R>/)
  assert.ok(e.description.endsWith(String.fromCharCode(10) + "quals"), "notes on the second line")
  assert.equal(e.footer.text, "Viper 11 · Stingers", "the callsign and squadron, not the Discord name")
  assert.equal(r.bookingMessage({ ...b, cancelled: true }).embeds[0].title, "~~63B, 64A~~ cancelled")
})

test("squadrons: the setting, and a member's role picks theirs", () => {
  const sq = r.parseSquadrons("Stingers, Panthers=494 FS ,Nighthawks,")
  assert.deepEqual(sq, [{ name: "Stingers", role: "Stingers" }, { name: "Panthers", role: "494 FS" }, { name: "Nighthawks", role: "Nighthawks" }])
  assert.equal(r.squadronOf(sq, ["Admin", "494 fs"]), "Panthers")
  assert.equal(r.squadronOf(sq, ["Admin"]), null)
  assert.equal(r.squadronOf(sq, ["Stingers", "Nighthawks"]), null, "two squadrons: let them pick")
  assert.deepEqual(r.parseSquadrons(undefined), [])
})

test("every base map has a Discord URL mapping; a Discord launch is recognised", () => {
  for (const m of r.BASE_MAPS) for (const l of m.layers) assert.ok(r.proxied(l.url, true).startsWith("/"), `${m.id}: ${l.url}`)
  assert.equal(r.proxied("https://tiles.arcgis.com/x", false), "https://tiles.arcgis.com/x")
  assert.equal(r.isDiscordLaunch("?instance_id=i&frame_id=f&platform=desktop"), true)
  assert.equal(r.isDiscordLaunch("?dev=1:x"), false)
})

test("a board token names its user, and nothing forged or expired passes", async () => {
  const t = await w.signToken({ id: "123", name: "Viper", squadron: "Stingers" }, "secret", NOW)
  assert.deepEqual(await w.readToken(t, "secret", NOW), { id: "123", name: "Viper", squadron: "Stingers" })
  assert.equal(await w.readToken(t, "other", NOW), null)
  assert.equal(await w.readToken(t + "x", "secret", NOW), null)
  assert.equal(await w.readToken(`${t}.x`, "secret", NOW), null)
  assert.equal(await w.readToken(t, "secret", NOW + 13 * 3600_000), null, "13 hours on")
})
