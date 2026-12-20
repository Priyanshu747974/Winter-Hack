"""API tests for the risk-aware routing endpoints: real app + test PostgreSQL,
fake OSRM / weather / geocoder (no network)."""

import uuid
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.api.deps import get_geocoder, get_road_router
from app.core.errors import ExternalServiceError, NoRouteError, UpstreamTimeoutError
from app.database.connection import get_sessionmaker
from app.models import HazardReport
from app.schemas.routing import Coordinates, GeocodeOut, Place, RouteAnalysisOut, RouteGenerateOut
from tests.routing_fakes import NOIDA_A, NOIDA_B, FakeRoadRouter, noida_paths
from tests.safety_helpers import new_rider

IST = ZoneInfo("Asia/Kolkata")
API = "/api/v1"


def tomorrow(hour: int) -> str:
    return (
        (datetime.now(IST) + timedelta(days=1))
        .replace(hour=hour, minute=0, second=0, microsecond=0)
        .isoformat()
    )


def body(**kw):
    return {
        "pickup": {"lat": NOIDA_A[0], "lon": NOIDA_A[1]},
        "drop": {"lat": NOIDA_B[0], "lon": NOIDA_B[1]},
        "departure_time": tomorrow(13),
        "alternatives": True,
        "hill_mode": "auto",
    } | kw


@pytest.fixture()
def router(client):
    fake = FakeRoadRouter(noida_paths())
    client.app.dependency_overrides[get_road_router] = lambda: fake
    return fake


def test_openapi_lists_new_and_old_route_endpoints(client):
    paths = client.get("/openapi.json").json()["paths"]
    for p in (
        "/route/risk",
        "/route/generate",
        "/route/alternatives",
        "/route/geocode",
        "/route/reverse-geocode",
    ):
        assert f"{API}{p}" in paths


def test_generate(client, router):
    r = client.post(f"{API}/route/generate", json=body())
    assert r.status_code == 200, r.text
    out = RouteGenerateOut.model_validate(r.json())
    assert out.provider.name == "osrm" and out.provider.routes_returned == 2
    first = out.routes[0]
    assert first.route_id == "route-0" and first.distance_km > 5
    assert first.geometry.type == "LineString"
    assert first.geometry.coordinates[0] == [NOIDA_A[1], NOIDA_A[0]]  # GeoJSON [lon, lat]
    assert first.steps and first.waypoints
    assert router.calls[-1]["alternatives"] is True and router.calls[-1]["profile"] == "driving"


def test_alternatives_full_analysis(client, router):
    r = client.post(f"{API}/route/alternatives", json=body())
    assert r.status_code == 200, r.text
    out = RouteAnalysisOut.model_validate(r.json())
    assert out.recommended_route_id in {rt.route_id for rt in out.routes}
    assert out.recommendation.explanation and out.recommendation.ranking_rules
    assert out.disclaimer and out.data_quality.weather == "ok"
    seg = out.routes[0].segments[0]
    raw = r.json()["routes"][0]["segments"][0]
    assert set(raw["risk"]) >= {"fog", "chill", "ice", "snow", "air", "overall_risk", "level", "main_hazard"}
    assert seg.risk.color.startswith("#") and seg.geometry.type == "LineString"
    assert datetime.fromisoformat(raw["eta_start"]).utcoffset() == timedelta(hours=5, minutes=30)


def test_db_reports_raise_risk_and_change_recommendation(client, router):
    path = noida_paths()[0]
    mid = path[len(path) // 2]
    _, h = new_rider(client)
    accident = {"type": "accident", "severity": 3, "lat": mid[0], "lon": mid[1]}
    r = client.post(f"{API}/hazards", json=accident, headers=h)
    assert r.status_code == 201
    hid = r.json()["id"]
    out = client.post(f"{API}/route/alternatives", json=body()).json()
    short = next(rt for rt in out["routes"] if rt["route_id"] == "route-0")
    flagged = [s for s in short["segments"] if any(h["id"] == hid for h in s["hazard_reports"])]
    assert flagged and all(s["risk"]["overall_risk"] >= 75 for s in flagged)
    assert out["recommended_route_id"] == "route-1"
    # clean up so other tests see a clear road
    with get_sessionmaker()() as db:
        db.get(HazardReport, uuid.UUID(hid)).expires_at = datetime.now(UTC) - timedelta(minutes=1)
        db.commit()


def test_expired_db_report_is_ignored(client, router):
    path = noida_paths()[0]
    mid = path[len(path) // 2]
    with get_sessionmaker()() as db:
        db.add(
            HazardReport(
                type="closure",
                severity=3,
                lat=mid[0],
                lon=mid[1],
                source="tap",
                expires_at=datetime.now(UTC) - timedelta(minutes=5),
            )
        )
        db.commit()
    out = client.post(f"{API}/route/alternatives", json=body()).json()
    assert not any(s["closure"] for rt in out["routes"] for s in rt["segments"])
    assert out["recommended_route_id"] == "route-0"


def test_single_route_when_alternatives_false(client, router):
    out = client.post(f"{API}/route/alternatives", json=body(alternatives=False)).json()
    assert len(out["routes"]) == 1 and out["recommended_route_id"] == "route-0"
    assert "Only one route" in out["recommendation"]["explanation"][0]


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (NoRouteError("No road route found between pickup and drop."), 404, "no_route"),
        (UpstreamTimeoutError("Routing engine (OSRM) timed out"), 504, "upstream_timeout"),
        (ExternalServiceError("Routing engine (OSRM) unavailable"), 503, None),
    ],
)
def test_router_failures(client, error, status, code):
    client.app.dependency_overrides[get_road_router] = lambda: FakeRoadRouter(error=error)
    for ep in ("generate", "alternatives"):
        r = client.post(f"{API}/route/{ep}", json=body())
        assert r.status_code == status
        assert r.json().get("code") == code and r.json()["detail"]


def test_invalid_inputs(client, router):
    assert (
        client.post(f"{API}/route/alternatives", json=body(pickup={"lat": 95, "lon": 77})).status_code == 422
    )
    assert (
        client.post(f"{API}/route/alternatives", json=body(departure_time="2026-12-18T20:00:00")).status_code
        == 422
    )
    r = client.post(f"{API}/route/alternatives", json=body(pickup={"lat": 51.5, "lon": -0.12}))
    assert r.status_code == 422 and r.json()["code"] == "outside_coverage"
    far = (datetime.now(IST) + timedelta(days=6)).isoformat()
    assert client.post(f"{API}/route/alternatives", json=body(departure_time=far)).status_code == 422
    assert client.post(f"{API}/route/alternatives", json=body(hill_mode="sometimes")).status_code == 422


def test_weather_outage_is_reported_not_zero(client, router):
    from app.api.deps import get_weather_provider

    class Down:
        async def get_hourly(self, points):
            raise ExternalServiceError("Open-Meteo forecast request timed out")

        async def get_elevations(self, points):
            raise ExternalServiceError("down")

    client.app.dependency_overrides[get_weather_provider] = lambda: Down()
    r = client.post(f"{API}/route/alternatives", json=body())
    assert r.status_code == 200
    out = r.json()
    assert out["data_quality"]["weather"] == "unavailable"
    assert out["data_quality"]["elevation"] == "unavailable"
    assert all(s["risk"]["overall_risk"] is None for rt in out["routes"] for s in rt["segments"])


def test_legacy_route_risk_accepts_new_request_words(client):
    """Existing endpoint: same response shape, now also takes hill_mode auto/on/off and departure_time."""
    r = client.post(
        f"{API}/route/risk",
        json={
            "pickup": {"lat": 28.60, "lon": 77.30},
            "drop": {"lat": 28.60, "lon": 77.35},
            "departure_time": tomorrow(2),
            "hill_mode": "off",
        },
    )
    assert r.status_code == 200, r.text
    out = r.json()
    assert set(out) == {"provider", "distance_km", "duration_min", "hill_mode", "segments", "summary"}
    assert out["provider"] == "straight-line" and out["hill_mode"] is False
    assert datetime.fromisoformat(out["segments"][0]["eta"]).hour == 2


class FakeGeocoder:
    async def search(self, query, limit):
        return [
            Place(
                name="Mall Road",
                display_name="Mall Road, Shimla, Himachal Pradesh, India",
                location=Coordinates(lat=31.1048, lon=77.1734),
                type="road",
            )
        ][:limit]

    async def reverse(self, lat, lon):
        if lat > 40:
            return None
        return Place(
            name="Sector 62", display_name="Sector 62, Noida", location=Coordinates(lat=lat, lon=lon)
        )


def test_geocode_and_reverse(client):
    client.app.dependency_overrides[get_geocoder] = lambda: FakeGeocoder()
    r = client.get(f"{API}/route/geocode", params={"q": "mall road shimla"})
    assert r.status_code == 200
    out = GeocodeOut.model_validate(r.json())
    assert out.count == 1 and out.results[0].location.lat == 31.1048 and "OpenStreetMap" in out.attribution
    assert client.get(f"{API}/route/geocode", params={"q": "x"}).status_code == 422
    rv = client.get(f"{API}/route/reverse-geocode", params={"lat": 28.627, "lon": 77.3727}).json()
    assert rv["place"]["name"] == "Sector 62"
    assert client.get(f"{API}/route/reverse-geocode", params={"lat": 45, "lon": 77}).json()["place"] is None
    assert client.get(f"{API}/route/reverse-geocode", params={"lat": 100, "lon": 77}).status_code == 422
