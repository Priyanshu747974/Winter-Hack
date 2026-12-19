"""OSRM provider: request building, response parsing, error mapping, cache.
HTTP is mocked with respx; no network."""

import json
from pathlib import Path

import httpx
import pytest
import respx

from app.core.config import get_settings
from app.core.errors import (
    ExternalServiceError,
    NoRouteError,
    OutOfCoverageError,
    UpstreamBadResponseError,
    UpstreamTimeoutError,
)
from app.services.route_service import OsrmRouter
from app.services.routing_provider import OsrmRoutingProvider, RouteCache, parse_osrm_routes
from tests.routing_fakes import KUFRI, SHIMLA

S = get_settings()
FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "osrm_shimla_kufri.json").read_text())
OSRM_URL = f"{S.osrm_base_url.rstrip('/')}/route/v1/driving/"


@pytest.fixture()
async def client():
    async with httpx.AsyncClient() as c:
        yield c


def test_parse_two_routes_with_steps_and_waypoints():
    routes = parse_osrm_routes(FIXTURE, provider="osrm", profile="driving")
    assert len(routes) == 2
    r = routes[0]
    # OSRM gives [lon, lat]; we store (lat, lon)
    assert r.points[0] == pytest.approx(SHIMLA)
    assert r.points[-1] == pytest.approx(KUFRI)
    assert r.distance_m > 8000 and r.duration_s > 0
    assert r.steps[0].maneuver == "depart" and r.steps[-1].instruction == "Arrive at destination"
    assert r.waypoints[0].snap_distance_m == 5.0
    # per-vertex times from annotations: one per vertex, increasing, ending at duration
    assert r.vertex_times_s is not None and len(r.vertex_times_s) == len(r.points)
    assert r.vertex_times_s[-1] == pytest.approx(r.duration_s)
    assert routes[1].distance_m > routes[0].distance_m


@pytest.mark.parametrize(
    ("payload", "exc"),
    [
        ({"code": "NoRoute", "message": "Impossible route"}, NoRouteError),
        ({"code": "NoSegment", "message": "Could not find a matching segment"}, OutOfCoverageError),
        ({"code": "Ok", "routes": []}, NoRouteError),
        ({"code": "Ok"}, UpstreamBadResponseError),
        (
            {"code": "Ok", "routes": [{"geometry": "polyline-string", "distance": 1, "duration": 1}]},
            UpstreamBadResponseError,
        ),
        (
            {
                "code": "Ok",
                "routes": [
                    {
                        "geometry": {"type": "LineString", "coordinates": [[77, 31]]},
                        "distance": 1,
                        "duration": 1,
                    }
                ],
            },
            UpstreamBadResponseError,
        ),
        ({"code": "InvalidQuery", "message": "bad"}, ExternalServiceError),
        ([1, 2, 3], UpstreamBadResponseError),
    ],
)
def test_parse_errors(payload, exc):
    with pytest.raises(exc):
        parse_osrm_routes(payload, provider="osrm", profile="driving")


@respx.mock
async def test_request_params_alternatives_and_cache(client):
    route = respx.get(url__startswith=OSRM_URL).mock(return_value=httpx.Response(200, json=FIXTURE))
    p = OsrmRoutingProvider(S, client, RouteCache(600))
    routes = await p.get_routes(SHIMLA, KUFRI, alternatives=True, profile="driving")
    assert len(routes) == 2
    req = route.calls.last.request
    # lon,lat order in the URL
    assert "77.173400,31.104800;77.267000,31.098000" in str(req.url)
    q = req.url.params
    assert q["geometries"] == "geojson" and q["steps"] == "true" and q["overview"] == "full"
    assert q["alternatives"] != "false"
    # identical request is served from cache
    await p.get_routes(SHIMLA, KUFRI, alternatives=True, profile="driving")
    assert route.call_count == 1


@respx.mock
async def test_single_route_when_alternatives_off(client):
    route = respx.get(url__startswith=OSRM_URL).mock(return_value=httpx.Response(200, json=FIXTURE))
    routes = await OsrmRoutingProvider(S, client).get_routes(
        SHIMLA, KUFRI, alternatives=False, profile="driving"
    )
    assert len(routes) == 1
    assert route.calls.last.request.url.params["alternatives"] == "false"


@respx.mock
async def test_no_route_http_400(client):
    respx.get(url__startswith=OSRM_URL).mock(
        return_value=httpx.Response(400, json={"code": "NoRoute", "message": "Impossible route"})
    )
    with pytest.raises(NoRouteError):
        await OsrmRoutingProvider(S, client).get_routes(SHIMLA, KUFRI, alternatives=True, profile="driving")


@respx.mock
async def test_timeout(client):
    respx.get(url__startswith=OSRM_URL).mock(side_effect=httpx.ReadTimeout("slow"))
    with pytest.raises(UpstreamTimeoutError) as info:
        await OsrmRoutingProvider(S, client).get_routes(SHIMLA, KUFRI, alternatives=True, profile="driving")
    assert info.value.status_code == 504


@respx.mock
async def test_server_down_and_rate_limit(client):
    p = OsrmRoutingProvider(S, client)
    respx.get(url__startswith=OSRM_URL).mock(return_value=httpx.Response(502, text="bad gateway"))
    with pytest.raises(ExternalServiceError) as info:
        await p.get_routes(SHIMLA, KUFRI, alternatives=True, profile="driving")
    assert info.value.status_code == 503
    respx.get(url__startswith=OSRM_URL).mock(return_value=httpx.Response(429, json={}))
    with pytest.raises(ExternalServiceError, match="rate limit"):
        await p.get_routes(SHIMLA, KUFRI, alternatives=True, profile="driving")
    respx.get(url__startswith=OSRM_URL).mock(side_effect=httpx.ConnectError("refused"))
    with pytest.raises(ExternalServiceError, match="unavailable"):
        await p.get_routes(SHIMLA, KUFRI, alternatives=True, profile="driving")


@respx.mock
async def test_non_json_response(client):
    respx.get(url__startswith=OSRM_URL).mock(return_value=httpx.Response(200, text="<html>"))
    with pytest.raises(UpstreamBadResponseError):
        await OsrmRoutingProvider(S, client).get_routes(SHIMLA, KUFRI, alternatives=True, profile="driving")


@respx.mock
async def test_legacy_osrm_router_keeps_its_contract(client):
    """ROUTING_PROVIDER=osrm path of /route/risk: first route only, failures are 503 ExternalServiceError."""
    respx.get(url__startswith=OSRM_URL).mock(return_value=httpx.Response(200, json=FIXTURE))
    geo = await OsrmRouter(S, client).get_route(SHIMLA, KUFRI)
    assert geo.provider == "osrm" and geo.points[0] == pytest.approx(SHIMLA)
    respx.get(url__startswith=OSRM_URL).mock(return_value=httpx.Response(400, json={"code": "NoRoute"}))
    with pytest.raises(ExternalServiceError) as info:
        await OsrmRouter(S, client).get_route(SHIMLA, KUFRI)
    assert type(info.value) is ExternalServiceError and info.value.status_code == 503
