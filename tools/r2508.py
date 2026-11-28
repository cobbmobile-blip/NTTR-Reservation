# The R-2508 complex, run by extras.py (feats, feature, at in scope). Source: FAA Special Use Airspace (ADDS open data,
# faa-r2508.geojson: everything near R-2508) and the FAA ATCAA file. Each MOA uses its main polygon (the "SFC to FL180"
# one, not the altitude-exclusion parts), simplified to about 150 m.
import json as _json


def _simplify(ring, tol=0.0015):
    def rdp(pts):
        if len(pts) < 3:
            return pts
        (x1, y1), (x2, y2) = pts[0], pts[-1]
        dx, dy = x2 - x1, y2 - y1
        n = (dx * dx + dy * dy) ** 0.5 or 1e-12
        far, idx = 0, 0
        for i in range(1, len(pts) - 1):
            d = abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / n
            if d > far:
                far, idx = d, i
        return rdp(pts[: idx + 1])[:-1] + rdp(pts[idx:]) if far > tol else [pts[0], pts[-1]]

    half = len(ring) // 2  # split a closed ring so the ends aren't the same point
    out = rdp(ring[: half + 1])[:-1] + rdp(ring[half:])
    out = [[round(x, 5), round(y, 5)] for x, y in out]
    if out[0] != out[-1]:
        out.append(out[0])
    return out


def _alt(p):
    def one(desc, val, code):
        val = float(val)
        if val == -9998 or code == "UNLTD":
            return "UNL"
        if val == 0:
            return "SFC"
        if code == "STD":
            return f"FL{int(val):03d}"
        return f"{int(val):,}'" + (" AGL" if code == "SFC" else "")

    return f"{one(p['LOWER_DESC'], p['LOWER_VAL'], p['LOWER_CODE'])}–{one(p['UPPER_DESC'], p['UPPER_VAL'], p['UPPER_CODE'])}"


_faa = _json.load(open("faa-r2508.geojson"))["features"]
_RESTRICTED = ["R-2502N", "R-2502E", "R-2502A", "R-2505", "R-2506", "R-2515", "R-2524"]
_MOAS = {  # MOA -> the ATCAAs above it
    "OWENS MOA": ["OWENS ATCAA"],
    "SALINE MOA": ["SALINE ATCAA"],
    "PANAMINT MOA": [],
    "ISABELLA MOA": ["ISABELLA ATCAA"],
    "SHOSHONE MOA": ["SHOSHONE NORTH ATCAA", "SHOSHONE SOUTH ATCAA"],
    "BISHOP MOA": ["BISHOP ATCAA"],
    "BUCKHORN MOA": [],
}


def _main(name):
    parts = [f for f in _faa if f["properties"]["NAME"] == name]
    best = next((f for f in parts if f["properties"]["UPPER_CODE"] == "STD" or f["properties"]["UPPER_VAL"] == -9998), parts[0])
    g = best["geometry"]
    ring = g["coordinates"][0] if g["type"] == "Polygon" else max((poly[0] for poly in g["coordinates"]), key=len)
    return best["properties"], _simplify([p[:2] for p in ring])


_new = []
# Stand-alone ATCAAs (no MOA under them), at the bottom so the airspace above stays clickable.
for _name, _label in (("DEEP SPRINGS ATCAA", "DEEP SPRINGS"), ("MONTEZUMA ATCAA", "MONTEZUMA")):
    _new.append(feature(_label, "ATCAA", at[_name]["ring"], alt="ATCAA " + at[_name]["alt"]))
_p, _ring = _main("R-2508")
_new.append(feature("R-2508", "Restricted", _ring, use="ref", alt=_alt(_p)))
for _name, _over in _MOAS.items():
    _p, _ring = _main(_name)
    _alts = sorted({at[a]["alt"] for a in _over})
    _new.append(feature(_name.replace(" MOA", ""), "MOA", _ring, alt="MOA " + _alt(_p) + (", ATCAA " + ", ".join(_alts) if _alts else "")))
for _name in _RESTRICTED:
    _p, _ring = _main(_name)
    _new.append(feature(_name, "Restricted", _ring, alt=_alt(_p)))
feats[:0] = _new
