"""Route risk: split a route into ~1 km segments and score each one for the
hour the rider will be on it.

Routing is pluggable through `RoutingProvider`:
  * `StraightLineRouter` (default): a straight line pickup -> drop. No network
    call. Good enough for development and as a fallback; it is NOT a road route.
  * `OsrmRouter`: real road geometry from an OSRM server.
  * Or the client sends its own `path` and no provider is called at all.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

import httpx

from app.core.config import RiskThresholds, Settings
from app.core.errors import ExternalServiceError, NightRiderError, ValidationFailedError
from app.schemas.route import RouteRiskOut, RouteSegment, RouteSummary, RouteWorst
from app.services import risk_engine as engine
from app.services.risk_service import assessment_to_schema, inputs_from_weather
from app.services.weather_service import HourlyWeather, WeatherProvider
from app.utils.geo import (
    LatLon,
    distance_to_polyline_m,
    grid_cell,
    haversine_m,
    midpoint,
    polyline_length_m,
    split_polyline,
)

logger = logging.getLogger(__name__)

# A rider report near a segment raises its score to at least this value.
REPORT_SEVERITY_FLOOR = {1: 35, 2: 55, 3: 75}


@dataclass
class RouteGeometry:
    points: list[LatLon]
    distance_m: float
    provider: str


@dataclass
class NearbyReport:
    """Minimal view of a hazard report, so this module does not need the DB."""

    id: uuid.UUID
    type: str
    severity: int
    lat: float
    lon: float
    # Optional extras (added for the routing feature; defaults keep old callers working).
    expires_at: datetime | None = None
    note: str | None = None
    created_at: datetime | None = None


class RoutingProvider(Protocol):
    name: str

    async def get_route(self, start: LatLon, end: LatLon) -> RouteGeometry: ...


class StraightLineRouter:
    name = "straight-line"

    async def get_route(self, start: LatLon, end: LatLon) -> RouteGeometry:
        return RouteGeometry([start, end], haversine_m(start, end), self.name)


class OsrmRouter:
    """Legacy single-route adapter used by POST /route/risk when ROUTING_PROVIDER=osrm.

    It now delegates the HTTP call and parsing to `routing_provider.OsrmRoutingProvider`
    (one OSRM client in the codebase), and keeps its old contract: first route only,
    and every failure surfaces as ExternalServiceError (HTTP 503) as before.
    """

    name = "osrm"

    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        from app.services.routing_provider import OsrmRoutingProvider

        self.profile = settings.osrm_profile
        self._provider = OsrmRoutingProvider(settings, client)

    async def get_route(self, start: LatLon, end: LatLon) -> RouteGeometry:
        try:
            routes = await self._provider.get_routes(start, end, alternatives=False, profile=self.profile)
        except NightRiderError as exc:
            raise ExternalServiceError(f"Routing provider failed: {exc.detail}") from exc
        route = routes[0]
        return RouteGeometry(route.points, route.distance_m, self.name)


def make_router(settings: Settings, client: httpx.AsyncClient) -> RoutingProvider:
    if settings.routing_provider == "osrm":
        return OsrmRouter(settings, client)
    return StraightLineRouter()


def find_hour(hours: list[HourlyWeather], at: datetime) -> HourlyWeather | None:
    """The forecast hour that contains `at` (floor to the hour), or None."""
    target = at.replace(minute=0, second=0, microsecond=0)
    for h in hours:
        if h.time == target:
            return h
    return None


def _pick_hour(hours: list[HourlyWeather], at: datetime) -> HourlyWeather:
    hw = find_hour(hours, at)
    if hw is None:
        target = at.replace(minute=0, second=0, microsecond=0)
        raise ValidationFailedError(f"No forecast available for {target.isoformat()}")
    return hw


@dataclass
class Terrain:
    elevation_m: float | None  # mean of the two ends
    grade_pct: float | None  # (end - start) / horizontal length * 100
    hill: bool
    hill_reason: str | None  # "manual", "elevation", "slope" or None


def segment_terrain(
    e0: float | None, e1: float | None, length_m: float, hill_mode: bool | None, t: RiskThresholds
) -> Terrain:
    """Elevation, slope and hill mode for one segment (shared by every route endpoint)."""
    seg_elev = (e0 + e1) / 2 if e0 is not None and e1 is not None else (e0 if e0 is not None else e1)
    grade = (e1 - e0) / length_m * 100 if e0 is not None and e1 is not None and length_m > 0 else None
    probe = engine.RiskInputs(elevation_m=seg_elev, grade_pct=grade, hill_mode=hill_mode)
    reason = engine.hill_reason(probe, t)
    return Terrain(seg_elev, grade, reason is not None, reason)


def reports_near(piece: list[LatLon], reports: list[NearbyReport], radius_m: float) -> list[NearbyReport]:
    return [r for r in reports if distance_to_polyline_m((r.lat, r.lon), piece) <= radius_m]


def score_segment(
    hw: HourlyWeather,
    terrain: Terrain,
    near: list[NearbyReport],
    riding_speed_kmh: float | None,
    t: RiskThresholds,
) -> tuple[engine.RiskAssessment, int]:
    """Run the existing risk engine for one segment, then apply rider-report floors.

    Returns the weather assessment and the final score (>= weather score).
    """
    inputs = inputs_from_weather(
        hw,
        elevation_m=terrain.elevation_m,
        grade_pct=round(terrain.grade_pct, 1) if terrain.grade_pct is not None else None,
        hill_mode=terrain.hill,
        closure_reported=any(r.type == "closure" for r in near),
        riding_speed_kmh=riding_speed_kmh,
    )
    a = engine.assess(inputs, t, valid_hour=hw.time)
    final = max([a.ride_risk] + [report_floor(r) for r in near])
    if near:
        a.reasons.append("Rider reports nearby: " + ", ".join(sorted({r.type for r in near})))
    return a, final


def report_floor(r: NearbyReport) -> int:
    return REPORT_SEVERITY_FLOOR.get(r.severity, 55)


class RouteService:
    def __init__(self, weather: WeatherProvider, settings: Settings) -> None:
        self.weather = weather
        self.settings = settings

    async def score(
        self,
        geometry: RouteGeometry,
        depart_at: datetime,
        riding_speed_kmh: float,
        hill_mode: bool | None,
        reports: list[NearbyReport],
    ) -> RouteRiskOut:
        s = self.settings
        t = s.risk
        pieces = split_polyline(geometry.points, s.segment_length_km * 1000)
        if len(pieces) > 300:
            raise ValidationFailedError("Route is too long (max 300 km).")

        # Elevation at every piece boundary (start of each piece + end of the last).
        boundaries = [p[0] for p in pieces] + [pieces[-1][-1]]
        try:
            elev: list[float | None] = list(await self.weather.get_elevations(boundaries))
        except ExternalServiceError as exc:
            logger.warning("Elevation unavailable, scoring without slope: %s", exc.detail)
            elev = [None] * len(boundaries)

        # Weather once per ~5 km grid cell.
        mids = [midpoint(p) for p in pieces]
        cells = [grid_cell(*m) for m in mids]
        unique_cells = list(dict.fromkeys(cells))
        weather_by_cell = dict(zip(unique_cells, await self.weather.get_hourly(unique_cells), strict=True))

        segments: list[RouteSegment] = []
        km = 0.0
        clock = depart_at
        for idx, piece in enumerate(pieces):
            length_m = polyline_length_m(piece)
            e0, e1 = elev[idx], elev[idx + 1]
            # Legacy contract: elevation/grade only when both ends are known.
            if e0 is None or e1 is None:
                e0 = e1 = None
            terrain = segment_terrain(e0, e1, length_m, hill_mode, t)
            seg_elev, grade, auto_hill = terrain.elevation_m, terrain.grade_pct, terrain.hill
            travel_kmh = s.hill_speed_kmh if auto_hill else s.plains_speed_kmh
            eta = clock + timedelta(hours=(length_m / 1000) / 2 / travel_kmh)  # middle of the piece

            near = reports_near(piece, reports, s.hazard_segment_radius_m)
            hw = _pick_hour(weather_by_cell[cells[idx]], eta)
            a, final = score_segment(hw, terrain, near, riding_speed_kmh, t)

            segments.append(
                RouteSegment(
                    index=idx,
                    km_start=round(km, 2),
                    km_end=round(km + length_m / 1000, 2),
                    coords=[(round(lat, 6), round(lon, 6)) for lat, lon in piece],
                    eta=eta,
                    elevation_m=round(seg_elev) if seg_elev is not None else None,
                    grade_pct=round(grade, 1) if grade is not None else None,
                    hill_mode=auto_hill,
                    risk=assessment_to_schema(a),
                    hazard_ids=[r.id for r in near],
                    ride_risk=final,
                    level=engine.level_for(final, t).value,
                )
            )
            km += length_m / 1000
            clock += timedelta(hours=(length_m / 1000) / travel_kmh)

        return RouteRiskOut(
            provider=geometry.provider,
            distance_km=round(km, 2),
            duration_min=round((clock - depart_at).total_seconds() / 60, 1),
            hill_mode=any(seg.hill_mode for seg in segments),
            segments=segments,
            summary=summarise(segments),
        )


def summarise(segments: list[RouteSegment]) -> RouteSummary:
    totals = {"green": 0.0, "amber": 0.0, "red": 0.0}
    for seg in segments:
        totals[seg.level] += seg.km_end - seg.km_start
    worst_seg = max(segments, key=lambda s: s.ride_risk) if segments else None
    worst = (
        RouteWorst(
            segment_index=worst_seg.index,
            km_start=worst_seg.km_start,
            ride_risk=worst_seg.ride_risk,
            dominant=worst_seg.risk.dominant,
        )
        if worst_seg
        else None
    )
    if totals["red"] > 0 and worst:
        text = (
            f"{totals['red']:.1f} km red. Worst near km {worst.km_start:.0f}: "
            f"{engine.HAZARD_PHRASES.get(worst.dominant, worst.dominant)}."
        )
    elif totals["amber"] > 0:
        text = f"{totals['amber']:.1f} km amber. Ride carefully."
    else:
        text = "Route looks clear for now."
    return RouteSummary(
        green_km=round(totals["green"], 2),
        amber_km=round(totals["amber"], 2),
        red_km=round(totals["red"], 2),
        worst=worst,
        text=text,
    )
