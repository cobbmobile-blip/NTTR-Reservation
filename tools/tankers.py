# Tanker tracks, run by extras.py (feats, feature in scope). From the squadron's AR track charts (NTTR Tanker Tracks:
# the AP/1B pages for each track): the ATC assigned airspace corners, or for the helicopter routes the centre line with
# 4 NM protected either side. Altitudes and the primary refueling frequency go in the note.
import math as _m


def _p(lat_d, lat_m, lon_d, lon_m):
    return [round(-(lon_d + lon_m / 60), 5), round(lat_d + lat_m / 60, 5)]


def _ring(*pts):
    pts = list(pts)
    return pts + [pts[0]]


def _corridor(line, half_nm=4, n=10):
    """A route with half_nm either side of its centre line, round at the ends."""
    lat0 = sum(p[1] for p in line) / len(line)
    kx = 60 * _m.cos(_m.radians(lat0))
    xy = [((lon - line[0][0]) * kx, (lat - line[0][1]) * 60) for lon, lat in line]

    def back(x, y):
        return [round(line[0][0] + x / kx, 5), round(line[0][1] + y / 60, 5)]

    left, right = [], []
    for i, (x, y) in enumerate(xy):
        a, b = xy[max(i - 1, 0)], xy[min(i + 1, len(xy) - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        d = _m.hypot(dx, dy)
        nx, ny = -dy / d * half_nm, dx / d * half_nm
        left.append(back(x + nx, y + ny))
        right.append(back(x - nx, y - ny))
    (ex, ey), (px, py) = xy[-1], xy[-2]
    h = _m.atan2(ey - py, ex - px)
    cap_end = [back(ex + half_nm * _m.cos(h + _m.pi / 2 - _m.pi * k / n), ey + half_nm * _m.sin(h + _m.pi / 2 - _m.pi * k / n)) for k in range(1, n)]
    (sx, sy), (qx, qy) = xy[0], xy[1]
    h0 = _m.atan2(sy - qy, sx - qx)
    cap_start = [back(sx + half_nm * _m.cos(h0 + _m.pi / 2 - _m.pi * k / n), sy + half_nm * _m.sin(h0 + _m.pi / 2 - _m.pi * k / n)) for k in range(1, n)]
    ring = left + cap_end + right[::-1] + cap_start
    return ring + [ring[0]]


TRACKS = [
    ("AR-625", "H FL230–FL250 · 295.8, L FL180–FL210 · 291.9", _ring(
        _p(37, 12, 118, 6), _p(38, 36, 118, 6), _p(38, 36, 117, 17.42), _p(38, 5, 117, 16), _p(37, 53, 117, 5.68),
        _p(37, 26, 117, 4.55), _p(37, 22, 117, 1), _p(37, 12, 117, 20))),
    ("AR-635", "FL190–FL260 · 352.6", _ring(_p(38, 54, 115, 37), _p(38, 49, 113, 50), _p(38, 21, 113, 52), _p(38, 26, 115, 39))),
    ("AR-641A", "12,000'–FL230 · 295.4 · not with AR-641B", _ring(
        _p(37, 58, 115, 0), _p(37, 17, 114, 50.25), _p(37, 28, 114, 34.5), _p(37, 28, 114, 0), _p(37, 43, 113, 48),
        _p(38, 0, 114, 34.5))),
    ("AR-641B", "FL190–FL230 · 295.4 · not with AR-641A", _ring(_p(38, 17, 114, 58), _p(38, 17, 113, 40), _p(37, 52, 113, 40), _p(37, 52, 114, 58))),
    ("AR-624", "FL190–FL220 · 366.3", _ring(_p(37, 3, 112, 38), _p(35, 39, 112, 42), _p(35, 38, 112, 8), _p(37, 2, 112, 3))),
    ("AR-230V", "6,000'–8,000' · helicopter, VFR", _corridor([_p(36, 40, 114, 31.5), _p(36, 44.75, 114, 26.5), _p(37, 7, 114, 2)])),
    ("AR-231V", "6,000'–8,000' · helicopter, VFR", _corridor([_p(36, 15, 116, 9.5), _p(36, 20, 116, 14.75), _p(36, 44, 116, 40.75)])),
]
for _name, _alt, _shape in TRACKS:
    feats.append(feature(_name, "AR", _shape, alt=_alt))
