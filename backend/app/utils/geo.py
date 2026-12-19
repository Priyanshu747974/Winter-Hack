"""Small geometry helpers. All points are (lat, lon) in degrees."""

from __future__ import annotations

import math

EARTH_RADIUS_M = 6_371_000.0

LatLon = tuple[float, float]


def haversine_m(a: LatLon, b: LatLon) -> float:
    """Great-circle distance between two points, in metres."""
    lat1, lon1 = map(math.radians, a)
    lat2, lon2 = map(math.radians, b)
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(h))


def interpolate(a: LatLon, b: LatLon, t: float) -> LatLon:
    """Linear interpolation between two nearby points (fine for < ~50 km)."""
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def polyline_length_m(points: list[LatLon]) -> float:
    return sum(haversine_m(points[i], points[i + 1]) for i in range(len(points) - 1))


def split_polyline(points: list[LatLon], piece_m: float) -> list[list[LatLon]]:
    """Cut a polyline into consecutive pieces of about `piece_m` metres.

    Each piece keeps the original vertices that fall inside it, so curves
    survive. The last piece may be shorter.
    """
    if len(points) < 2:
        raise ValueError("A polyline needs at least two points")
    pieces: list[list[LatLon]] = []
    current: list[LatLon] = [points[0]]
    remaining = piece_m

    for i in range(len(points) - 1):
        start, end = points[i], points[i + 1]
        seg_len = haversine_m(start, end)
        pos = 0.0
        while seg_len - pos >= remaining and seg_len > 0:
            pos += remaining
            cut = interpolate(start, end, pos / seg_len)
            current.append(cut)
            pieces.append(current)
            current = [cut]
            remaining = piece_m
        remaining -= seg_len - pos
        if current[-1] != end:
            current.append(end)

    if len(current) > 1 and polyline_length_m(current) > 1.0:
        pieces.append(current)
    return pieces


def midpoint(points: list[LatLon]) -> LatLon:
    """The point halfway along a polyline."""
    total = polyline_length_m(points)
    target = total / 2
    walked = 0.0
    for i in range(len(points) - 1):
        d = haversine_m(points[i], points[i + 1])
        if walked + d >= target and d > 0:
            return interpolate(points[i], points[i + 1], (target - walked) / d)
        walked += d
    return points[-1]


def grid_cell(lat: float, lon: float, size_deg: float = 0.05) -> LatLon:
    """Snap a point to a ~5 km grid so nearby segments share one weather lookup."""
    return (
        round(round(lat / size_deg) * size_deg, 4),
        round(round(lon / size_deg) * size_deg, 4),
    )


def bounding_box(center: LatLon, radius_m: float) -> tuple[float, float, float, float]:
    """(min_lat, max_lat, min_lon, max_lon) around a point, for a fast DB pre-filter."""
    lat, lon = center
    dlat = math.degrees(radius_m / EARTH_RADIUS_M)
    dlon = math.degrees(radius_m / (EARTH_RADIUS_M * max(math.cos(math.radians(lat)), 1e-6)))
    return lat - dlat, lat + dlat, lon - dlon, lon + dlon


def distance_to_polyline_m(p: LatLon, line: list[LatLon]) -> float:
    """Shortest distance from a point to a polyline (equirectangular approximation,
    accurate to well under 1% over a few km)."""
    lat0 = math.radians(p[0])
    k = EARTH_RADIUS_M * math.pi / 180

    def xy(q: LatLon) -> tuple[float, float]:
        return ((q[1] - p[1]) * k * math.cos(lat0), (q[0] - p[0]) * k)

    best = float("inf")
    pts = [xy(q) for q in line]
    for (x1, y1), (x2, y2) in zip(pts, pts[1:], strict=False):
        dx, dy = x2 - x1, y2 - y1
        seg2 = dx * dx + dy * dy
        t = 0.0 if seg2 == 0 else max(0.0, min(1.0, -(x1 * dx + y1 * dy) / seg2))
        cx, cy = x1 + t * dx, y1 + t * dy
        best = min(best, math.hypot(cx, cy))
    if len(pts) == 1:
        best = math.hypot(*pts[0])
    return best


# --------------------------------------------------------------------------- #
# Added for risk-aware routing. Existing helpers above are unchanged.
# --------------------------------------------------------------------------- #
def lonlat_to_latlon(coords: list[list[float]] | list[tuple[float, float]]) -> list[LatLon]:
    """GeoJSON / OSRM [lon, lat] pairs -> our (lat, lon) tuples. The one place we flip order."""
    return [(float(c[1]), float(c[0])) for c in coords]


def to_geojson_linestring(points: list[LatLon], ndigits: int = 6) -> dict:
    """(lat, lon) points -> GeoJSON LineString ([lon, lat] order, as GeoJSON requires)."""
    return {
        "type": "LineString",
        "coordinates": [[round(lon, ndigits), round(lat, ndigits)] for lat, lon in points],
    }


def cumulative_distances_m(points: list[LatLon]) -> list[float]:
    """Distance along the polyline at every vertex (first is 0)."""
    out = [0.0]
    for i in range(len(points) - 1):
        out.append(out[-1] + haversine_m(points[i], points[i + 1]))
    return out


def interpolate_series(xs: list[float], ys: list[float], x: float) -> float:
    """Piecewise-linear y(x) for increasing xs, clamped at both ends."""
    if not xs:
        raise ValueError("empty series")
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    lo, hi = 0, len(xs) - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if xs[mid] <= x:
            lo = mid
        else:
            hi = mid
    span = xs[hi] - xs[lo]
    if span <= 0:
        return ys[hi]
    return ys[lo] + (ys[hi] - ys[lo]) * (x - xs[lo]) / span


def in_bbox(p: LatLon, bbox: tuple[float, float, float, float]) -> bool:
    """bbox = (min_lat, max_lat, min_lon, max_lon)."""
    return bbox[0] <= p[0] <= bbox[1] and bbox[2] <= p[1] <= bbox[3]
