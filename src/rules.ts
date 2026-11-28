// The booking rules, shared by the Worker, the page and the unit tests. Pure: no Workers or DOM types.

/** Longest single booking. */
export const MAX_BOOKING_HOURS = 12
/** How far ahead a booking may start. */
export const MAX_DAYS_AHEAD = 60
/** A booking that starts within this window shows as booked (amber) on the map. */
export const SOON_MS = 24 * 3600_000

export interface Booking {
  id: string
  batch: string
  airspace: string
  startsAt: string
  endsAt: string
  userId: string
  userName: string
  callsign: string
  squadron: string | null
  notes: string | null
}

export type AirspaceStatus = "open" | "booked" | "hot"

export const clean = (v: unknown, max: number) =>
  String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max)

/** "2300", "23:00", "2300Z", "0930" → minutes after midnight, or null. */
export function zuluMinutes(v: unknown): number | null {
  const m = /^(\d{1,2}):?(\d{2})\s*z?$/i.exec(String(v ?? "").trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h <= 23 && min <= 59 ? h * 60 + min : null
}

/**
 * A booking's window from the form: a UTC date, a Zulu start and a Zulu end. An end at or before the start is the next
 * day (2300–0100Z). Not over, not too long, not too far ahead.
 */
export function bookingWindow(
  input: { date?: unknown; start?: unknown; end?: unknown },
  now = Date.now(),
): { startsAt: string; endsAt: string } | { error: string } {
  const date = String(input.date ?? "").trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { error: "Pick a date." }
  const start = zuluMinutes(input.start)
  const end = zuluMinutes(input.end)
  if (start === null) return { error: "Start as HHMM Zulu." }
  if (end === null) return { error: "End as HHMM Zulu." }
  const day = Date.parse(`${date}T00:00:00Z`)
  const s = day + start * 60_000
  const e = day + (end > start ? end : end + 1440) * 60_000
  if (e - s > MAX_BOOKING_HOURS * 3600_000) return { error: `${MAX_BOOKING_HOURS} hours at most.` }
  if (e <= now) return { error: "That time has passed." }
  if (s > now + MAX_DAYS_AHEAD * 86400_000) return { error: `Up to ${MAX_DAYS_AHEAD} days ahead.` }
  return { startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString() }
}

export const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart < bEnd && bStart < aEnd

/** Hot while a booking is on, booked when one starts within a day, else open. */
export function airspaceStatus(bookings: Pick<Booking, "startsAt" | "endsAt">[], now = Date.now()): AirspaceStatus {
  const at = new Date(now).toISOString()
  const soon = new Date(now + SOON_MS).toISOString()
  if (bookings.some((b) => b.startsAt <= at && at < b.endsAt)) return "hot"
  if (bookings.some((b) => b.startsAt > at && b.startsAt < soon)) return "booked"
  return "open"
}

/** "2300–0100Z" */
export function zuluSpan(startsAt: string, endsAt: string): string {
  const hhmm = (iso: string) => iso.slice(11, 13) + iso.slice(14, 16)
  return `${hhmm(startsAt)}–${hhmm(endsAt)}Z`
}

/** "Fri 13 Nov" in UTC. */
export function zuluDay(iso: string): string {
  const d = new Date(iso)
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]
  const mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]
  return `${wd} ${d.getUTCDate()} ${mo}`
}

/** The bot's post for a booking: the airspaces, the Zulu window (and each reader's local time), callsign and notes. */
/**
 * The squadrons, from the SQUADRONS setting: comma-separated, each "Name" or "Name=Discord role" when the role is named
 * differently ("Stingers, Panthers=494 FS, Nighthawks").
 */
export function parseSquadrons(setting: string | undefined): { name: string; role: string }[] {
  return (setting ?? "")
    .split(",")
    .map((s) => s.split("=").map((p) => p.trim()))
    .filter(([name]) => name)
    .map(([name, role]) => ({ name, role: role || name }))
}

/** The booker's squadron: the one whose role they hold, when exactly one matches. */
export function squadronOf(squadrons: { name: string; role: string }[], roleNames: string[]): string | null {
  const held = new Set(roleNames.map((r) => r.toLowerCase()))
  const hits = squadrons.filter((s) => held.has(s.role.toLowerCase()))
  return hits.length === 1 ? hits[0].name : null
}

export function bookingMessage(b: {
  airspaces: string[]
  startsAt: string
  endsAt: string
  callsign: string
  squadron: string | null
  notes: string | null
  cancelled?: boolean
}) {
  const s = Math.floor(Date.parse(b.startsAt) / 1000)
  const e = Math.floor(Date.parse(b.endsAt) / 1000)
  const names = b.airspaces.join(", ")
  const lines = [
    `**${zuluSpan(b.startsAt, b.endsAt)}** ${zuluDay(b.startsAt)} · <t:${s}:t>–<t:${e}:t> local${b.cancelled ? "" : ` · <t:${s}:R>`}`,
    b.notes ?? "",
  ].filter(Boolean)
  return {
    embeds: [
      {
        title: b.cancelled ? `~~${names}~~ cancelled` : `${names} reserved`,
        description: lines.join("\n"),
        color: b.cancelled ? 0x6b7a90 : 0xf0a13a,
        footer: { text: [b.callsign, b.squadron].filter(Boolean).join(" · ") },
      },
    ],
  }
}

/**
 * The hosts the maps load from, and the Discord URL mapping prefix for each (Developer Portal → Activities → URL
 * Mappings). Inside Discord every request goes through Discord's proxy, so each host needs its prefix.
 */
export const PROXY_MAPPINGS = [
  { prefix: "/tiles", host: "maps.bigbeautifulboards.com" },
  { prefix: "/faa", host: "tiles.arcgis.com" },
  { prefix: "/esri", host: "server.arcgisonline.com" },
  { prefix: "/otm", host: "a.tile.opentopomap.org" },
  { prefix: "/usgs", host: "basemap.nationalmap.gov" },
] as const

/** A map URL as the page must ask for it: unchanged outside Discord, through its proxy prefix inside. */
export function proxied(url: string, inDiscord: boolean): string {
  if (!inDiscord) return url
  for (const m of PROXY_MAPPINGS) if (url.startsWith(`https://${m.host}/`)) return m.prefix + url.slice(`https://${m.host}`.length)
  return url
}

export interface BaseMapLayer {
  url: string
  tileSize?: number
  zoomOffset?: number
  minNativeZoom?: number
  maxNativeZoom: number
  minZoom?: number
  attribution?: string
}

const FAA = "https://tiles.arcgis.com/tiles/ssFJjBXIUyZDrSYZ/arcgis/rest/services"
const SATELLITE: BaseMapLayer = { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", maxNativeZoom: 18, attribution: "Imagery © Esri" }
// The DCS F10 map of Nevada (DKS's "DCS Accurate v2" tiles, public on its CDN): 512px WebP, full cover to 15, airfields to 17.
const DCS = "https://maps.bigbeautifulboards.com/v2/nevada-v3/{z}/{x}/{y}.webp"

/** The base maps, first is the default. */
export const BASE_MAPS: { id: string; label: string; layers: BaseMapLayer[] }[] = [
  { id: "sectional", label: "VFR sectional", layers: [{ url: `${FAA}/VFR_Sectional/MapServer/tile/{z}/{y}/{x}`, minNativeZoom: 8, maxNativeZoom: 12, attribution: "FAA VFR sectional" }] },
  { id: "opentopo", label: "OpenTopoMap", layers: [{ url: "https://a.tile.opentopomap.org/{z}/{x}/{y}.png", maxNativeZoom: 17, attribution: "© OpenTopoMap (CC-BY-SA), © OpenStreetMap contributors" }] },
  { id: "usgs", label: "USGS Topo", layers: [{ url: "https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}", maxNativeZoom: 16, attribution: "USGS The National Map" }] },
  { id: "esri-topo", label: "Esri Topo", layers: [{ url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", maxNativeZoom: 18, attribution: "Esri World Topo" }] },
  { id: "ifr-high", label: "IFR high", layers: [{ url: `${FAA}/IFR_High/MapServer/tile/{z}/{y}/{x}`, minNativeZoom: 5, maxNativeZoom: 9, attribution: "FAA IFR enroute high" }] },
  {
    id: "dcs",
    label: "DCS map",
    layers: [
      SATELLITE,
      { url: DCS, tileSize: 512, zoomOffset: -1, minNativeZoom: 8, maxNativeZoom: 15, attribution: "DCS World map via DKS" },
      { url: DCS, tileSize: 512, zoomOffset: -1, minZoom: 16, minNativeZoom: 16, maxNativeZoom: 17 },
    ],
  },
  { id: "satellite", label: "Satellite", layers: [SATELLITE] },
]

/** Discord launches an Activity at "/" with frame_id and instance_id. */
export const isDiscordLaunch = (search: string) => {
  const q = new URLSearchParams(search)
  return q.has("frame_id") && q.has("instance_id")
}
