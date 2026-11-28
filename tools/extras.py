# Builds src/data/nttr-ranges.json: the traced NTTR cells (traced-ranges.json, from poly.py) plus what the diagram
# doesn't carry. Run from tools/ after poly.py.
#   - Sally: a transit corridor, not bookable (NAFBI 11-250 para 4.12).
#   - R-4808N (Groom Lake / NNSS): restricted, avoid. Replaces the 4808A-E cells, which lie wholly inside it.
#   - Reveille North/South: the ATCAA above the MOA (FAA ATCAA file) as the altitude note.
#   - The R-2508 complex: restricted areas and MOAs (FAA special use airspace, faa-r2508.geojson) with the ATCAAs
#     above them (faa-atcaa-*.csv), and the ATCAAs that stand alone.
#   - Tanker tracks: AR-624, 625, 635, 641A/B and the helicopter routes AR-230V/231V (tankers.py).
# Feature properties: name, kind (Restricted | MOA | ATCAA | AR), use (book | transit | avoid), alt (altitude note).
import csv, json, re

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

# ---- Tanker tracks: the squadron's real-world AR track charts
exec(open("tankers.py", encoding="utf-8").read())

json.dump(
    {
        "type": "FeatureCollection",
        "properties": {"source": traced["properties"]["source"] + "; plus FAA SUA and ATCAA data and the AR tracks (tools/extras.py)"},
        "features": feats,
    },
    open("../src/data/nttr-ranges.json", "w"),
    separators=(",", ":"),
)
print(len(feats), "airspaces")
