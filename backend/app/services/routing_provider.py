"""Road routing provider (OSRM).

This module is the only place that talks to a routing engine. It turns an OSRM
`/route/v1` response into plain dataclasses (`RoadRoute`) so the rest of the
app never sees OSRM's JSON. Swap the engine (GraphHopper, Valhalla, a private
OSRM) by writing another class with the same `get_routes` signature.

Rules this module follows:
  * Coordinates in and out are (lat, lon). OSRM wants lon,lat: converted here.
  * It never invents a route. If OSRM has no route, `NoRouteError` is raised;
    there is no straight-line fallback.
  * OSRM's public demo server (router.project-osrm.org) is a shared, best-effort
    service with a usage policy of about 1 request/second and no uptime
    guarantee. Answers are cached in memory to keep load low. For production,
    run your own OSRM with India OSM data and point OSRM_BASE_URL at it.
"""

from __future__ import annotations

import logging
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import Any, Protocol

import httpx

from app.core.config import Settings
from app.core.errors import (
    ExternalServiceError,
    NoRouteError,
    OutOfCoverageError,
    UpstreamBadResponseError,
    UpstreamTimeoutError,
    ValidationFailedError,
)
from app.utils.geo import LatLon, lonlat_to_latlon

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class RouteStep:
    distance_m: float
    duration_s: float
    name: str  # road name, may be ""
    maneuver: str  # OSRM maneuver type: depart, turn, arrive, ...
    modifier: str | None  # left, right, slight left, ...
    location: LatLon
    instruction: str


@dataclass(frozen=True)
class Waypoint:
    name: str
    location: LatLon  # point snapped onto the road network
    snap_distance_m: float | None  # how far the input point was from the road


@dataclass
class RoadRoute:
    """One road route as returned by the provider, normalised."""

    index: int  # 0 = provider's primary route
    points: list[LatLon]
    distance_m: float
    duration_s: float
    steps: list[RouteStep]
    waypoints: list[Waypoint]
    provider: str
    profile: str
    # Cumulative travel time at each vertex of `points` (same length), if the
    # provider gave per-edge durations. None -> spread duration by distance.
    vertex_times_s: list[float] | None = None
    summary: str = ""
    meta: dict[str, Any] = field(default_factory=dict)


class RoadRoutingProvider(Protocol):
    name: str

    async def get_routes(
        self, start: LatLon, end: LatLon, *, alternatives: bool, profile: str
    ) -> list[RoadRoute]: ...


# --------------------------------------------------------------------------- #
# Parsing (pure, unit-tested with saved payloads)
# --------------------------------------------------------------------------- #
_OSRM_INPUT_ERRORS = {
    "InvalidUrl",
    "InvalidService",
    "InvalidVersion",
    "InvalidOptions",
    "InvalidQuery",
    "InvalidValue",
    "ProfileNotFound",
    "DisabledDataset",
}


def _instruction(maneuver: str, modifier: str | None, name: str) -> str:
    road = f" onto {name}" if name else ""
    if maneuver == "depart":
        return f"Start{(' on ' + name) if name else ''}"
    if maneuver == "arrive":
        return "Arrive at destination"
    if maneuver in ("roundabout", "rotary", "roundabout turn"):
        return f"Take the roundabout{road}"
    verb = maneuver.replace("new name", "continue").replace("end of road", "turn").capitalize()
    return f"{verb}{(' ' + modifier) if modifier else ''}{road}".strip()


def raise_for_osrm_code(code: str | None, message: str | None) -> None:
    """Map an OSRM error code to an application error."""
    msg = message or code or "unknown error"
    if code == "NoRoute":
        raise NoRouteError("No road route found between pickup and drop.")
    if code == "NoSegment":
        raise OutOfCoverageError(
            "Pickup or drop could not be matched to a road in the routing data (outside coverage?)."
        )
    if code == "TooBig":
        raise ValidationFailedError("Route request is too large for the routing engine.")
    if code in _OSRM_INPUT_ERRORS:
        raise ExternalServiceError(f"Routing engine rejected the request ({code}): {msg}")
    raise UpstreamBadResponseError(f"Routing engine error ({code}): {msg}")


def parse_osrm_routes(payload: Any, *, provider: str, profile: str) -> list[RoadRoute]:
    """Turn an OSRM /route/v1 JSON body (geometries=geojson, steps=true) into RoadRoutes."""
    if not isinstance(payload, dict):
        raise UpstreamBadResponseError("Routing engine returned a non-JSON-object response")
    code = payload.get("code")
    if code != "Ok":
        raise_for_osrm_code(code, payload.get("message"))
    raw_routes = payload.get("routes")
    if not isinstance(raw_routes, list):
        raise UpstreamBadResponseError("Routing engine response has no 'routes' list")
    if not raw_routes:
        raise NoRouteError("No road route found between pickup and drop.")

    waypoints: list[Waypoint] = []
    for wp in payload.get("waypoints") or []:
        try:
            loc = lonlat_to_latlon([wp["location"]])[0]
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise UpstreamBadResponseError("Malformed waypoint in routing response") from exc
        dist = wp.get("distance")
        waypoints.append(Waypoint(str(wp.get("name") or ""), loc, float(dist) if dist is not None else None))

    routes: list[RoadRoute] = []
    for idx, r in enumerate(raw_routes):
        try:
            geom = r["geometry"]
            if geom.get("type") != "LineString":
                raise ValueError("geometry is not a LineString")
            points = lonlat_to_latlon(geom["coordinates"])
            distance = float(r["distance"])
            duration = float(r["duration"])
            legs = r.get("legs") or []
        except (KeyError, TypeError, ValueError, AttributeError, IndexError) as exc:
            raise UpstreamBadResponseError(f"Malformed route in routing response: {exc}") from exc
        if len(points) < 2:
            raise UpstreamBadResponseError("Routing engine returned a route with fewer than 2 points")

        steps: list[RouteStep] = []
        edge_durations: list[float] = []
        summaries: list[str] = []
        for leg in legs:
            if leg.get("summary"):
                summaries.append(str(leg["summary"]))
            ann = (leg.get("annotation") or {}).get("duration")
            if isinstance(ann, list):
                edge_durations.extend(float(x) for x in ann)
            for st in leg.get("steps") or []:
                try:
                    man = st.get("maneuver") or {}
                    mtype = str(man.get("type") or "")
                    mod = man.get("modifier")
                    loc = lonlat_to_latlon([man["location"]])[0]
                    name = str(st.get("name") or "")
                    steps.append(
                        RouteStep(
                            distance_m=float(st.get("distance") or 0.0),
                            duration_s=float(st.get("duration") or 0.0),
                            name=name,
                            maneuver=mtype,
                            modifier=str(mod) if mod else None,
                            location=loc,
                            instruction=_instruction(mtype, str(mod) if mod else None, name),
                        )
                    )
                except (KeyError, TypeError, ValueError, IndexError) as exc:
                    raise UpstreamBadResponseError(f"Malformed step in routing response: {exc}") from exc

        vertex_times: list[float] | None = None
        if len(edge_durations) == len(points) - 1:
            vertex_times = [0.0]
            for d in edge_durations:
                vertex_times.append(vertex_times[-1] + max(d, 0.0))

        routes.append(
            RoadRoute(
                index=idx,
                points=points,
                distance_m=distance,
                duration_s=duration,
                steps=steps,
                waypoints=waypoints,
                provider=provider,
                profile=profile,
                vertex_times_s=vertex_times,
                summary=", ".join(summaries),
                meta={"weight": r.get("weight"), "weight_name": r.get("weight_name")},
            )
        )
    return routes


# --------------------------------------------------------------------------- #
# Cache
# --------------------------------------------------------------------------- #
class RouteCache:
    """Small TTL + LRU cache for provider answers (shared across requests)."""

    def __init__(self, ttl_s: float, max_entries: int = 500) -> None:
        self.ttl_s = ttl_s
        self.max_entries = max_entries
        self._data: OrderedDict[tuple, tuple[float, list[RoadRoute]]] = OrderedDict()

    def get(self, key: tuple) -> list[RoadRoute] | None:
        hit = self._data.get(key)
        if hit is None:
            return None
        if time.monotonic() - hit[0] > self.ttl_s:
            self._data.pop(key, None)
            return None
        self._data.move_to_end(key)
        return hit[1]

    def put(self, key: tuple, routes: list[RoadRoute]) -> None:
        self._data[key] = (time.monotonic(), routes)
        self._data.move_to_end(key)
        while len(self._data) > self.max_entries:
            self._data.popitem(last=False)


# --------------------------------------------------------------------------- #
# OSRM HTTP provider
# --------------------------------------------------------------------------- #
class OsrmRoutingProvider:
    name = "osrm"

    def __init__(
        self, settings: Settings, client: httpx.AsyncClient, cache: RouteCache | None = None
    ) -> None:
        self.base = settings.osrm_base_url.rstrip("/")
        self.timeout = settings.osrm_timeout_s
        self.max_alternatives = settings.osrm_max_alternatives
        self.client = client
        self.cache = cache

    async def get_routes(
        self, start: LatLon, end: LatLon, *, alternatives: bool, profile: str
    ) -> list[RoadRoute]:
        key = (
            round(start[0], 5),
            round(start[1], 5),
            round(end[0], 5),
            round(end[1], 5),
            profile,
            alternatives,
        )
        if self.cache is not None and (hit := self.cache.get(key)) is not None:
            logger.info("osrm cache hit")
            return hit

        # OSRM takes lon,lat
        url = f"{self.base}/route/v1/{profile}/{start[1]:.6f},{start[0]:.6f};{end[1]:.6f},{end[0]:.6f}"
        params = {
            "overview": "full",
            "geometries": "geojson",
            "steps": "true",
            "annotations": "duration",
            "alternatives": str(self.max_alternatives)
            if alternatives and self.max_alternatives > 1
            else "false",
        }
        started = time.perf_counter()
        try:
            resp = await self.client.get(url, params=params, timeout=self.timeout)
        except httpx.TimeoutException as exc:
            raise UpstreamTimeoutError("Routing engine (OSRM) timed out") from exc
        except httpx.HTTPError as exc:
            raise ExternalServiceError(f"Routing engine (OSRM) unavailable: {exc}") from exc
        finally:
            logger.info("osrm route took %.0f ms", (time.perf_counter() - started) * 1000)

        if resp.status_code == 429:
            raise ExternalServiceError("Routing engine (OSRM) rate limit reached; try again shortly")
        if resp.status_code >= 500:
            raise ExternalServiceError(f"Routing engine (OSRM) returned HTTP {resp.status_code}")
        try:
            payload = resp.json()
        except ValueError as exc:
            raise UpstreamBadResponseError(
                f"Routing engine (OSRM) returned non-JSON (HTTP {resp.status_code})"
            ) from exc
        # OSRM reports NoRoute/NoSegment etc. with HTTP 400 + a JSON body: parse handles both.
        routes = parse_osrm_routes(payload, provider=self.name, profile=profile)
        routes = routes[: max(1, self.max_alternatives)] if alternatives else routes[:1]
        if self.cache is not None:
            self.cache.put(key, routes)
        return routes
