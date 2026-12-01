# NTTR airspace

A Discord Activity for the v366th: the NTTR on a map, every training airspace drawn. Click airspaces, enter a Zulu
window and callsign, and reserve. Each airspace shows **open**, **booked** (amber: starts within 24 h) or **in use**
(red). Two bookings of one airspace never overlap; a clash names who holds it. The bot posts each booking (callsign and squadron)
in a channel and marks the post when it's cancelled. Separate from vcaoc.com.

Cloudflare Worker + D1 + static page (Leaflet, Discord Embedded App SDK). Live at `nttr-airspace.nttr-airspace.workers.dev`, launched from the v366th's Discord.

## Run it locally

Node 22+.

```bash
npm install
npm run dev-vars      # .dev.vars: a random TOKEN_SECRET, DEV_LOGIN=1, a test admin
npm run db:migrate
npm run dev           # http://127.0.0.1:8787
```

Outside Discord the page runs only with `DEV_LOGIN=1`, as the test user in the address:
`http://127.0.0.1:8787/?dev=900000000000000002:Goose` (`900000000000000009` is the test admin).

- `npm run check`: type check (Worker and page). `npm run test:unit`. `npm run test:e2e` (needs `npm run dev` running).
- `node tests/screenshot.mjs out.png 1280 sectional`: the board as a test user sees it.
- `npm run build:client` after editing `client/`; `npm run dev` does it on start.

## Discord setup (when it gets a host)

1. Developer Portal → New Application ("v366th Airspace"). Copy the **Application ID** into `DISCORD_CLIENT_ID`
   (wrangler.jsonc) and the **client secret** into the `DISCORD_CLIENT_SECRET` secret.
2. **Bot**: copy the token into `DISCORD_BOT_TOKEN`. Add the app to the v366th server with View Channel, Send Messages
   and Embed Links (OAuth2 → URL Generator: scopes `bot` and `applications.commands`).
3. **Activities → Settings**: Enable Activities. **Activities → URL Mappings**: root mapping `/` → the app's host, plus
   one per map host (inside Discord every request goes through Discord's proxy):

   | Prefix | Target |
   |---|---|
   | `/tiles` | `maps.bigbeautifulboards.com` (DCS map) |
   | `/faa` | `tiles.arcgis.com` (FAA sectional, IFR high) |
   | `/esri` | `server.arcgisonline.com` (satellite, Esri Topo) |
   | `/otm` | `a.tile.opentopomap.org` (OpenTopoMap) |
   | `/usgs` | `basemap.nationalmap.gov` (USGS Topo) |

   The list is `PROXY_MAPPINGS` in `src/rules.ts`.
4. `GUILD_ID`: the v366th server's ID (only its members get in, checked as the bot). `POST_CHANNEL_ID`: where bookings
   are posted (empty: no posts). `ADMIN_IDS`: who may cancel anyone's booking. `SQUADRONS`: the squadrons a booking is for (`Name` or `Name=Discord role`); the booker's role picks theirs. `TOKEN_SECRET`: any long random string.
   `BLACKJACK_KEY` (secret, optional): the key Blackjack, the AI range controller, sends to `GET /api/schedule` for
   the next 48 h of bookings (airspace, times, callsign, squadron; no member IDs or names). Unset: that endpoint is off.
   Never set `DEV_LOGIN` on a real host.
5. **OAuth2 → Redirects**: add one (`https://<host>/auth/callback`). Without it sign-in fails with "Missing redirect_uri".
6. The bot needs View Channel and Send Messages in the post channel itself (a private channel's overrides win).
7. Members open it from the **Apps** button in any text channel's message box (no voice channel needed), or a voice
   channel's Activities button.

## The airspace data

`src/data/nttr-ranges.json`, built by `tools/extras.py`. Each airspace has a `kind` (Restricted, MOA, ATCAA, AR) and
a `use`: bookable (default), `transit`, `avoid` or `ref` (outline only). Only bookable ones can be reserved (checked by
the Worker).

- **NTTR cells** (61A … 76, 4808S, 4809A, FAC, TPECR, EC, Alamo, Coyote, Caliente, Elgin, Reveille): traced from the
  NTTR sub-range diagram the squadron supplied (`tools/nttr-diagram.png`) and fitted to the FAA's boundaries (median
  error about 250 m). `seg.py` → `build.py` → `geo.py` → `poly.py` (writes `tools/traced-ranges.json`) → `extras.py`.
- **Sally**: a transit corridor, not bookable (NAFBI 11-250 para 4.12).
- **R-4808N** (Groom Lake / NNSS): restricted, avoid; red hatching. The diagram's 4808A–E cells lie wholly inside it
  and are dropped.
- **Reveille North/South**: the FAA ATCAA above each MOA (FL180–FL600) is in its altitude note.
- **R-2508 complex** (Area: R-2508): R-2502N/E/A, R-2505, R-2506, R-2515, R-2524 and the Owens, Saline, Panamint,
  Isabella, Shoshone, Bishop and Buckhorn MOAs, from the FAA Special Use Airspace data (`tools/faa-r2508.geojson`),
  with the ATCAAs above each MOA from the FAA ATCAA file (`tools/faa-atcaa-20261029.csv`). R-2508 itself (20,000' up)
  is an outline. Deep Springs and Montezuma ATCAAs, which have no MOA under them, are bookable on their own.
- **Tanker tracks** (Area: Tankers): AR-624, AR-625 (H and L share one airspace), AR-635, AR-641A, AR-641B and the
  helicopter routes AR-230V/231V (±4 NM), from the squadron's AR track charts: each track's ATC assigned airspace,
  altitudes and primary frequency (`tools/tankers.py`).
- `src/data/faa-airspace.json`: FAA restricted areas and MOAs around the NTTR, drawn as dashed reference lines.

For training deconfliction in DCS, not real-world navigation.
