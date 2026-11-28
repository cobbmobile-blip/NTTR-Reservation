# Builds src/data/nttr-ranges.json: the traced NTTR cells (traced-ranges.json, from poly.py) plus what the diagram
# doesn't carry. Run from tools/ after poly.py.
#   - Sally: a transit corridor, not bookable (NAFBI 11-250 para 4.12).
#   - R-4808N (Groom Lake / NNSS): restricted, avoid. Replaces the 4808A-E cells, which lie wholly inside it.
#   - Reveille North/South: the ATCAA above the MOA (FAA ATCAA file) as the altitude note.
#   - The R-2508 complex: restricted areas and MOAs (FAA special use airspace, faa-r2508.geojson) with the ATCAAs
#     above them (faa-atcaa-*.csv), and the ATCAAs that stand alone.
#   - Tanker tracks: PETRO and EXPRESS, the fixed DCS tracks in vJaBoG 66 66-NAFBI-019 para 14.5 (DCS use only).
# Feature properties: name, kind (Restricted | MOA | ATCAA | AR), use (book | transit | avoid), alt (altitude note).
import csv, json, math, re

AVOID_INSIDE = {"4808A", "4808B", "4808C", "4808D", "4808E"}


def fl(ft):
    ft = int(ft)
    return "SFC" if ft == 0 else f"FL{ft // 100:03d}" if ft >= 18000 else f"{ft:,}'"


def atcaas():
    out = {}
    for r in csv.DictReader(open("faa-atcaa-20261029.csv", encoding="utf-8-sig")):
        pts = []
        for p in r["Points"].split():
            m = re.match(r"(\d{2})(\d{2})(\d{2})(\d*)([NS])/(\d{3})(\d{2})(\d{2})(\d*)([EW])", p)
            lat = int(m[1]) + int(m[2]) / 60 + float(m[3] + "." + (m[4] or "0")) / 3600
            lon = int(m[6]) + int(m[7]) / 60 + float(m[8] + "." + (m[9] or "0")) / 3600
            pts.append([round(-lon if m[10] == "W" else lon, 5), round(lat if m[5] == "N" else -lat, 5)])
        if pts and pts[0] != pts[-1]:
            pts.append(pts[0])
        out[r["Saa Name"]] = {"ring": pts, "alt": f"{fl(r['Lower Altitude'])}–{fl(r['Upper Altitude'])}"}
    return out


def racetrack(cp_lat, cp_lon, inbound_deg, length_nm=20, width_nm=10, left=True, n=14):
    """A racetrack whose inbound leg ends at the control point on inbound_deg; the other leg is on the turn side."""
    kx = 60 * math.cos(math.radians(cp_lat))  # NM per degree of longitude

    def move(lat, lon, deg, nm):
        return lat + nm * math.cos(math.radians(deg)) / 60, lon + nm * math.sin(math.radians(deg)) / kx

    side = inbound_deg - 90 if left else inbound_deg + 90
    r = width_nm / 2
    end = move(cp_lat, cp_lon, side, r)  # centre of the turn at the control point
    start = move(*end, inbound_deg + 180, length_nm)  # centre of the far turn
    # A stadium around the centre line: the near turn sweeps through the inbound heading, the far turn behind it.
    ring = []
    for centre, a0 in ((end, inbound_deg + 90), (start, inbound_deg - 90)):
        for i in range(n + 1):
            lat, lon = move(*centre, a0 - 180 * i / n, r)
            ring.append([round(lon, 5), round(lat, 5)])
    ring.append(ring[0])
    return ring


def feature(name, kind, ring, use="book", alt=None):
    props = {"name": name, "kind": kind}
    if use != "book":
        props["use"] = use
    if alt:
        props["alt"] = alt
    return {"type": "Feature", "properties": props, "geometry": {"type": "Polygon", "coordinates": [ring]}}


traced = json.load(open("traced-ranges.json"))
faa = json.load(open("../src/data/faa-airspace.json"))
at = atcaas()
feats = []

for f in traced["features"]:
    name = f["properties"]["name"]
    if name in AVOID_INSIDE:
        continue
    if name == "SALLY":
        f["properties"]["use"] = "transit"
    if name == "REV NORTH":
        f["properties"]["alt"] = "MOA, ATCAA " + at["REVEILLE NORTH ATCAA"]["alt"]
    if name == "REV SOUTH":
        f["properties"]["alt"] = "MOA, ATCAA " + at["REVEILLE SOUTH ATCAA"]["alt"]
    feats.append(f)

r4808n = next(f for f in faa["features"] if f["properties"]["name"] == "R-4808N")
feats.append(feature("R-4808N", "Restricted", r4808n["geometry"]["coordinates"][0], use="avoid"))

# ---- R-2508 complex (filled in below from the FAA data)
exec(open("r2508.py", encoding="utf-8").read())

# ---- Tanker tracks (DCS): PETRO (inbound 269 T to ARCP N36 58 W116 00), EXPRESS (001 T to N37 49 W117 38); left turns
feats.append(feature("PETRO", "AR", racetrack(36 + 58 / 60, -116.0, 269), alt="FL200, FL250"))
feats.append(feature("EXPRESS", "AR", racetrack(37 + 49 / 60, -(117 + 38 / 60), 1), alt="FL210"))

json.dump(
    {
        "type": "FeatureCollection",
        "properties": {"source": traced["properties"]["source"] + "; plus FAA SUA and ATCAA data and DCS tanker tracks (tools/extras.py)"},
        "features": feats,
    },
    open("../src/data/nttr-ranges.json", "w"),
    separators=(",", ":"),
)
print(len(feats), "airspaces")
