"""Nominatim client: parsing, caching, failures. HTTP mocked with respx."""

import httpx
import pytest
import respx

from app.core.config import get_settings
from app.core.errors import ExternalServiceError, UpstreamTimeoutError
from app.services.geocoding_service import NominatimGeocoder

S = get_settings().model_copy(update={"geocoder_min_interval_s": 0.0})
BASE = S.geocoder_url.rstrip("/")


@pytest.fixture()
async def geo():
    async with httpx.AsyncClient() as client:
        yield NominatimGeocoder(S, client, {})


@respx.mock
async def test_search_parses_and_caches(geo):
    route = respx.get(f"{BASE}/search").mock(
        return_value=httpx.Response(
            200,
            json=[
                {
                    "lat": "31.1048",
                    "lon": "77.1734",
                    "name": "Mall Road",
                    "display_name": "Mall Road, Shimla",
                    "type": "road",
                    "importance": 0.5,
                    "boundingbox": ["31.1", "31.11", "77.17", "77.18"],
                }
            ],
        )
    )
    places = await geo.search("Mall Road Shimla", 5)
    assert places[0].location.lat == 31.1048 and places[0].bbox == [31.1, 31.11, 77.17, 77.18]
    q = route.calls.last.request.url.params
    assert q["countrycodes"] == "in" and q["format"] == "jsonv2"
    assert route.calls.last.request.headers["User-Agent"] == S.geocoder_user_agent
    await geo.search("mall road shimla ", 5)
    assert route.call_count == 1


@respx.mock
async def test_reverse_not_found_and_errors(geo):
    respx.get(f"{BASE}/reverse").mock(return_value=httpx.Response(200, json={"error": "Unable to geocode"}))
    assert await geo.reverse(0.0, 0.0) is None
    respx.get(f"{BASE}/reverse").mock(side_effect=httpx.ReadTimeout("slow"))
    with pytest.raises(UpstreamTimeoutError):
        await geo.reverse(1.0, 1.0)
    respx.get(f"{BASE}/search").mock(return_value=httpx.Response(503))
    with pytest.raises(ExternalServiceError):
        await geo.search("noida", 3)
