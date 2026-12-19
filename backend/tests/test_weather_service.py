"""Open-Meteo client tests. HTTP is mocked with respx; no network."""

from datetime import date

import httpx
import pytest
import respx

from app.core.config import get_settings
from app.core.errors import ExternalServiceError
from app.services.weather_service import OpenMeteoWeatherService
from tests.scenarios import air_payload, forecast_payload

S = get_settings()
NOIDA = (28.627, 77.3727)
SHIMLA = (31.1048, 77.1734)


@pytest.fixture()
async def svc():
    async with httpx.AsyncClient() as client:
        yield OpenMeteoWeatherService(S, client)


@respx.mock
async def test_parses_multi_location_and_merges_pm25(svc):
    pts = [NOIDA, SHIMLA]
    fc = respx.get(S.open_meteo_forecast_url).mock(
        return_value=httpx.Response(200, json=forecast_payload(pts, date(2026, 12, 18)))
    )
    respx.get(S.open_meteo_air_url).mock(
        return_value=httpx.Response(200, json=air_payload(pts, date(2026, 12, 18)))
    )
    noida, shimla = await svc.get_hourly(pts)
    assert len(noida) == 96
    two_am = next(h for h in noida if h.time.day == 19 and h.time.hour == 2)
    assert two_am.visibility_m == 80 and two_am.pm25 == 270
    assert str(two_am.time.tzinfo) == "Asia/Kolkata"
    nine_pm = next(h for h in shimla if h.time.day == 18 and h.time.hour == 21)
    assert nine_pm.rain_6h_mm == pytest.approx(3.6)  # 17,18,19 h at 1.2 mm
    # one request for both points; second call served from cache
    await svc.get_hourly(pts)
    assert fc.call_count == 1


@respx.mock
async def test_air_quality_failure_is_not_fatal(svc):
    respx.get(S.open_meteo_forecast_url).mock(
        return_value=httpx.Response(200, json=forecast_payload([NOIDA], date(2026, 12, 18)))
    )
    respx.get(S.open_meteo_air_url).mock(return_value=httpx.Response(500))
    (hours,) = await svc.get_hourly([NOIDA])
    assert hours and all(h.pm25 is None for h in hours)


@respx.mock
async def test_forecast_timeout_raises_service_error(svc):
    respx.get(S.open_meteo_forecast_url).mock(side_effect=httpx.ReadTimeout("slow"))
    respx.get(S.open_meteo_air_url).mock(return_value=httpx.Response(200, json={}))
    with pytest.raises(ExternalServiceError, match="timed out"):
        await svc.get_hourly([NOIDA])


@respx.mock
async def test_malformed_response_raises_service_error(svc):
    respx.get(S.open_meteo_forecast_url).mock(return_value=httpx.Response(200, json={"nope": 1}))
    respx.get(S.open_meteo_air_url).mock(return_value=httpx.Response(200, json={}))
    with pytest.raises(ExternalServiceError):
        await svc.get_hourly([NOIDA])


@respx.mock
async def test_open_meteo_error_payload(svc):
    respx.get(S.open_meteo_forecast_url).mock(
        return_value=httpx.Response(400, json={"error": True, "reason": "bad var"})
    )
    respx.get(S.open_meteo_air_url).mock(return_value=httpx.Response(200, json={}))
    with pytest.raises(ExternalServiceError, match="HTTP 400"):
        await svc.get_hourly([NOIDA])


@respx.mock
async def test_elevation(svc):
    respx.get(S.open_meteo_elevation_url).mock(
        return_value=httpx.Response(200, json={"elevation": [205.0, 2205.0]})
    )
    assert await svc.get_elevations([NOIDA, SHIMLA]) == [205.0, 2205.0]
