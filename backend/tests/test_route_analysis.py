"""Route analysis service with fake providers (no network, no database):
weather at ETA, elevation, hill mode, five risks, rider reports, failures."""

import uuid
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from pydantic import ValidationError

from app.core.config import get_settings
from app.core.errors import ExternalServiceError, NoRouteError, OutOfCoverageError, ValidationFailedError
from app.schemas.routing import RouteAnalysisOut, RoutePlanRequest
from app.services.elevation_service import ElevationCache, ElevationService
from app.services.route_analysis_service import RouteAnalysisService
from app.services.route_service import NearbyReport
from tests.conftest import FakeWeather
from tests.routing_fakes import (
    KUFRI,
    NOIDA_A,
    NOIDA_B,
    SHIMLA,
    FakeElevation,
    FakeRoadRouter,
    densify,
    noida_paths,
    shimla_paths,
)

IST = ZoneInfo("Asia/Kolkata")
S = get_settings()


def at(hour: int, days: int = 1) -> datetime:
    return (datetime.now(IST) + timedelta(days=days)).replace(hour=hour, minute=0, second=0, microsecond=0)


def req(a, b, when, **kw):
    return RoutePlanRequest(
        pickup={"lat": a[0], "lon": a[1]}, drop={"lat": b[0], "lon": b[1]}, departure_time=when, **kw
    )


def service(paths=None, weather=None, elevation=None, router=None):
    return RouteAnalysisService(
        router or FakeRoadRouter(paths),
        weather or FakeWeather(),
        ElevationService(elevation or FakeElevation(), ElevationCache(3600, 10000), "fake"),
        S,
    )


def no_reports(_pts):
    return []


def report(lat, lon, type_="vehicle", severity=2, expires_in_min=30):
    return NearbyReport(
        uuid.uuid4(),
        type_,
        severity,
        lat,
        lon,
        expires_at=datetime.now(UTC) + timedelta(minutes=expires_in_min),
        note="test",
    )


# ------------------------------------------------------------------ basics -- #
async def test_shimla_night_all_segments_scored_with_five_risks():
    out = await service(shimla_paths()).analyse(req(SHIMLA, KUFRI, at(2)), no_reports)
    RouteAnalysisOut.model_validate(out.model_dump())  # schema round-trip
    assert len(out.routes) == 2 and out.recommended_route_id is not None
    for r in out.routes:
        assert r.segments and r.geometry.coordinates[0] == pytest.approx([SHIMLA[1], SHIMLA[0]])  # [lon, lat]
        for s in r.segments:
            rk = s.risk
            five = [rk.fog, rk.chill, rk.ice, rk.snow, rk.air]
            assert all(0 <= x <= 100 for x in five)
            assert rk.overall_risk == max(five)  # no reports here
            assert rk.level.value == "red" and rk.classification == "high"
            assert s.hill_mode.active and s.hill_mode.source == "elevation"
            assert s.weather.status == "ok" and s.elevation.status == "ok"
    assert out.data_quality.status == "ok"
    assert any("5 km" in n for n in out.data_quality.notes)


async def test_noida_daytime_is_green():
    out = await service(noida_paths()).analyse(req(NOIDA_A, NOIDA_B, at(13)), no_reports)
    segs = [s for r in out.routes for s in r.segments]
    assert all(s.risk.level.value == "green" for s in segs)
    assert all(not s.hill_mode.active and s.hill_mode.source == "off" for s in segs)
    # with equal risk the faster/shorter route wins as a tie-breaker
    assert out.recommended_route_id == "route-0"


async def test_segment_fields_and_etas():
    out = await service(noida_paths()).analyse(req(NOIDA_A, NOIDA_B, at(13)), no_reports)
    r = out.routes[0]
    assert r.segments[0].segment_id == f"{r.route_id}-seg-000"
    assert r.segments[0].eta_start == at(13)
    prev_end = 0.0
    for s in r.segments:
        assert s.start_offset_m == pytest.approx(prev_end, abs=0.2)
        assert s.cumulative_distance_m >= s.start_offset_m
        assert s.eta_end >= s.eta_start
        assert s.geometry.coordinates[0] == [s.start.lon, s.start.lat]
        prev_end = s.cumulative_distance_m
    assert prev_end == pytest.approx(r.distance_m, rel=0.01)


async def test_weather_uses_the_hour_the_rider_reaches_the_segment():
    out = await service(noida_paths()).analyse(
        req(NOIDA_A, NOIDA_B, at(23) + timedelta(minutes=50)), no_reports
    )
    segs = out.routes[0].segments
    hours = {s.weather.valid_hour for s in segs}
    assert len(hours) == 2  # the ride crosses midnight
    first, last = segs[0], segs[-1]
    assert first.weather.valid_hour.hour == 23 and last.weather.valid_hour.hour == 0
    assert last.risk.fog >= 70  # Noida dense fog after midnight


async def test_weather_is_batched_once_for_all_routes():
    w = FakeWeather()
    await service(noida_paths(), weather=w).analyse(req(NOIDA_A, NOIDA_B, at(13)), no_reports)
    assert w.calls == 1


# --------------------------------------------------------------- hill mode -- #
async def test_hill_mode_from_slope_on_low_ground():
    steep = FakeElevation(lambda lat, lon: 200.0 + (lon - 77.30) * 100000 * 0.08)  # ~8 % climb eastwards
    out = await service([densify([NOIDA_A, NOIDA_B])], elevation=steep).analyse(
        req(NOIDA_A, NOIDA_B, at(13), alternatives=False), no_reports
    )
    s = out.routes[0].segments[0]
    assert s.elevation.slope_pct > 6 and s.hill_mode.active and s.hill_mode.source == "slope"


async def test_hill_mode_manual_on_and_off():
    on = await service([densify([NOIDA_A, NOIDA_B])]).analyse(
        req(NOIDA_A, NOIDA_B, at(2), hill_mode="on"), no_reports
    )
    assert all(s.hill_mode.active and s.hill_mode.source == "manual" for s in on.routes[0].segments)
    off = await service(shimla_paths()).analyse(req(SHIMLA, KUFRI, at(2), hill_mode=False), no_reports)
    assert all(not s.hill_mode.active and s.hill_mode.source == "manual-off" for s in off.routes[0].segments)
    # forced-off hill mode removes the slope bonus from black ice
    hill = await service(shimla_paths()).analyse(req(SHIMLA, KUFRI, at(2)), no_reports)
    assert hill.routes[0].segments[0].risk.ice > off.routes[0].segments[0].risk.ice


async def test_missing_elevation_is_explicit():
    out = await service(
        shimla_paths(), elevation=FakeElevation(error=ExternalServiceError("dem down"))
    ).analyse(req(SHIMLA, KUFRI, at(2)), no_reports)
    s = out.routes[0].segments[0]
    assert s.elevation.status == "unavailable" and s.elevation.mean_m is None
    assert s.hill_mode.source == "unknown"
    assert out.data_quality.elevation == "unavailable"
    assert any("Elevation unavailable" in n for n in out.data_quality.notes)


async def test_mountain_hazard_highlight():
    out = await service(shimla_paths()).analyse(req(SHIMLA, KUFRI, at(2)), no_reports)
    assert all(s.hill_mode.mountain_hazard for s in out.routes[0].segments)  # hill + ice >= 35


# ------------------------------------------------------------ rider reports -- #
@pytest.mark.parametrize(("severity", "floor"), [(1, 35), (2, 55), (3, 75)])
async def test_report_severity_floor(severity, floor):
    path = noida_paths()[0]
    mid = path[len(path) // 2]
    out = await service([path]).analyse(
        req(NOIDA_A, NOIDA_B, at(13)), lambda pts: [report(mid[0] + 0.001, mid[1], severity=severity)]
    )
    flagged = [s for s in out.routes[0].segments if s.hazard_reports]
    assert flagged
    for s in flagged:
        assert s.risk.overall_risk == floor and s.risk.weather_risk < floor
        assert s.risk.main_hazard == "rider_report"
        assert s.hazard_reports[0].min_risk == floor and s.hazard_reports[0].distance_m <= 300


async def test_report_farther_than_300m_is_ignored():
    path = noida_paths()[0]
    mid = path[len(path) // 2]
    out = await service([path]).analyse(
        req(NOIDA_A, NOIDA_B, at(13)),
        lambda pts: [report(mid[0] + 0.005, mid[1], severity=3)],  # ~550 m
    )
    assert not any(s.hazard_reports for s in out.routes[0].segments)


async def test_expired_reports_are_not_used():
    path = noida_paths()[0]
    mid = path[len(path) // 2]
    out = await service([path]).analyse(
        req(NOIDA_A, NOIDA_B, at(13)), lambda pts: [report(mid[0], mid[1], severity=3, expires_in_min=-1)]
    )
    assert not any(s.hazard_reports for s in out.routes[0].segments)


async def test_closure_sets_snow_100_and_excludes_route():
    paths = noida_paths()
    mid = paths[0][len(paths[0]) // 2]
    out = await service(paths).analyse(
        req(NOIDA_A, NOIDA_B, at(13)), lambda pts: [report(mid[0], mid[1], "closure", 3, 180)]
    )
    short = next(r for r in out.routes if r.route_id == "route-0")
    closed = [s for s in short.segments if s.closure]
    assert closed and all(s.risk.snow == 100 and s.risk.overall_risk == 100 for s in closed)
    assert short.excluded and short.risk_summary.closure_conflicts >= 1
    assert out.recommended_route_id == "route-1"
    assert "closure" in out.recommendation.explanation[0]


async def test_safest_not_shortest():
    paths = noida_paths()
    mid = paths[0][len(paths[0]) // 2]
    out = await service(paths).analyse(
        req(NOIDA_A, NOIDA_B, at(13)), lambda pts: [report(mid[0], mid[1], "accident", 3)]
    )
    rec = next(r for r in out.routes if r.recommended)
    other = next(r for r in out.routes if not r.recommended)
    assert rec.route_id == "route-1" and rec.distance_m > other.distance_m
    assert other.risk_summary.high_segments >= 1 and rec.risk_summary.high_segments == 0
    assert rec.rank == 1 and out.routes[0] is rec


# ------------------------------------------------------------- failures ----- #
async def test_weather_outage_gives_unavailable_not_zero():
    class Down(FakeWeather):
        async def get_hourly(self, points):
            raise ExternalServiceError("Open-Meteo forecast request timed out")

    out = await service(noida_paths(), weather=Down()).analyse(req(NOIDA_A, NOIDA_B, at(13)), no_reports)
    for s in out.routes[0].segments:
        assert s.weather.status == "unavailable" and s.risk.status == "unavailable"
        assert s.risk.overall_risk is None and s.risk.fog is None and s.risk.level is None
    assert out.data_quality.weather == "unavailable"
    assert out.routes[0].risk_summary.overall_risk is None
    assert out.recommended_route_id is None


async def test_weather_outage_still_applies_report_floor_as_lower_bound():
    class Down(FakeWeather):
        async def get_hourly(self, points):
            raise ExternalServiceError("down")

    path = noida_paths()[0]
    mid = path[len(path) // 2]
    out = await service([path], weather=Down()).analyse(
        req(NOIDA_A, NOIDA_B, at(13)), lambda pts: [report(mid[0], mid[1], severity=2)]
    )
    flagged = [s for s in out.routes[0].segments if s.hazard_reports]
    assert flagged and all(s.risk.status == "partial" and s.risk.overall_risk == 55 for s in flagged)


async def test_missing_pm25_marks_partial():
    class NoAir(FakeWeather):
        async def get_hourly(self, points):
            from dataclasses import replace

            return [[replace(h, pm25=None) for h in hrs] for hrs in await super().get_hourly(points)]

    out = await service(noida_paths(), weather=NoAir()).analyse(req(NOIDA_A, NOIDA_B, at(13)), no_reports)
    s = out.routes[0].segments[0]
    assert s.weather.status == "partial" and "PM2.5" in s.weather.missing and s.risk.status == "partial"


async def test_no_route_and_router_errors_propagate():
    with pytest.raises(NoRouteError):
        await service(router=FakeRoadRouter(error=NoRouteError("none"))).analyse(
            req(NOIDA_A, NOIDA_B, at(13)), no_reports
        )


async def test_coverage_and_departure_validation():
    svc = service(noida_paths())
    with pytest.raises(OutOfCoverageError):
        await svc.analyse(req((51.5, -0.12), (51.6, -0.1), at(13)), no_reports)  # London
    with pytest.raises(ValidationFailedError, match="apart"):
        await svc.analyse(req(NOIDA_A, (31.1, 77.17), at(13)), no_reports)  # ~280 km
    with pytest.raises(ValidationFailedError, match="ahead"):
        await svc.analyse(req(NOIDA_A, NOIDA_B, at(13, days=5)), no_reports)
    with pytest.raises(ValidationFailedError, match="past"):
        await svc.analyse(req(NOIDA_A, NOIDA_B, at(13, days=-2)), no_reports)
    with pytest.raises(ValidationFailedError, match="profile"):
        await svc.analyse(req(NOIDA_A, NOIDA_B, at(13), profile="helicopter"), no_reports)


async def test_far_from_road_is_outside_coverage():
    class FarSnap(FakeRoadRouter):
        async def get_routes(self, *a, **kw):
            routes = await super().get_routes(*a, **kw)
            from dataclasses import replace

            routes[0].waypoints = [replace(w, snap_distance_m=5000.0) for w in routes[0].waypoints]
            return routes

    with pytest.raises(OutOfCoverageError, match="routable road"):
        await service(router=FarSnap()).analyse(req(NOIDA_A, NOIDA_B, at(13)), no_reports)


def test_request_validation():
    with pytest.raises(ValidationError, match="timezone"):
        RoutePlanRequest(
            pickup={"lat": 28.6, "lon": 77.3},
            drop={"lat": 28.6, "lon": 77.36},
            departure_time="2026-12-18T20:00:00",
        )
    with pytest.raises(ValidationError):
        RoutePlanRequest(pickup={"lat": 128.6, "lon": 77.3}, drop={"lat": 28.6, "lon": 77.36})
    with pytest.raises(ValidationError, match="different"):
        RoutePlanRequest(pickup={"lat": 28.6, "lon": 77.3}, drop={"lat": 28.6, "lon": 77.3})
    with pytest.raises(ValidationError):
        RoutePlanRequest(
            pickup={"lat": 28.6, "lon": 77.3}, drop={"lat": 28.6, "lon": 77.36}, hill_mode="maybe"
        )
    ok = RoutePlanRequest(pickup={"lat": 28.6, "lon": 77.3}, drop={"lat": 28.6, "lon": 77.36}, hill_mode=True)
    assert ok.hill_mode.value == "on"
