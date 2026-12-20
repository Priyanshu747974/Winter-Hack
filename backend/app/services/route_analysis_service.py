"""Risk-aware routing: road routes -> 1 km segments -> weather, elevation,
hill mode, five risks, rider reports -> route comparison.

This is orchestration only. The actual work is done by existing modules:
  * routing_provider.OsrmRoutingProvider  road routes (OSRM)
  * segmentation.segment_route            1 km pieces (reuses geo.split_polyline)
  * WeatherProvider (weather_service)     Open-Meteo, ~5 km grid cache
  * elevation_service.ElevationService    cached elevation
  * route_service.segment_terrain /
    route_service.score_segment           hill mode + existing risk engine +
                                          rider-report floors (same code as /route/risk)
  * hazard_service.reports_along          active reports (expired ones excluded)
  * route_ranking                         safest-route ranking
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.config import Settings
from app.core.errors import ExternalServiceError, OutOfCoverageError, ValidationFailedError
from app.schemas.common import Coordinates
from app.schemas.routing import (
    AnalysedRoute,
    DataQuality,
    GeneratedRoute,
    HillModeOption,
    LineString,
    ProviderMeta,
    Recommendation,
    RouteAnalysisOut,
    RouteGenerateOut,
    RoutePlanRequest,
    RouteRiskSummaryOut,
    RouteSegmentOut,
    RouteStepOut,
    SegmentElevation,
    SegmentHazardReport,
    SegmentHillMode,
    SegmentRisk,
    SegmentWeather,
    WaypointOut,
    hill_mode_to_flag,
)
from app.services import risk_engine as engine
from app.services import route_ranking as ranking
from app.services.elevation_service import ElevationService
from app.services.risk_service import assessment_to_schema
from app.services.route_service import (
    NearbyReport,
    find_hour,
    report_floor,
    score_segment,
    segment_terrain,
)
from app.services.routing_provider import RoadRoute, RoadRoutingProvider
from app.services.segmentation import PlannedSegment, segment_route
from app.services.weather_service import HourlyWeather, WeatherProvider
from app.utils.geo import (
    LatLon,
    distance_to_polyline_m,
    grid_cell,
    haversine_m,
    in_bbox,
    midpoint,
    to_geojson_linestring,
)

logger = logging.getLogger(__name__)

LEVEL_CLASS = {"green": "low", "amber": "moderate", "red": "high"}
LEVEL_COLOR = {"green": "#22c55e", "amber": "#f59e0b", "red": "#ef4444"}
UNKNOWN_COLOR = "#9ca3af"
CORE_WEATHER_FIELDS = {
    "visibility_m": "visibility",
    "temp_c": "temperature",
    "humidity_pct": "humidity",
    "wind_kmh": "wind speed",
    "pm25": "PM2.5",
}
DISCLAIMER = (
    "Risk scores are estimates from weather forecasts, terrain data and rider reports, using first-version "
    "thresholds that are not scientifically validated for riders. "
    "A low score is not a guarantee that a route is safe. "
    "Always follow local conditions, police and traffic advisories."
)

ReportsLoader = Callable[[list[LatLon]], list[NearbyReport]]


def _c(p: LatLon) -> Coordinates:
    return Coordinates(lat=round(p[0], 6), lon=round(p[1], 6))


def _status(values: list[str]) -> str:
    if not values or all(v == "ok" for v in values):
        return "ok"
    if all(v == "unavailable" for v in values):
        return "unavailable"
    return "partial"


@dataclass
class _Prepared:
    route: RoadRoute
    route_id: str
    segments: list[PlannedSegment]


class RouteAnalysisService:
    def __init__(
        self,
        router: RoadRoutingProvider,
        weather: WeatherProvider,
        elevation: ElevationService,
        settings: Settings,
    ) -> None:
        self.router = router
        self.weather = weather
        self.elevation = elevation
        self.settings = settings
        self.tz = ZoneInfo(settings.timezone)

    # ------------------------------------------------------------------ #
    # Validation
    # ------------------------------------------------------------------ #
    def departure(self, req: RoutePlanRequest, now: datetime | None = None) -> datetime:
        now = now or datetime.now(UTC)
        dep = req.departure_time or now
        if dep < now - timedelta(hours=self.settings.max_departure_past_h):
            raise ValidationFailedError(
                f"departure_time is more than {self.settings.max_departure_past_h} h in the past."
            )
        if dep > now + timedelta(hours=self.settings.max_departure_ahead_h):
            raise ValidationFailedError(
                f"departure_time is more than {self.settings.max_departure_ahead_h} h ahead; "
                "the weather forecast is not reliable that far."
            )
        return dep.astimezone(self.tz)

    def profile(self, req: RoutePlanRequest) -> str:
        p = req.profile or self.settings.osrm_profile
        if p not in self.settings.osrm_allowed_profiles:
            allowed = ", ".join(self.settings.osrm_allowed_profiles)
            raise ValidationFailedError(f"Routing profile '{p}' is not supported. Allowed: {allowed}")
        return p

    def check_points(self, start: LatLon, end: LatLon) -> None:
        bbox = self.settings.routing_coverage_bbox
        for label, p in (("pickup", start), ("drop", end)):
            if not in_bbox(p, bbox):
                raise OutOfCoverageError(f"{label} ({p[0]:.4f}, {p[1]:.4f}) is outside the supported area.")
        if haversine_m(start, end) / 1000 > self.settings.max_route_km:
            raise ValidationFailedError(
                f"pickup and drop are more than {self.settings.max_route_km:.0f} km apart (straight line)."
            )

    def check_routes(self, routes: list[RoadRoute]) -> None:
        s = self.settings
        for wp in routes[0].waypoints if routes else []:
            if wp.snap_distance_m is not None and wp.snap_distance_m > s.max_waypoint_snap_m:
                raise OutOfCoverageError(
                    f"A point is {wp.snap_distance_m:.0f} m from the nearest routable road "
                    f"(limit {s.max_waypoint_snap_m:.0f} m)."
                )
        for r in routes:
            if r.distance_m / 1000 > s.max_route_km:
                raise ValidationFailedError(
                    f"Route is {r.distance_m / 1000:.0f} km long; the limit is {s.max_route_km:.0f} km."
                )
            if len(r.points) > s.max_route_points:
                raise ValidationFailedError("Route geometry is too detailed to analyse.")

    # ------------------------------------------------------------------ #
    # Generation
    # ------------------------------------------------------------------ #
    async def fetch_routes(self, req: RoutePlanRequest) -> tuple[list[RoadRoute], str]:
        start, end = (req.pickup.lat, req.pickup.lon), (req.drop.lat, req.drop.lon)
        self.check_points(start, end)
        profile = self.profile(req)
        routes = await self.router.get_routes(start, end, alternatives=req.alternatives, profile=profile)
        self.check_routes(routes)
        return routes, profile

    def _generated(self, r: RoadRoute, route_id: str, req: RoutePlanRequest) -> dict:
        return dict(
            route_id=route_id,
            provider_index=r.index,
            summary=r.summary,
            distance_m=round(r.distance_m, 1),
            distance_km=round(r.distance_m / 1000, 2),
            duration_s=round(r.duration_s * self.settings.route_duration_factor, 1),
            duration_min=round(r.duration_s * self.settings.route_duration_factor / 60, 1),
            start=req.pickup,
            destination=req.drop,
            geometry=LineString(**to_geojson_linestring(r.points)),
            steps=[
                RouteStepOut(
                    instruction=s.instruction,
                    maneuver=s.maneuver,
                    modifier=s.modifier,
                    road_name=s.name,
                    distance_m=round(s.distance_m, 1),
                    duration_s=round(s.duration_s, 1),
                    location=_c(s.location),
                )
                for s in r.steps
            ],
            waypoints=[
                WaypointOut(
                    name=w.name,
                    location=_c(w.location),
                    snap_distance_m=round(w.snap_distance_m, 1) if w.snap_distance_m is not None else None,
                )
                for w in r.waypoints
            ],
        )

    def _provider_meta(self, routes: list[RoadRoute], profile: str, req: RoutePlanRequest) -> ProviderMeta:
        return ProviderMeta(
            name=self.router.name,
            profile=profile,
            alternatives_requested=req.alternatives,
            routes_returned=len(routes),
        )

    async def generate(self, req: RoutePlanRequest) -> RouteGenerateOut:
        routes, profile = await self.fetch_routes(req)
        return RouteGenerateOut(
            request_id=uuid.uuid4(),
            generated_at=datetime.now(self.tz),
            pickup=req.pickup,
            drop=req.drop,
            provider=self._provider_meta(routes, profile, req),
            routes=[GeneratedRoute(**self._generated(r, f"route-{i}", req)) for i, r in enumerate(routes)],
        )

    # ------------------------------------------------------------------ #
    # Analysis
    # ------------------------------------------------------------------ #
    async def analyse(self, req: RoutePlanRequest, load_reports: ReportsLoader) -> RouteAnalysisOut:
        s, t = self.settings, self.settings.risk
        depart = self.departure(req)
        routes, profile = await self.fetch_routes(req)
        hill_flag = hill_mode_to_flag(req.hill_mode)
        notes: list[str] = [
            "Weather comes from a forecast grid of about 5 km: segments in the same grid cell share one "
            "forecast. It is not measured separately for each 1 km segment.",
            "Each segment uses the forecast hour in which the rider is expected to reach its middle "
            "(departure time + OSRM travel time"
            + (f" x {s.route_duration_factor}" if s.route_duration_factor != 1.0 else "")
            + ").",
        ]
        for label, wp in zip(("Pickup", "Drop"), routes[0].waypoints if routes else [], strict=False):
            if wp.snap_distance_m is not None and wp.snap_distance_m > 300.0:
                notes.append(
                    f"{label} was snapped {wp.snap_distance_m:.0f} m to the nearest routable road."
                )

        prepared: list[_Prepared] = []
        for i, r in enumerate(routes):
            try:
                segs = segment_route(
                    r.points,
                    r.duration_s,
                    piece_m=s.segment_length_km * 1000,
                    given_vertex_times=r.vertex_times_s,
                    duration_factor=s.route_duration_factor,
                )
            except ValueError as exc:
                raise ValidationFailedError(f"Route could not be segmented: {exc}") from exc
            prepared.append(_Prepared(r, f"route-{i}", segs))

        # ---- weather: one batched call for every grid cell on every route ----
        cells_by_seg = {
            (p.route_id, sg.index): grid_cell(*midpoint(sg.points)) for p in prepared for sg in p.segments
        }
        unique_cells = list(dict.fromkeys(cells_by_seg.values()))
        weather_by_cell: dict[LatLon, list[HourlyWeather]] = {}
        weather_error: str | None = None
        try:
            fetched = await self.weather.get_hourly(unique_cells)
            weather_by_cell = dict(zip(unique_cells, fetched, strict=True))
        except ExternalServiceError as exc:
            weather_error = exc.detail
            notes.append(f"Weather provider unavailable ({exc.detail}); weather risks are not assessed.")

        # ---- elevation: one batched, cached call for all segment ends ----
        boundary_pts: list[LatLon] = []
        for p in prepared:
            boundary_pts += [sg.points[0] for sg in p.segments] + [p.segments[-1].points[-1]]
        uniq_pts = list(dict.fromkeys(boundary_pts))
        elev_values, elev_error = await self.elevation.get(uniq_pts)
        elev_by_pt = dict(zip(uniq_pts, elev_values, strict=True))
        if elev_error:
            notes.append(f"Elevation unavailable ({elev_error}); slope-based hill mode could not be checked.")
        else:
            notes.append(
                f"Elevation from {self.elevation.provider_name}; slope = rise / horizontal distance."
            )

        # ---- hazard reports: active only, inside the routes' bounding box ----
        all_pts = [pt for p in prepared for pt in p.route.points]
        now_utc = datetime.now(UTC)
        reports = [r for r in load_reports(all_pts) if r.expires_at is None or r.expires_at > now_utc]

        analysed: list[tuple[_Prepared, list[RouteSegmentOut], ranking.RouteStats]] = []
        for p in prepared:
            seg_outs: list[RouteSegmentOut] = []
            results: list[ranking.SegmentResult] = []
            for sg in p.segments:
                e0 = elev_by_pt.get(sg.points[0])
                e1 = elev_by_pt.get(sg.points[-1])
                out = self._segment(
                    p,
                    sg,
                    depart,
                    e0,
                    e1,
                    hill_flag,
                    req,
                    reports,
                    cells_by_seg[(p.route_id, sg.index)],
                    weather_by_cell,
                    weather_error,
                    t,
                )
                seg_outs.append(out)
                results.append(
                    ranking.SegmentResult(
                        distance_m=sg.length_m,
                        overall_risk=out.risk.overall_risk,
                        level=out.risk.level.value if out.risk.level else None,
                        main_hazard=out.risk.main_hazard,
                        closure=out.closure,
                        hill=out.hill_mode.active,
                        weather_assessed=out.weather.status != "unavailable",
                    )
                )
            stats = ranking.summarise_route(
                p.route_id, p.route.distance_m, p.route.duration_s * s.route_duration_factor, results
            )
            analysed.append((p, seg_outs, stats))

        ranked = ranking.rank_routes([a[2] for a in analysed])
        recommended_id, explanation = ranking.explain(ranked)
        rank_of = {st.route_id: i + 1 for i, st in enumerate(ranked)}

        route_outs = []
        for p, seg_outs, st in analysed:
            route_outs.append(
                AnalysedRoute(
                    **self._generated(p.route, p.route_id, req),
                    rank=rank_of[p.route_id],
                    recommended=p.route_id == recommended_id,
                    excluded=st.excluded,
                    exclusion_reason=(
                        f"Crosses {st.closures} segment(s) with an active road-closure report"
                        if st.excluded
                        else None
                    ),
                    risk_summary=self._summary(st, t),
                    segments=seg_outs,
                )
            )
        route_outs.sort(key=lambda r: r.rank)

        all_segs = [sg for r in route_outs for sg in r.segments]
        w_status = _status([sg.weather.status for sg in all_segs])
        e_status = _status([sg.elevation.status for sg in all_segs])
        if len(routes) == 1 and req.alternatives:
            notes.append("The routing engine returned only one route; no alternatives to compare.")
        if any(sg.weather.us_aqi is None for sg in all_segs):
            notes.append(
                "AQI is informational and only shown where Open-Meteo provides it; air risk uses PM2.5."
            )
        quality = DataQuality(
            status=_status([w_status, e_status]),
            weather=w_status,
            elevation=e_status,
            hazards="ok",
            weather_resolution_km=5.0,
            notes=notes,
        )
        logger.info(
            "route analysis: %d route(s), %d segment(s), %d weather cell(s), recommended=%s",
            len(routes),
            len(all_segs),
            len(unique_cells),
            recommended_id,
        )
        return RouteAnalysisOut(
            request_id=uuid.uuid4(),
            generated_at=datetime.now(self.tz),
            departure_time=depart,
            pickup=req.pickup,
            drop=req.drop,
            hill_mode=req.hill_mode,
            provider=self._provider_meta(routes, profile, req),
            recommended_route_id=recommended_id,
            recommendation=Recommendation(
                route_id=recommended_id, explanation=explanation, ranking_rules=ranking.RANKING_RULES
            ),
            routes=route_outs,
            data_quality=quality,
            disclaimer=DISCLAIMER,
        )

    # ------------------------------------------------------------------ #
    def _segment(
        self,
        p: _Prepared,
        sg: PlannedSegment,
        depart: datetime,
        e0: float | None,
        e1: float | None,
        hill_flag: bool | None,
        req: RoutePlanRequest,
        reports: list[NearbyReport],
        cell: LatLon,
        weather_by_cell: dict[LatLon, list[HourlyWeather]],
        weather_error: str | None,
        t: engine.RiskThresholds,
    ) -> RouteSegmentOut:
        s = self.settings
        terrain = segment_terrain(e0, e1, sg.length_m, hill_flag, t)
        if e0 is not None and e1 is not None:
            elev_status = "ok"
        elif terrain.elevation_m is not None:
            elev_status = "partial"
        else:
            elev_status = "unavailable"
        if req.hill_mode == HillModeOption.on:
            hill_source = "manual"
        elif req.hill_mode == HillModeOption.off:
            hill_source = "manual-off"
        elif terrain.hill_reason:
            hill_source = terrain.hill_reason
        elif elev_status == "unavailable":
            hill_source = "unknown"
        else:
            hill_source = "off"

        eta_start = depart + timedelta(seconds=round(sg.t_start_s))
        eta_mid = depart + timedelta(seconds=round(sg.t_mid_s))
        eta_end = depart + timedelta(seconds=round(sg.t_end_s))

        near: list[tuple[NearbyReport, float]] = []
        for r in reports:
            d = distance_to_polyline_m((r.lat, r.lon), sg.points)
            if d <= s.hazard_segment_radius_m:
                near.append((r, d))
        near_reports = [r for r, _ in near]
        closure = any(r.type == "closure" for r in near_reports)

        hw = find_hour(weather_by_cell[cell], eta_mid) if cell in weather_by_cell else None
        if hw is None:
            reason = weather_error or "no forecast for the hour the rider reaches this segment"
            weather = SegmentWeather(status="unavailable", grid_cell=_c(cell), missing=["all"])
            floors = [report_floor(r) for r in near_reports] + ([100] if closure else [])
            overall = max(floors) if floors else None
            lvl = engine.level_for(overall, t).value if overall is not None else None
            risk = SegmentRisk(
                status="partial" if overall is not None else "unavailable",
                snow=100 if closure else None,
                overall_risk=overall,
                level=lvl,
                classification=LEVEL_CLASS[lvl] if lvl else None,
                color=LEVEL_COLOR[lvl] if lvl else UNKNOWN_COLOR,
                main_hazard=("snow" if closure else "rider_report") if overall is not None else None,
                reasons=[f"Weather not assessed: {reason}"]
                + (
                    ["Rider reports nearby: " + ", ".join(sorted({r.type for r in near_reports}))]
                    if near_reports
                    else []
                ),
            )
        else:
            missing = [label for f, label in CORE_WEATHER_FIELDS.items() if getattr(hw, f) is None]
            weather = SegmentWeather(
                status="partial" if missing else "ok",
                valid_hour=hw.time,
                grid_cell=_c(cell),
                temp_c=hw.temp_c,
                apparent_temp_c=hw.apparent_temp_c,
                humidity_pct=hw.humidity_pct,
                visibility_m=hw.visibility_m,
                wind_kmh=hw.wind_kmh,
                precip_mm=hw.precip_mm,
                snowfall_cm=hw.snowfall_cm,
                pm25=hw.pm25,
                us_aqi=hw.us_aqi,
                missing=missing,
            )
            a, final = score_segment(hw, terrain, near_reports, req.riding_speed_kmh, t)
            lvl = engine.level_for(final, t).value
            reasons = list(a.reasons)
            if missing:
                reasons.append("Not scored (missing data): " + ", ".join(missing))
            risk = SegmentRisk(
                status="partial" if missing else "ok",
                fog=a.scores["fog"],
                chill=a.scores["chill"],
                ice=a.scores["ice"],
                snow=a.scores["snow"],
                air=a.scores["air"],
                weather_risk=a.ride_risk,
                overall_risk=final,
                level=lvl,
                classification=LEVEL_CLASS[lvl],
                color=LEVEL_COLOR[lvl],
                main_hazard="rider_report" if final > a.ride_risk else a.dominant,
                reasons=reasons,
                feels_like_riding_c=a.feels_like_riding_c,
                detail=assessment_to_schema(a),
            )

        mountain = terrain.hill and (
            closure or (risk.ice or 0) >= t.levels.amber_from or (risk.snow or 0) >= t.levels.amber_from
        )
        return RouteSegmentOut(
            segment_id=f"{p.route_id}-seg-{sg.index:03d}",
            route_id=p.route_id,
            index=sg.index,
            start=_c(sg.points[0]),
            end=_c(sg.points[-1]),
            geometry=LineString(**to_geojson_linestring(sg.points)),
            distance_m=round(sg.length_m, 1),
            start_offset_m=round(sg.start_offset_m, 1),
            cumulative_distance_m=round(sg.end_offset_m, 1),
            duration_s=round(sg.duration_s, 1),
            eta_start=eta_start,
            eta_end=eta_end,
            elevation=SegmentElevation(
                status=elev_status,
                start_m=round(e0, 1) if e0 is not None else None,
                end_m=round(e1, 1) if e1 is not None else None,
                mean_m=round(terrain.elevation_m, 1) if terrain.elevation_m is not None else None,
                slope_pct=round(terrain.grade_pct, 1) if terrain.grade_pct is not None else None,
            ),
            hill_mode=SegmentHillMode(active=terrain.hill, source=hill_source, mountain_hazard=mountain),
            weather=weather,
            risk=risk,
            hazard_reports=[
                SegmentHazardReport(
                    id=r.id,
                    type=r.type,
                    severity=r.severity,
                    note=r.note,
                    distance_m=round(d, 1),
                    min_risk=100 if r.type == "closure" else report_floor(r),
                    expires_at=r.expires_at,
                )
                for r, d in sorted(near, key=lambda x: x[1])
            ],
            closure=closure,
        )

    @staticmethod
    def _summary(st: ranking.RouteStats, t: engine.RiskThresholds) -> RouteRiskSummaryOut:
        level = engine.level_for(st.max_risk, t).value if st.max_risk is not None else None
        if st.max_risk is None:
            text = "Risk could not be assessed (weather unavailable)."
        elif st.excluded:
            text = f"Crosses {st.closures} segment(s) with an active road-closure report."
        elif st.high:
            hz = ranking.HAZARD_WORDS.get(st.main_hazard or "", st.main_hazard or "")
            text = f"{st.high} high-risk segment(s), {st.high_m / 1000:.1f} km; worst: {hz} ({st.max_risk})."
        elif st.moderate:
            text = f"{st.moderate} moderate-risk segment(s), {st.moderate_m / 1000:.1f} km. Ride carefully."
        else:
            text = "All assessed segments are low risk for now."
        return RouteRiskSummaryOut(
            overall_risk=st.max_risk,
            level=level,
            main_hazard=st.main_hazard,
            max_segment_risk=st.max_risk,
            avg_segment_risk=st.avg_risk,
            green_segments=st.green,
            moderate_segments=st.moderate,
            high_segments=st.high,
            unassessed_segments=st.unassessed,
            high_risk_distance_m=round(st.high_m, 1),
            moderate_risk_distance_m=round(st.moderate_m, 1),
            exposure_score=round(st.exposure, 1),
            closure_conflicts=st.closures,
            hill_segments=st.hill_segments,
            text=text,
        )
