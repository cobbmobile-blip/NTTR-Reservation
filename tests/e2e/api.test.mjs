// The API against the local dev server (`npm run dev`, with .dev.vars from `npm run dev-vars`: DEV_LOGIN=1 and
// ADMIN_IDS=900000000000000009). Test users sign in with the X-Dev-User header.
import assert from "node:assert/strict"
import { before, test } from "node:test"
import { execFileSync } from "node:child_process"

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8787"
const ALPHA = "900000000000000001:Alpha"
const BRAVO = "900000000000000002:Bravo"
const ADMIN = "900000000000000009:Boss"
// Tomorrow (UTC), so every window is ahead of now.
const DATE = new Date(Date.now() + 86400_000).toISOString().slice(0, 10)
const NEXT = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10)

async function api(path, { as, method, body, headers = {} } = {}) {
  const h = { ...headers }
  if (as) h["X-Dev-User"] = as
  if (body !== undefined) h["Content-Type"] = "application/json"
  const res = await fetch(BASE + path, { method: method ?? (body === undefined ? "GET" : "POST"), headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers }
}

before(() => {
  execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "nttr-airspace", "--local", "--command", "DELETE FROM bookings"], { stdio: "ignore" })
})

test("the page, its data, and only Discord may frame it", async () => {
  const page = await fetch(BASE + "/")
  assert.equal(page.status, 200)
  assert.match(page.headers.get("content-security-policy") ?? "", /frame-ancestors https:\/\/discord\.com https:\/\/\*\.discord\.com https:\/\/\*\.discordsays\.com/)
  const ranges = await api("/data/nttr-ranges.geojson")
  assert.equal(ranges.status, 200)
  assert.ok(ranges.body.features.some((f) => f.properties.name === "63B"), "the airspaces are served")
  assert.equal((await api("/data/faa-airspace.geojson")).status, 200)
})

test("signed out: nothing; a forged token: nothing; sign-in outside the v366th's server: refused", async () => {
  assert.equal((await api("/api/board")).status, 401)
  assert.equal((await api("/api/board", { headers: { Authorization: "Bearer abc.def" } })).status, 401)
  assert.equal((await api("/api/token", { body: {} })).status, 400)
  assert.equal((await api("/api/token", { body: { code: "x", guildId: "1" } })).status, 403)
})

test("bookings: one window over several airspaces, overlaps refused with who holds it, all or none", async () => {
  const first = await api("/api/bookings", { as: ALPHA, body: { airspaces: ["63B", "64A"], date: DATE, start: "2300", end: "0000", callsign: "Viper 11", squadron: "Stingers", notes: "quals" } })
  assert.equal(first.status, 200, JSON.stringify(first.body))
  const clash = await api("/api/bookings", { as: BRAVO, body: { airspaces: ["64A"], date: DATE, start: "2330", end: "0030", callsign: "Hawg 21", squadron: "Panthers" } })
  assert.equal(clash.status, 409)
  assert.match(clash.body.error, /64A is held by Viper 11 2300–0000Z/)
  const partial = await api("/api/bookings", { as: BRAVO, body: { airspaces: ["61A", "63B"], date: DATE, start: "2345", end: "0100", callsign: "Hawg 21", squadron: "Panthers" } })
  assert.equal(partial.status, 409, "63B is taken, so 61A isn't booked either")
  const touching = await api("/api/bookings", { as: BRAVO, body: { airspaces: ["63B"], date: NEXT, start: "0000", end: "0100", callsign: "Hawg 21", squadron: "Panthers" } })
  assert.equal(touching.status, 200, "starting when the other ends is fine")
  const board = await api("/api/board", { as: BRAVO })
  assert.equal(board.body.bookings.length, 3)
  assert.deepEqual(board.body.me, { id: "900000000000000002", name: "Bravo", admin: false, squadron: null })
  assert.deepEqual(board.body.squadrons, ["Stingers", "Panthers", "Nighthawks"])
  assert.equal(board.body.bookings.find((b) => b.callsign === "Viper 11").squadron, "Stingers")
  assert.equal((await api("/api/bookings", { as: BRAVO, body: { airspaces: ["61A"], date: DATE, start: "1000", end: "1100", callsign: "X" } })).status, 400, "no squadron")
  assert.equal((await api("/api/bookings", { as: BRAVO, body: { airspaces: ["61A"], date: DATE, start: "1000", end: "1100", callsign: "X", squadron: "Bogus" } })).status, 400, "not a squadron")
  assert.equal((await api("/api/bookings", { as: BRAVO, body: { airspaces: ["R-99"], date: DATE, start: "1000", end: "1100", callsign: "X", squadron: "Panthers" } })).status, 400, "not an NTTR airspace")
  for (const fixed of ["SALLY", "R-4808N"]) assert.equal((await api("/api/bookings", { as: BRAVO, body: { airspaces: [fixed], date: DATE, start: "1000", end: "1100", callsign: "X", squadron: "Panthers" } })).status, 400, `${fixed} can't be reserved`)
  assert.equal((await api("/api/bookings", { as: BRAVO, body: { airspaces: ["61A"], date: DATE, start: "1000", end: "1100", squadron: "Panthers" } })).status, 400, "no callsign")
  assert.equal((await api("/api/bookings", { as: BRAVO, body: { airspaces: ["61A"], date: DATE, start: "1000", end: "2300", callsign: "X", squadron: "Panthers" } })).status, 400, "over 12 hours")
})

test("cancelling: the booker or an admin, never another member", async () => {
  const { bookings } = (await api("/api/board", { as: ALPHA })).body
  const viper = bookings.find((b) => b.callsign === "Viper 11").batch
  const hawg = bookings.find((b) => b.callsign === "Hawg 21").batch
  assert.equal((await api(`/api/bookings?batch=${viper}`, { as: BRAVO, method: "DELETE" })).status, 403)
  assert.equal((await api(`/api/bookings?batch=${viper}`, { as: ALPHA, method: "DELETE" })).status, 200)
  assert.equal((await api(`/api/bookings?batch=${hawg}`, { as: ADMIN, method: "DELETE" })).status, 200)
  assert.equal((await api(`/api/bookings?batch=${hawg}`, { as: ADMIN, method: "DELETE" })).status, 404)
  assert.equal((await api("/api/board", { as: ALPHA })).body.bookings.length, 0)
})

test("Blackjack's schedule: only with its key, bookings without member details", async () => {
  assert.equal((await api("/api/schedule")).status, 401)
  assert.equal((await api("/api/schedule", { headers: { Authorization: "Bearer wrong" } })).status, 401)
  assert.equal((await api("/api/schedule", { as: ALPHA })).status, 401, "a member sign-in isn't the key")
  const made = await api("/api/bookings", { as: ALPHA, body: { airspaces: ["76"], date: DATE, start: "0100", end: "0200", callsign: "Hawg 31", squadron: "Panthers" } })
  assert.equal(made.status, 200, JSON.stringify(made.body))
  const res = await api("/api/schedule", { headers: { Authorization: "Bearer " + (process.env.BLACKJACK_KEY ?? "local-blackjack-key") } })
  assert.equal(res.status, 200)
  const b = res.body.bookings.find((x) => x.airspace === "76" && x.callsign === "Hawg 31")
  assert.ok(b, "the booking is listed")
  assert.deepEqual(Object.keys(b).sort(), ["airspace", "callsign", "endsAt", "squadron", "startsAt"])
  assert.equal(b.squadron, "Panthers")
})
