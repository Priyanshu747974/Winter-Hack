"""Elevation for route points, with a cache.

Providers (ELEVATION_PROVIDER):
  * "open-meteo" (default): reuses the existing Open-Meteo elevation call that
    lives in `weather_service` (Copernicus DEM, ~90 m). No second Open-Meteo
    client is written here; we just wrap the weather provider's
    `get_elevations` with a cache.
  * "opentopodata": any Open Topo Data compatible server
    (OPENTOPODATA_URL, e.g. a self-hosted SRTM 30 m dataset).
  * "none": elevation disabled. Every point comes back as unknown and the
    response says so; nothing is guessed.

Results are cached per point rounded to 4 decimals (~11 m) because terrain
does not change between requests.
"""

from __future__ import annotations

import logging
import time
from collections import OrderedDict
from typing import Protocol

import httpx

from app.core.config import Settings
from app.core.errors import ExternalServiceError, UpstreamBadResponseError, UpstreamTimeoutError
from app.utils.geo import LatLon

logger = logging.getLogger(__name__)


class ElevationSource(Protocol):
    async def get_elevations(self, points: list[LatLon]) -> list[float]: ...


class ElevationCache:
    def __init__(self, ttl_s: float, max_entries: int) -> None:
        self.ttl_s = ttl_s
        self.max_entries = max_entries
        self._data: OrderedDict[LatLon, tuple[float, float]] = OrderedDict()

    @staticmethod
    def key(p: LatLon) -> LatLon:
        return (round(p[0], 4), round(p[1], 4))

    def get(self, p: LatLon) -> float | None:
        k = self.key(p)
        hit = self._data.get(k)
        if hit is None or time.monotonic() - hit[0] > self.ttl_s:
            return None
        self._data.move_to_end(k)
        return hit[1]

    def put(self, p: LatLon, value: float) -> None:
        k = self.key(p)
        self._data[k] = (time.monotonic(), value)
        self._data.move_to_end(k)
        while len(self._data) > self.max_entries:
            self._data.popitem(last=False)


class OpenTopoDataSource:
    """Open Topo Data API: GET {url}?locations=lat,lon|lat,lon (max 100 per call)."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self.url = settings.opentopodata_url
        self.timeout = settings.http_timeout_s
        self.client = client

    async def get_elevations(self, points: list[LatLon]) -> list[float]:
        out: list[float] = []
        for i in range(0, len(points), 100):
            chunk = points[i : i + 100]
            locs = "|".join(f"{lat:.5f},{lon:.5f}" for lat, lon in chunk)
            try:
                resp = await self.client.get(self.url, params={"locations": locs}, timeout=self.timeout)
                resp.raise_for_status()
                data = resp.json()
            except httpx.TimeoutException as exc:
                raise UpstreamTimeoutError("Elevation provider timed out") from exc
            except (httpx.HTTPError, ValueError) as exc:
                raise ExternalServiceError(f"Elevation provider unavailable: {exc}") from exc
            try:
                vals = [r["elevation"] for r in data["results"]]
            except (KeyError, TypeError) as exc:
                raise UpstreamBadResponseError("Malformed elevation response") from exc
            if len(vals) != len(chunk):
                raise UpstreamBadResponseError("Elevation provider returned the wrong number of points")
            out.extend(float(v) if v is not None else float("nan") for v in vals)
        return out


class ElevationService:
    """Cached elevation lookups. Returns None per point when unknown, never 0."""

    def __init__(self, source: ElevationSource | None, cache: ElevationCache, provider_name: str) -> None:
        self.source = source
        self.cache = cache
        self.provider_name = provider_name

    @property
    def enabled(self) -> bool:
        return self.source is not None

    async def get(self, points: list[LatLon]) -> tuple[list[float | None], str | None]:
        """Elevations (None where unknown) and an error note if the provider failed."""
        if not points:
            return [], None
        if self.source is None:
            return [None] * len(points), "Elevation provider disabled (ELEVATION_PROVIDER=none)"

        result: list[float | None] = [self.cache.get(p) for p in points]
        missing = list(
            dict.fromkeys(ElevationCache.key(p) for p, v in zip(points, result, strict=True) if v is None)
        )
        if not missing:
            return result, None
        try:
            values = await self.source.get_elevations(missing)
        except ExternalServiceError as exc:
            logger.warning("Elevation unavailable: %s", exc.detail)
            return result, exc.detail
        if len(values) != len(missing):
            return result, "Elevation provider returned the wrong number of points"
        fetched = {}
        for k, v in zip(missing, values, strict=True):
            if v is None or v != v:  # None or NaN = no data at that point
                continue
            fetched[k] = float(v)
            self.cache.put(k, float(v))
        result = [
            v if v is not None else fetched.get(ElevationCache.key(p))
            for p, v in zip(points, result, strict=True)
        ]
        return result, None


def make_elevation_service(
    settings: Settings,
    client: httpx.AsyncClient,
    weather_source: ElevationSource,
    cache: ElevationCache,
) -> ElevationService:
    name = settings.elevation_provider.lower()
    if name == "none":
        return ElevationService(None, cache, "none")
    if name == "opentopodata":
        return ElevationService(OpenTopoDataSource(settings, client), cache, "opentopodata")
    return ElevationService(weather_source, cache, "open-meteo")
