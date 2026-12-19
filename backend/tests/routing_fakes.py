"""Synthetic OSRM responses and fake providers for routing tests.

The routes are hand-made polylines in the exact OSRM /route/v1 JSON shape
(geometries=geojson, steps=true, annotations=duration). They are NOT real road
data; they exist so tests never call a public OSRM server.
"""

from __future__ import annotations

from typing import Any

from app.services.routing_provider import RoadRoute, parse_osrm_routes
from app.utils.geo import haversine_m, interpolate

LatLon = tuple[float, float]

# Shimla Mall Road -> Kufri (approximate)
SHIMLA = (31.1048, 77.1734)
KUFRI = (31.0980, 77.2670)
# Two plains points in Noida (no hazard reports are created here by other tests)
NOIDA_A = (28.6000, 77.3000)
NOIDA_B = (28.6000, 77.3600)


def densify(waypoints: list[LatLon], step_m: float = 150.0) -> list[LatLon]:
    """Polyline through `waypoints` with a vertex every ~step_m (like a real road geometry)."""
    out: list[LatLon] = [waypoints[0]]
    for a, b in zip(waypoints, waypoints[1:], strict=False):
        n = max(1, int(haversine_m(a, b) // step_m))
        out += [interpolate(a, b, k / n) for k in range(1, n + 1)]
    return out


def osrm_route(points: list[LatLon], speed_kmh: float = 25.0, summary: str = "NH5") -> dict[str, Any]:
    edges = [haversine_m(points[i], points[i + 1]) for i in range(len(points) - 1)]
    durations = [d / (speed_kmh / 3.6) for d in edges]
    dist, dur = sum(edges), sum(durations)
    coords = [[lon, lat] for lat, lon in points]
    return {
        "geometry": {"type": "LineString", "coordinates": coords},
        "distance": dist,
        "duration": dur,
        "weight": dur,
        "weight_name": "routability",
        "legs": [
            {
                "summary": summary,
                "distance": dist,
                "duration": dur,
                "annotation": {"duration": durations},
                "steps": [
                    {
                        "distance": dist,
                        "duration": dur,
                        "name": summary,
                        "mode": "driving",
                        "maneuver": {"type": "depart", "location": coords[0]},
                    },
                    {
                        "distance": 0,
                        "duration": 0,
                        "name": "",
                        "mode": "driving",
                        "maneuver": {"type": "arrive", "location": coords[-1]},
                    },
                ],
            }
        ],
    }


def osrm_payload(paths: list[list[LatLon]], snap_m: float = 5.0) -> dict[str, Any]:
    first = paths[0]
    return {
        "code": "Ok",
        "routes": [osrm_route(p, summary=f"Road {i}") for i, p in enumerate(paths)],
        "waypoints": [
            {"name": "Start road", "location": [first[0][1], first[0][0]], "distance": snap_m},
            {"name": "End road", "location": [first[-1][1], first[-1][0]], "distance": snap_m},
        ],
    }


def shimla_paths() -> list[list[LatLon]]:
    direct = densify([SHIMLA, (31.1014, 77.2202), KUFRI])
    detour = densify([SHIMLA, (31.1250, 77.2100), (31.1200, 77.2500), KUFRI])
    return [direct, detour]


def noida_paths() -> list[list[LatLon]]:
    short = densify([NOIDA_A, (28.6010, 77.3300), NOIDA_B])
    long = densify([NOIDA_A, (28.6200, 77.3200), (28.6200, 77.3450), NOIDA_B])
    return [short, long]


class FakeRoadRouter:
    """Serves synthetic OSRM payloads through the real OSRM parser."""

    name = "osrm"

    def __init__(self, paths: list[list[LatLon]] | None = None, error: Exception | None = None) -> None:
        self.paths = paths
        self.error = error
        self.calls: list[dict] = []

    async def get_routes(self, start, end, *, alternatives: bool, profile: str) -> list[RoadRoute]:
        self.calls.append({"start": start, "end": end, "alternatives": alternatives, "profile": profile})
        if self.error is not None:
            raise self.error
        paths = self.paths if self.paths is not None else noida_paths()
        routes = parse_osrm_routes(osrm_payload(paths), provider=self.name, profile=profile)
        return routes if alternatives else routes[:1]


class FakeElevation:
    """Elevation as a function of position, so values are stable across calls."""

    def __init__(self, fn=None, error: Exception | None = None) -> None:
        self.fn = fn or (lambda lat, lon: 2200.0 if lat > 30 else 200.0)
        self.error = error
        self.calls = 0

    async def get_elevations(self, points: list[LatLon]) -> list[float]:
        self.calls += 1
        if self.error is not None:
            raise self.error
        return [self.fn(lat, lon) for lat, lon in points]
