// The board in the browser. Inside Discord it signs in with the Embedded App SDK and sends a bearer token. Outside
// Discord it only runs on a local dev server with DEV_LOGIN=1, as the test user named in ?dev=<id>:<name>.
//
// Click airspaces to select them (blue), fill in the Zulu window and callsign, Reserve. Each airspace shows open,
// booked (amber, starts within a day) or in use (red). The board polls, so everyone's map updates within seconds.
import L from "leaflet"
import { airspaceStatus, BASE_MAPS, isDiscordLaunch, proxied, zuluDay, zuluSpan, type AirspaceStatus, type Booking } from "../src/rules"

declare const DATA_VERSION: string
const POLL_MS = 20_000
const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
const OPEN: Record<string, L.PathOptions> = {
  Restricted: { color: "#8fb4ff", weight: 1.3, fillColor: "#8fb4ff", fillOpacity: 0.06 },
  MOA: { color: "#e07ac4", weight: 1.3, fillColor: "#e07ac4", fillOpacity: 0.05 },
  ATCAA: { color: "#6fe3c6", weight: 1.3, dashArray: "4 3", fillColor: "#6fe3c6", fillOpacity: 0.05 },
  // Tanker tracks overlie ranges: an outline only, so the ranges inside stay clickable. The label selects the track.
  AR: { color: "#ffd34d", weight: 3, fill: false },
}
/** Airspace that can't be reserved: a transit corridor, restricted airspace to stay out of, or a reference outline. */
const FIXED: Record<"transit" | "avoid" | "ref", L.PathOptions> = {
  ref: { color: "#c9d6ea", weight: 1.5, dashArray: "2 6", fill: false, interactive: false },
  transit: { color: "#eaf2ff", weight: 2, dashArray: "10 6", fillColor: "#eaf2ff", fillOpacity: 0.07, interactive: false },
  avoid: { color: "#d42a1f", weight: 2.5, fillColor: "#d42a1f", fillOpacity: 1, className: "avoid-zone", interactive: false },
}
const STATUS: Record<Exclude<AirspaceStatus, "open"> | "selected", L.PathOptions> = {
  booked: { color: "#f0a13a", weight: 2, fillColor: "#f0a13a", fillOpacity: 0.35 },
  hot: { color: "#ff5a4f", weight: 2.5, fillColor: "#ff5a4f", fillOpacity: 0.42 },
  selected: { color: "#7fd3ff", weight: 3, fillColor: "#7fd3ff", fillOpacity: 0.35 },
}

interface BoardData {
  me: { id: string; name: string; admin: boolean; squadron: string | null }
  squadrons: string[]
  bookings: Booking[]
  now: number
}

const $ = <T = HTMLElement>(id: string) => document.getElementById(id) as unknown as T
const pad = (n: number) => String(n).padStart(2, "0")
const hhmm = (d: Date) => `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`
const inDiscord = isDiscordLaunch(location.search)

const statusLine = $("status-line")
let statusTimer = 0
function say(text: string, sticky = false) {
  statusLine.textContent = text
  clearTimeout(statusTimer)
  if (!sticky && text) statusTimer = window.setTimeout(() => (statusLine.textContent = ""), 4000)
}

async function signIn(): Promise<Record<string, string>> {
  if (!inDiscord) {
    const dev = new URLSearchParams(location.search).get("dev")
    if (!dev) throw new Error("Open this from the v366th's Discord server.")
    return { "X-Dev-User": dev }
  }
  const config = (await fetch("/api/config").then((r) => r.json())) as { clientId: string }
  const { DiscordSDK } = await import("@discord/embedded-app-sdk")
  const sdk = new DiscordSDK(config.clientId)
  await sdk.ready()
  const { code } = await sdk.commands.authorize({ client_id: config.clientId, response_type: "code", state: "", prompt: "none", scope: ["identify"] })
  const response = await fetch("/api/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, guildId: sdk.guildId }) })
  const body = (await response.json().catch(() => ({}))) as { token?: string; accessToken?: string; error?: string }
  if (!response.ok || !body.token || !body.accessToken) throw new Error(body.error ?? "Discord sign-in failed.")
  await sdk.commands.authenticate({ access_token: body.accessToken })
  return { Authorization: `Bearer ${body.token}` }
}

async function start() {
  // ---- Map and base maps (choice kept per browser)
  const map = L.map($("map"), { zoomSnap: 0.25, zoomDelta: 0.5, minZoom: 6, maxZoom: 18, zoomControl: true })
  const AREAS: Record<string, L.LatLngBoundsExpression> = {
    nttr: [
      [36.42, -117.1],
      [38.24, -113.7],
    ],
    r2508: [
      [34.75, -118.65],
      [37.55, -116.25],
    ],
    tankers: [
      [35.6, -118.2],
      [38.95, -111.95],
    ],
  }
  const areaSelect = $<HTMLSelectElement>("area-select")
  const showArea = (id: string) => {
    const area = AREAS[id] ? id : "nttr"
    map.fitBounds(AREAS[area])
    areaSelect.value = area
    store("nttr-area", area)
  }
  showArea(load("nttr-area") ?? "nttr")
  areaSelect.addEventListener("change", () => showArea(areaSelect.value))
  const mapSelect = $<HTMLSelectElement>("map-select")
  for (const m of BASE_MAPS) mapSelect.add(new Option(m.label, m.id))
  let base: L.Layer | null = null
  const showBase = (id: string) => {
    const choice = BASE_MAPS.find((m) => m.id === id) ?? BASE_MAPS[0]
    base?.remove()
    base = L.layerGroup(
      choice.layers.map((l) =>
        L.tileLayer(proxied(l.url, inDiscord), {
          tileSize: l.tileSize ?? 256,
          zoomOffset: l.zoomOffset ?? 0,
          minNativeZoom: l.minNativeZoom,
          maxNativeZoom: l.maxNativeZoom,
          minZoom: l.minZoom ?? 0,
          maxZoom: 18,
          attribution: l.attribution,
          errorTileUrl: BLANK,
        }),
      ),
    ).addTo(map)
    mapSelect.value = choice.id
    store("nttr-map", choice.id)
  }
  showBase(load("nttr-map") ?? "")
  mapSelect.addEventListener("change", () => showBase(mapSelect.value))
  // A label shows only when its airspace is big enough on screen to hold it; otherwise small cells' names pile up.
  const labelled: L.Polygon[] = []
  const fitLabels = () => {
    for (const layer of labelled) {
      const b = layer.getBounds()
      const a = map.latLngToContainerPoint(b.getNorthWest())
      const z = map.latLngToContainerPoint(b.getSouthEast())
      const el = layer.getTooltip()?.getElement()
      if (el) el.classList.toggle("tiny", z.x - a.x < el.offsetWidth * (map.getZoom() < 8.5 ? 1.1 : 0.5) || z.y - a.y < 10)
    }
  }
  map.on("zoomend", fitLabels)

  // ---- FAA restricted areas and MOAs: dashed reference lines, not clickable
  map.createPane("faa").style.zIndex = "390"
  const faaToggle = $<HTMLInputElement>("faa-toggle")
  const faa = L.geoJSON(undefined, {
    pane: "faa",
    interactive: false,
    style: { color: "#111", weight: 2, dashArray: "6 5", fill: false, opacity: 0.85 },
  })
  fetch(`/data/faa-airspace.geojson?v=${DATA_VERSION}`)
    .then((r) => r.json())
    .then((data) => faa.addData(data))
    .catch(() => {})
  const showFaa = (on: boolean) => {
    faaToggle.checked = on
    store("nttr-faa", on ? "1" : "0")
    if (on) faa.addTo(map)
    else faa.remove()
  }
  showFaa(load("nttr-faa") !== "0")
  faaToggle.addEventListener("change", () => showFaa(faaToggle.checked))

  // ---- The airspaces
  const ranges = (await fetch(`/data/nttr-ranges.geojson?v=${DATA_VERSION}`).then((r) => r.json())) as GeoJSON.FeatureCollection<
    GeoJSON.Polygon,
    { name: string; kind: string; use?: "book" | "transit" | "avoid" | "ref"; alt?: string }
  >
  hatch()
  const layers = new Map<string, L.Polygon>()
  const kinds = new Map<string, string>()
  const alts = new Map<string, string>()
  const selected = new Set<string>()
  for (const f of ranges.features) {
    const { name, kind, use = "book", alt } = f.properties
    const latlngs = f.geometry.coordinates[0].map(([lng, lat]) => [lat, lng] as [number, number])
    if (use !== "book") {
      const fixed = L.polygon(latlngs, FIXED[use])
        .bindTooltip(use === "ref" ? name : `${name} · ${use === "avoid" ? "AVOID" : "TRANSIT"}`, { permanent: true, direction: "center", className: `ap-label ${use}-label` })
        .addTo(map)
        .bringToBack()
      if (use !== "ref") labelled.push(fixed)
      continue
    }
    kinds.set(name, kind)
    if (alt) alts.set(name, alt)
    const layer = L.polygon(latlngs, { ...OPEN[kind], bubblingMouseEvents: false })
      .bindTooltip(name, { permanent: true, direction: "center", className: "ap-label pickable", interactive: true })
      .addTo(map)
    const toggle = (e: L.LeafletMouseEvent | MouseEvent) => {
      if ("originalEvent" in e) L.DomEvent.stop(e.originalEvent)
      else L.DomEvent.stop(e)
      if (selected.has(name)) selected.delete(name)
      else selected.add(name)
      render()
    }
    layer.on("click", toggle)
    // The label picks its own airspace, even where another shape (a tanker track) lies on top.
    layer.getTooltip()?.getElement()?.addEventListener("click", toggle)
    layers.set(name, layer)
    labelled.push(layer)
  }
  fitLabels()

  // ---- Sign in, then the board
  say(inDiscord ? "Signing in…" : "Loading…", true)
  let auth: Record<string, string>
  try {
    auth = await signIn()
  } catch (error) {
    say((error as Error).message, true)
    return
  }
  const api = async (path: string, init: { method?: string; body?: unknown; query?: Record<string, string> } = {}) => {
    const url = new URL(`/api/${path}`, location.href)
    for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v)
    const response = await fetch(url, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: { ...auth, ...(init.body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
    if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : `Failed (${response.status}).`)
    return data
  }

  let board: BoardData | null = null
  let lit: string | null = null

  function restyle() {
    const at = new Date().toISOString()
    const litNames = new Set(board?.bookings.filter((b) => b.batch === lit).map((b) => b.airspace) ?? [])
    for (const [name, layer] of layers) {
      const mine = board?.bookings.filter((b) => b.airspace === name) ?? []
      const status = airspaceStatus(mine)
      const style = selected.has(name) ? STATUS.selected : status === "open" ? OPEN[kinds.get(name) ?? "Restricted"] : STATUS[status]
      layer.setStyle(litNames.has(name) ? { ...style, weight: 4, dashArray: "6 4" } : { ...style, dashArray: undefined })
      const hot = mine.find((b) => b.startsAt <= at && at < b.endsAt)
      layer.setTooltipContent(hot ? `${name} · ${hot.callsign}` : name)
      if (selected.has(name) || status !== "open") layer.bringToFront()
    }
    $("clock").textContent = `${hhmm(new Date())}Z`
  }

  // ---- Reserve
  const form = $<HTMLFormElement>("reserve-form")
  const field = (name: string) => form.elements.namedItem(name) as unknown as HTMLInputElement
  const startHour = new Date(Date.now() + 3600_000)
  startHour.setUTCMinutes(0, 0, 0)
  field("date").value = startHour.toISOString().slice(0, 10)
  field("start").value = hhmm(startHour)
  field("end").value = hhmm(new Date(startHour.getTime() + 3600_000))
  function renderReserve() {
    const names = [...selected].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    form.hidden = names.length === 0
    $("reserve-empty").hidden = names.length > 0
    $("picked").textContent = names.map((n) => (alts.has(n) ? `${n} (${alts.get(n)})` : n)).join(", ")
    if (names.length && !field("callsign").value) field("callsign").value = load("nttr-callsign") ?? ""
    const squad = form.elements.namedItem("squadron") as unknown as HTMLSelectElement
    if (board && squad.options.length === 0) {
      squad.add(new Option("", ""))
      for (const s of board.squadrons) squad.add(new Option(s, s))
      squad.value = board.me.squadron ?? load("nttr-squadron") ?? ""
      $("squadron-field").hidden = board.squadrons.length === 0
      squad.required = board.squadrons.length > 0
    }
  }
  form.addEventListener("submit", async (e) => {
    e.preventDefault()
    const submit = $<HTMLButtonElement>("reserve-submit")
    $("reserve-error").textContent = ""
    submit.disabled = true
    try {
      await api("bookings", {
        body: { airspaces: [...selected], date: field("date").value, start: field("start").value, end: field("end").value, callsign: field("callsign").value, squadron: (form.elements.namedItem("squadron") as unknown as HTMLSelectElement).value, notes: field("notes").value },
      })
      store("nttr-callsign", field("callsign").value.trim())
      store("nttr-squadron", (form.elements.namedItem("squadron") as unknown as HTMLSelectElement).value)
      selected.clear()
      field("notes").value = ""
      say("Reserved.")
      await refresh()
    } catch (error) {
      $("reserve-error").textContent = (error as Error).message
    } finally {
      submit.disabled = false
    }
  })
  $("reserve-clear").addEventListener("click", () => {
    selected.clear()
    $("reserve-error").textContent = ""
    render()
  })

  // ---- Bookings list, grouped by Zulu day; a row lights its airspaces
  function renderBookings() {
    if (!board) return
    const batches = new Map<string, Booking[]>()
    for (const b of board.bookings) batches.set(b.batch, [...(batches.get(b.batch) ?? []), b])
    const body = $("booking-rows")
    body.replaceChildren()
    let day = ""
    const at = new Date().toISOString()
    for (const [batch, rows] of batches) {
      const b = rows[0]
      if (zuluDay(b.startsAt) !== day) {
        day = zuluDay(b.startsAt)
        const head = document.createElement("tr")
        const th = document.createElement("th")
        th.scope = "rowgroup"
        th.colSpan = 3
        th.textContent = day
        head.append(th)
        body.append(head)
      }
      const tr = document.createElement("tr")
      tr.classList.toggle("is-hot", b.startsAt <= at && at < b.endsAt)
      tr.classList.toggle("is-lit", batch === lit)
      const when = document.createElement("td")
      when.className = "when"
      when.textContent = zuluSpan(b.startsAt, b.endsAt)
      const where = document.createElement("td")
      where.className = "where"
      where.textContent = rows.map((r) => r.airspace).join(", ")
      const who = document.createElement("span")
      who.className = "who"
      who.textContent = [b.callsign, b.squadron, b.notes].filter(Boolean).join(" · ")
      who.title = `Booked by ${b.userName}`
      where.append(who)
      const act = document.createElement("td")
      act.className = "act"
      if (b.userId === board.me.id || board.me.admin) {
        const cancel = document.createElement("button")
        cancel.type = "button"
        cancel.className = "link-cancel"
        cancel.textContent = "Cancel"
        cancel.addEventListener("click", async (e) => {
          e.stopPropagation()
          if (cancel.dataset.armed !== "1") {
            cancel.dataset.armed = "1"
            cancel.textContent = "Sure?"
            return
          }
          try {
            await api("bookings", { method: "DELETE", query: { batch } })
            say("Cancelled.")
            await refresh()
          } catch (error) {
            say((error as Error).message)
          }
        })
        act.append(cancel)
      }
      tr.append(when, where, act)
      tr.addEventListener("click", () => {
        lit = lit === batch ? null : batch
        render()
      })
      body.append(tr)
    }
    $("booking-table").hidden = batches.size === 0
    $("bookings-empty").hidden = batches.size > 0
  }

  function render() {
    restyle()
    renderReserve()
    renderBookings()
  }
  async function refresh() {
    try {
      board = (await api("board")) as unknown as BoardData
      if (statusLine.textContent?.endsWith("…")) say("")
      render()
    } catch (error) {
      say((error as Error).message, true)
    }
  }
  await refresh()
  window.setInterval(() => document.visibilityState === "visible" && void refresh(), POLL_MS)
  window.setInterval(restyle, 15_000)
}

/** The diagonal red stripes that mark restricted airspace to avoid (path.avoid-zone fills with it). */
function hatch() {
  const ns = "http://www.w3.org/2000/svg"
  const svg = document.createElementNS(ns, "svg")
  svg.setAttribute("width", "0")
  svg.setAttribute("height", "0")
  svg.setAttribute("aria-hidden", "true")
  svg.style.position = "absolute"
  const defs = document.createElementNS(ns, "defs")
  const pattern = document.createElementNS(ns, "pattern")
  pattern.setAttribute("id", "avoid-hatch")
  pattern.setAttribute("width", "10")
  pattern.setAttribute("height", "10")
  pattern.setAttribute("patternUnits", "userSpaceOnUse")
  pattern.setAttribute("patternTransform", "rotate(45)")
  const back = document.createElementNS(ns, "rect")
  back.setAttribute("width", "10")
  back.setAttribute("height", "10")
  back.setAttribute("fill", "rgb(212 42 31 / 0.18)")
  const stripe = document.createElementNS(ns, "rect")
  stripe.setAttribute("width", "4")
  stripe.setAttribute("height", "10")
  stripe.setAttribute("fill", "rgb(212 42 31 / 0.6)")
  pattern.append(back, stripe)
  defs.append(pattern)
  svg.append(defs)
  document.body.append(svg)
}

function load(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {}
}

void start()
