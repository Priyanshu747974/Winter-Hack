from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, Query

from app.api.deps import DbDep, GeocoderDep, RouteAnalysisDep, RouterDep, RouteServiceDep, SettingsDep
from app.schemas.route import RouteRiskOut, RouteRiskRequest
from app.schemas.routing import (
    GeocodeOut,
    ReverseGeocodeOut,
    RouteAnalysisOut,
    RouteGenerateOut,
    RoutePlanRequest,
)
from app.services import hazard_service
from app.services.route_service import RouteGeometry
from app.utils.geo import polyline_length_m

router = APIRouter(prefix="/route", tags=["route risk"])

ROUTE_EXAMPLE = {
    "pickup": {"lat": 31.1048, "lon": 77.1734},
    "drop": {"lat": 31.0980, "lon": 77.2670},
    "departure_time": "2026-12-18T20:00:00+05:30",
    "alternatives": True,
    "hill_mode": "auto",
}


@router.post("/risk", response_model=RouteRiskOut, summary="Score a route in ~1 km segments")
async def route_risk(
    body: RouteRiskRequest,
    db: DbDep,
    svc: RouteServiceDep,
    routing: RouterDep,
    settings: SettingsDep,
) -> RouteRiskOut:
    """Each segment is scored for the hour the rider is expected to reach it.

    * Send `path` to score your own road geometry, otherwise the configured
      routing provider is used (default: straight line placeholder).
    * `hill_mode`: true/false to force, null for automatic (elevation > 1000 m or slope > 6%).
    * Active rider hazard reports near a segment raise its score.
    """
    tz = ZoneInfo(settings.timezone)
    depart = body.depart_at or datetime.now(tz)
    if depart.tzinfo is None:  # a time without an offset is read as India time
        depart = depart.replace(tzinfo=tz)
    depart = depart.astimezone(tz)

    start = (body.pickup.lat, body.pickup.lon)
    end = (body.drop.lat, body.drop.lon)
    if body.path:
        pts = [(p.lat, p.lon) for p in body.path]
        geometry = RouteGeometry(pts, polyline_length_m(pts), "client-path")
    else:
        geometry = await routing.get_route(start, end)

    reports = hazard_service.reports_along(db, geometry.points, settings.hazard_segment_radius_m)
    return await svc.score(geometry, depart, body.riding_speed_kmh, body.hill_mode, reports)


# --------------------------------------------------------------------------- #
# Risk-aware road routing (added). Business logic lives in RouteAnalysisService.
# --------------------------------------------------------------------------- #
@router.post(
    "/generate",
    response_model=RouteGenerateOut,
    summary="Road routes (OSRM) with geometry, steps and alternatives, no risk scoring",
)
async def route_generate(
    svc: RouteAnalysisDep,
    body: RoutePlanRequest = Body(..., openapi_examples={"shimla": {"value": ROUTE_EXAMPLE}}),
) -> RouteGenerateOut:
    """Real road routes from OSRM (OpenStreetMap data). Never a straight line:
    if OSRM has no route the API answers 404 `no_route`."""
    return await svc.generate(body)


@router.post(
    "/alternatives",
    response_model=RouteAnalysisOut,
    summary="Road routes cut into ~1 km segments, five risks per segment, safest route recommended",
)
async def route_alternatives(
    db: DbDep,
    svc: RouteAnalysisDep,
    settings: SettingsDep,
    body: RoutePlanRequest = Body(..., openapi_examples={"shimla": {"value": ROUTE_EXAMPLE}}),
) -> RouteAnalysisOut:
    """The main endpoint for the map screen.

    * Each route is split into ~1 km segments along the real road geometry.
    * Each segment gets weather for the hour the rider reaches it (~5 km grid),
      elevation and slope, hill mode, the five risk scores, and active rider
      reports within 300 m.
    * Routes are ranked by safety rules (see `recommendation.ranking_rules`), not by length.
    """
    return await svc.analyse(
        body, lambda pts: hazard_service.reports_along(db, pts, settings.hazard_segment_radius_m)
    )


@router.get("/geocode", response_model=GeocodeOut, summary="Search places by name (OpenStreetMap Nominatim)")
async def geocode(
    geocoder: GeocoderDep,
    q: str = Query(..., min_length=2, max_length=200, examples=["Mall Road Shimla"]),
    limit: int = Query(5, ge=1, le=10),
) -> GeocodeOut:
    results = await geocoder.search(q, limit)
    return GeocodeOut(query=q, count=len(results), results=results)


@router.get(
    "/reverse-geocode", response_model=ReverseGeocodeOut, summary="Nearest address for a point (Nominatim)"
)
async def reverse_geocode(
    geocoder: GeocoderDep,
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
) -> ReverseGeocodeOut:
    place = await geocoder.reverse(lat, lon)
    return ReverseGeocodeOut(location={"lat": lat, "lon": lon}, place=place)
