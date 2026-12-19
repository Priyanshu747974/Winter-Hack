"""Elevation service: caching, failures, disabled provider, Open Topo Data parsing."""

import httpx
import pytest
import respx

from app.core.config import get_settings
from app.core.errors import ExternalServiceError
from app.services.elevation_service import (
    ElevationCache,
    ElevationService,
    OpenTopoDataSource,
    make_elevation_service,
)
from tests.routing_fakes import FakeElevation

S = get_settings()
PTS = [(31.1048, 77.1734), (31.0980, 77.2670)]


def cache():
    return ElevationCache(3600, 1000)


async def test_values_and_cache():
    src = FakeElevation(lambda lat, lon: lat * 10)
    svc = ElevationService(src, cache(), "fake")
    vals, err = await svc.get(PTS)
    assert err is None and vals == pytest.approx([311.048, 310.98])
    await svc.get(PTS)
    assert src.calls == 1  # second call fully cached


async def test_provider_failure_is_explicit_not_zero():
    svc = ElevationService(FakeElevation(error=ExternalServiceError("elevation down")), cache(), "fake")
    vals, err = await svc.get(PTS)
    assert vals == [None, None] and "down" in err


async def test_disabled_provider():
    async with httpx.AsyncClient() as client:
        svc = make_elevation_service(
            S.model_copy(update={"elevation_provider": "none"}), client, None, cache()
        )
        vals, err = await svc.get(PTS)
    assert vals == [None, None] and "disabled" in err


async def test_missing_values_stay_none():
    svc = ElevationService(
        FakeElevation(lambda lat, lon: float("nan") if lat > 31.1 else 100.0), cache(), "f"
    )
    vals, _ = await svc.get(PTS)
    assert vals == [None, 100.0]


@respx.mock
async def test_opentopodata_source():
    respx.get(S.opentopodata_url).mock(
        return_value=httpx.Response(200, json={"results": [{"elevation": 2205.0}, {"elevation": None}]})
    )
    async with httpx.AsyncClient() as client:
        vals = await OpenTopoDataSource(S, client).get_elevations(PTS)
    assert vals[0] == 2205.0 and vals[1] != vals[1]  # NaN for "no data"
