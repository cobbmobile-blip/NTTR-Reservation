// The NTTR airspace board's server: sign-in for the Discord Activity, the board, bookings and the bot's posts.
//
//   GET    /api/config         the Discord application ID the page signs in with
//   POST   /api/token          Discord code → board token (members of GUILD_ID only)
//   GET    /api/board          airspace bookings from now on, and who you are
//   GET    /api/schedule       bookings for Blackjack (AI range control): BLACKJACK_KEY only, no member details
//   POST   /api/bookings       book airspaces for a Zulu window (all or none; overlaps refused)
//   DELETE /api/bookings?batch=  cancel (the booker or an admin)
//   GET    /data/nttr-ranges.geojson, /data/faa-airspace.geojson
//
// Everything else is a file in public/ (the page). Every rule is checked here, not in the page.
import faaAirspace from "./data/faa-airspace.json"
import nttrRanges from "./data/nttr-ranges.json"
import { bookingMessage, bookingWindow, clean, MAX_DAYS_AHEAD, parseSquadrons, squadronOf, zuluDay, zuluSpan, type Booking } from "./rules"

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  DISCORD_CLIENT_ID: string
  DISCORD_CLIENT_SECRET?: string
  DISCORD_BOT_TOKEN?: string
  TOKEN_SECRET?: string
  GUILD_ID: string
  POST_CHANNEL_ID: string
  ADMIN_IDS: string
  SQUADRONS?: string
  DEV_LOGIN?: string
  /** Blackjack's key for GET /api/schedule. Unset: the endpoint is off. */
  BLACKJACK_KEY?: string
}

const DISCORD_API = "https://discord.com/api/v10"
const TOKEN_TTL_SECONDS = 12 * 3600
/** The airspaces that can be reserved (not transit corridors or restricted airspace to avoid). */
const AIRSPACES = new Set(
  (nttrRanges as { features: { properties: { name: string; use?: string } }[] }).features
    .filter((f) => (f.properties.use ?? "book") === "book")
    .map((f) => f.properties.name),
)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } })
const fail = (status: number, error: string) => json({ error }, status)

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    try {
      if (url.pathname === "/data/nttr-ranges.geojson") return geojson(nttrRanges)
      if (url.pathname === "/data/faa-airspace.geojson") return geojson(faaAirspace)
      if (url.pathname === "/api/config") return json({ clientId: env.DISCORD_CLIENT_ID })
      if (url.pathname === "/api/token" && request.method === "POST") return await token(request, env)
      if (url.pathname === "/api/board" && request.method === "GET") return await board(request, env)
      if (url.pathname === "/api/schedule" && request.method === "GET") return await schedule(request, env)
      if (url.pathname === "/api/bookings" && request.method === "POST") return await book(request, env, ctx)
      if (url.pathname === "/api/bookings" && request.method === "DELETE") return await cancel(request, env, ctx, url)
      if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/data/")) return fail(404, "Not found.")
      return env.ASSETS.fetch(request)
    } catch (error) {
      console.error(error)
      return fail(500, "Something went wrong.")
    }
  },
} satisfies ExportedHandler<Env>

const geojson = (data: unknown) =>
  new Response(JSON.stringify(data), { headers: { "Content-Type": "application/geo+json", "Cache-Control": "public, max-age=3600" } })

// ---- Tokens: the user's Discord ID and name, signed with TOKEN_SECRET (HMAC-SHA256), 12 hours.

interface Viewer {
  id: string
  name: string
  /** From their Discord roles at sign-in; null when none (or several) match. */
  squadron?: string | null
}

const enc = new TextEncoder()
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0))
const hmacKey = (secret: string) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])

export async function signToken(viewer: Viewer, secret: string, now = Date.now()): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify({ ...viewer, exp: Math.floor(now / 1000) + TOKEN_TTL_SECONDS })))
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(body)))
  return `${body}.${b64url(sig)}`
}

export async function readToken(token: string, secret: string, now = Date.now()): Promise<Viewer | null> {
  const [body, sig, extra] = token.split(".")
  if (!body || !sig || extra !== undefined) return null
  try {
    if (!(await crypto.subtle.verify("HMAC", await hmacKey(secret), unb64url(sig), enc.encode(body)))) return null
    const p = JSON.parse(new TextDecoder().decode(unb64url(body))) as Viewer & { exp: number }
    if (typeof p.id !== "string" || typeof p.name !== "string" || !(p.exp >= Math.floor(now / 1000))) return null
    return { id: p.id, name: p.name, squadron: typeof p.squadron === "string" ? p.squadron : null }
  } catch {
    return null
  }
}

/** Who is asking: the bearer token, or (DEV_LOGIN=1, local only) an X-Dev-User "id:name" header. */
async function viewer(request: Request, env: Env): Promise<Viewer | Response> {
  if (env.DEV_LOGIN === "1") {
    const dev = /^(\d{1,25}):(.{1,40})$/.exec(request.headers.get("x-dev-user") ?? "")
    if (dev) return { id: dev[1], name: dev[2] }
  }
  const bearer = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1]
  const v = bearer && env.TOKEN_SECRET ? await readToken(bearer, env.TOKEN_SECRET) : null
  return v ?? fail(401, "Signed out. Reopen the Activity.")
}

const isAdmin = (env: Env, id: string) => env.ADMIN_IDS.split(",").map((s) => s.trim()).includes(id)

// ---- Routes

async function token(request: Request, env: Env): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { code?: unknown; guildId?: unknown } | null
  const code = typeof body?.code === "string" ? body.code : ""
  if (!code) return fail(400, "Discord sign-in failed.")
  if (!env.GUILD_ID || body?.guildId !== env.GUILD_ID) return fail(403, "Open this in the v366th's Discord server.")
  if (!env.DISCORD_CLIENT_SECRET || !env.TOKEN_SECRET || !env.DISCORD_BOT_TOKEN) return fail(500, "Not set up.")
  const tokenResponse = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code }),
  })
  if (!tokenResponse.ok) return fail(401, "Discord sign-in failed.")
  const { access_token } = (await tokenResponse.json()) as { access_token: string }
  const me = await fetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${access_token}` } })
  if (!me.ok) return fail(401, "Discord sign-in failed.")
  const user = (await me.json()) as { id: string; username: string; global_name: string | null }
  // Membership, asked as the bot (it must be in the server). The server nickname wins as the display name.
  const member = await fetch(`${DISCORD_API}/guilds/${env.GUILD_ID}/members/${user.id}`, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } })
  if (!member.ok) return fail(403, "Only members of the v366th's server.")
  const { nick, roles } = (await member.json()) as { nick: string | null; roles: string[] }
  const name = clean(nick ?? user.global_name ?? user.username, 40)
  const squadron = await memberSquadron(env, roles)
  return json({ accessToken: access_token, token: await signToken({ id: user.id, name, squadron }, env.TOKEN_SECRET) })
}

/** Which squadron's role the member holds (SQUADRONS), read as the bot. */
async function memberSquadron(env: Env, roleIds: string[]): Promise<string | null> {
  const squadrons = parseSquadrons(env.SQUADRONS)
  if (squadrons.length === 0 || roleIds.length === 0) return null
  const response = await fetch(`${DISCORD_API}/guilds/${env.GUILD_ID}/roles`, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } })
  if (!response.ok) return null
  const roles = (await response.json()) as { id: string; name: string }[]
  const held = new Set(roleIds)
  return squadronOf(squadrons, roles.filter((r) => held.has(r.id)).map((r) => r.name))
}

interface Row {
  id: string
  batch: string
  airspace: string
  starts_at: string
  ends_at: string
  user_id: string
  user_name: string
  callsign: string
  squadron: string | null
  notes: string | null
  channel_id: string | null
  message_id: string | null
}
const toBooking = (r: Row): Booking => ({
  id: r.id,
  batch: r.batch,
  airspace: r.airspace,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  userId: r.user_id,
  userName: r.user_name,
  callsign: r.callsign,
  squadron: r.squadron,
  notes: r.notes,
})

/** Hours ahead /api/schedule looks. Blackjack refreshes every minute; it only needs the next day or so. */
const SCHEDULE_HOURS_AHEAD = 48

/** Bookings for Blackjack, the range-control bot. Key-protected; carries no Discord IDs or names. */
async function schedule(request: Request, env: Env): Promise<Response> {
  if (!env.BLACKJACK_KEY) return fail(404, "Not found.")
  const auth = request.headers.get("Authorization") ?? ""
  if (!(await sameSecret(auth, `Bearer ${env.BLACKJACK_KEY}`))) return fail(401, "Not signed in.")
  const now = Date.now()
  const { results } = await env.DB.prepare(
    "SELECT airspace, starts_at, ends_at, callsign, squadron FROM bookings WHERE ends_at > ? AND starts_at < ? ORDER BY starts_at, airspace",
  )
    .bind(new Date(now).toISOString(), new Date(now + SCHEDULE_HOURS_AHEAD * 3600_000).toISOString())
    .all<Pick<Row, "airspace" | "starts_at" | "ends_at" | "callsign" | "squadron">>()
  return json({
    now: new Date(now).toISOString(),
    bookings: results.map((r) => ({ airspace: r.airspace, startsAt: r.starts_at, endsAt: r.ends_at, callsign: r.callsign, squadron: r.squadron })),
  })
}

/** Constant-time comparison of two strings (hashed first, so lengths don't leak). */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder()
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))])
  return crypto.subtle.timingSafeEqual(ha, hb)
}

async function board(request: Request, env: Env): Promise<Response> {
  const v = await viewer(request, env)
  if (v instanceof Response) return v
  const now = Date.now()
  const { results } = await env.DB.prepare("SELECT * FROM bookings WHERE ends_at > ? AND starts_at < ? ORDER BY starts_at, batch, airspace")
    .bind(new Date(now).toISOString(), new Date(now + (MAX_DAYS_AHEAD + 1) * 86400_000).toISOString())
    .all<Row>()
  const squadrons = parseSquadrons(env.SQUADRONS).map((s) => s.name)
  return json({ me: { id: v.id, name: v.name, admin: isAdmin(env, v.id), squadron: v.squadron ?? null }, squadrons, bookings: results.map(toBooking), now })
}

async function book(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const v = await viewer(request, env)
  if (v instanceof Response) return v
  const raw = Array.isArray(body?.airspaces) ? (body.airspaces as unknown[]) : []
  const names = [...new Set(raw.filter((n): n is string => typeof n === "string" && AIRSPACES.has(n)))]
  if (names.length === 0 || names.length !== raw.length || names.length > 20) return fail(400, "Pick an airspace.")
  const window = bookingWindow({ date: body?.date, start: body?.start, end: body?.end })
  if ("error" in window) return fail(400, window.error)
  const callsign = clean(body?.callsign, 24)
  if (!callsign) return fail(400, "Add a callsign.")
  const notes = clean(body?.notes, 120) || null
  const squadrons = parseSquadrons(env.SQUADRONS).map((s) => s.name)
  const squadron = squadrons.find((s) => s === body?.squadron) ?? null
  if (squadrons.length > 0 && !squadron) return fail(400, "Pick a squadron.")

  // Each insert happens only when nothing overlaps it, so two people booking at once can't both win. All or none.
  const batch = crypto.randomUUID()
  const results = await env.DB.batch(
    names.map((airspace) =>
      env.DB.prepare(
        `INSERT INTO bookings (id, batch, airspace, starts_at, ends_at, user_id, user_name, callsign, notes, squadron)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
         WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE airspace = ?3 AND starts_at < ?5 AND ends_at > ?4)`,
      ).bind(crypto.randomUUID(), batch, airspace, window.startsAt, window.endsAt, v.id, v.name, callsign, notes, squadron),
    ),
  )
  if (!results.every((r) => r.meta.changes === 1)) {
    await env.DB.prepare("DELETE FROM bookings WHERE batch = ?").bind(batch).run()
    const clash = await env.DB.prepare(
      `SELECT airspace, callsign, starts_at, ends_at FROM bookings
       WHERE airspace IN (SELECT value FROM json_each(?)) AND starts_at < ? AND ends_at > ? ORDER BY starts_at LIMIT 1`,
    )
      .bind(JSON.stringify(names), window.endsAt, window.startsAt)
      .first<{ airspace: string; callsign: string; starts_at: string; ends_at: string }>()
    return clash
      ? fail(409, `${clash.airspace} is held by ${clash.callsign} ${zuluSpan(clash.starts_at, clash.ends_at)} ${zuluDay(clash.starts_at)}.`)
      : fail(409, "Someone just booked that. Try again.")
  }
  ctx.waitUntil(post(env, batch).catch((e) => console.error("Discord post failed", e)))
  return json({ batch })
}

async function cancel(request: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  const v = await viewer(request, env)
  if (v instanceof Response) return v
  const batch = url.searchParams.get("batch") ?? ""
  const { results } = await env.DB.prepare("SELECT * FROM bookings WHERE batch = ? ORDER BY airspace").bind(batch).all<Row>()
  if (results.length === 0) return fail(404, "Already gone.")
  if (results[0].user_id !== v.id && !isAdmin(env, v.id)) return fail(403, "Only who booked it, or an admin.")
  await env.DB.prepare("DELETE FROM bookings WHERE batch = ?").bind(batch).run()
  const first = results[0]
  if (first.channel_id && first.message_id && env.DISCORD_BOT_TOKEN) {
    const message = bookingMessage({ airspaces: results.map((r) => r.airspace), ...toBooking(first), cancelled: true })
    ctx.waitUntil(
      fetch(`${DISCORD_API}/channels/${first.channel_id}/messages/${first.message_id}`, {
        method: "PATCH",
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(message),
      }).catch((e) => console.error("Discord edit failed", e)),
    )
  }
  return json({ ok: true })
}

/** The bot posts the booking to POST_CHANNEL_ID and remembers the message, so Cancel can mark it. */
async function post(env: Env, batch: string): Promise<void> {
  if (!env.POST_CHANNEL_ID || !env.DISCORD_BOT_TOKEN) return
  const { results } = await env.DB.prepare("SELECT * FROM bookings WHERE batch = ? ORDER BY airspace").bind(batch).all<Row>()
  if (results.length === 0) return
  const message = bookingMessage({ airspaces: results.map((r) => r.airspace), ...toBooking(results[0]) })
  const response = await fetch(`${DISCORD_API}/channels/${env.POST_CHANNEL_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...message, allowed_mentions: { parse: [] } }),
  })
  if (!response.ok) return console.error("Discord post refused", response.status, env.POST_CHANNEL_ID, (await response.text()).slice(0, 300))
  const { id } = (await response.json()) as { id: string }
  await env.DB.prepare("UPDATE bookings SET channel_id = ?, message_id = ? WHERE batch = ?").bind(env.POST_CHANNEL_ID, id, batch).run()
}
