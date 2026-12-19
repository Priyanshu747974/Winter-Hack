"""Place search and reverse geocoding (Nominatim-compatible API).

The public Nominatim server (nominatim.openstreetmap.org) has a strict usage
policy: at most 1 request per second, a real User-Agent, no bulk or
autocomplete-per-keystroke use, and OSM attribution. This client caches answers
for GEOCODER_CACHE_TTL_S and spaces requests by GEOCODER_MIN_INTERVAL_S. For
production traffic, self-host Nominatim or use a commercial geocoder and point
GEOCODER_URL at it.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections import OrderedDict
from typing import Any, Protocol

import httpx

from app.core.config import Settings
from app.core.errors import ExternalServiceError, UpstreamBadResponseError, UpstreamTimeoutError
from app.schemas.common import Coordinates
from app.schemas.routing import Place

logger = logging.getLogger(__name__)


class GeocodingProvider(Protocol):
    async def search(self, query: str, limit: int) -> list[Place]: ...

    async def reverse(self, lat: float, lon: float) -> Place | None: ...


def _bbox(raw: Any) -> list[float] | None:
    try:
        return [float(x) for x in raw] if raw and len(raw) == 4 else None
    except (TypeError, ValueError):
        return None


def parse_place(item: dict[str, Any]) -> Place:
    try:
        lat, lon = float(item["lat"]), float(item["lon"])
    except (KeyError, TypeError, ValueError) as exc:
        raise UpstreamBadResponseError("Malformed geocoder result") from exc
    display = str(item.get("display_name") or "")
    imp = item.get("importance")
    return Place(
        name=str(item.get("name") or display.split(",")[0]),
        display_name=display,
        location=Coordinates(lat=lat, lon=lon),
        type=item.get("type") or item.get("addresstype"),
        importance=float(imp) if isinstance(imp, int | float) else None,
        bbox=_bbox(item.get("boundingbox")),
    )


class _TtlCache:
    def __init__(self, ttl_s: float, max_entries: int = 2000) -> None:
        self.ttl_s, self.max_entries = ttl_s, max_entries
        self._data: OrderedDict[tuple, tuple[float, Any]] = OrderedDict()

    def get(self, key: tuple) -> tuple[bool, Any]:
        hit = self._data.get(key)
        if hit is None or time.monotonic() - hit[0] > self.ttl_s:
            return False, None
        return True, hit[1]

    def put(self, key: tuple, value: Any) -> None:
        self._data[key] = (time.monotonic(), value)
        self._data.move_to_end(key)
        while len(self._data) > self.max_entries:
            self._data.popitem(last=False)


class NominatimGeocoder:
    def __init__(self, settings: Settings, client: httpx.AsyncClient, state: dict[str, Any]) -> None:
        self.base = settings.geocoder_url.rstrip("/")
        self.countries = settings.geocoder_country_codes
        self.timeout = settings.http_timeout_s
        self.min_interval = settings.geocoder_min_interval_s
        self.user_agent = settings.geocoder_user_agent
        self.client = client
        # Shared across requests (lives on app.state): cache + rate-limit lock.
        self.cache: _TtlCache = state.setdefault("cache", _TtlCache(settings.geocoder_cache_ttl_s))
        self.lock: asyncio.Lock = state.setdefault("lock", asyncio.Lock())
        self.state = state

    async def _get(self, path: str, params: dict[str, Any]) -> Any:
        async with self.lock:  # one request at a time, spaced by min_interval
            wait = self.state.get("last", 0.0) + self.min_interval - time.monotonic()
            if wait > 0:
                await asyncio.sleep(wait)
            started = time.perf_counter()
            try:
                resp = await self.client.get(
                    f"{self.base}/{path}",
                    params={**params, "format": "jsonv2"},
                    headers={"User-Agent": self.user_agent},
                    timeout=self.timeout,
                )
                resp.raise_for_status()
                return resp.json()
            except httpx.TimeoutException as exc:
                raise UpstreamTimeoutError("Geocoder timed out") from exc
            except httpx.HTTPStatusError as exc:
                raise ExternalServiceError(f"Geocoder returned HTTP {exc.response.status_code}") from exc
            except (httpx.HTTPError, ValueError) as exc:
                raise ExternalServiceError(f"Geocoder unavailable: {exc}") from exc
            finally:
                self.state["last"] = time.monotonic()
                logger.info("geocoder %s took %.0f ms", path, (time.perf_counter() - started) * 1000)

    async def search(self, query: str, limit: int) -> list[Place]:
        key = ("search", query.strip().lower(), limit)
        hit, value = self.cache.get(key)
        if hit:
            return value
        params: dict[str, Any] = {"q": query, "limit": limit, "addressdetails": 0}
        if self.countries:
            params["countrycodes"] = self.countries
        data = await self._get("search", params)
        if not isinstance(data, list):
            raise UpstreamBadResponseError("Geocoder returned an unexpected response")
        places = [parse_place(item) for item in data]
        self.cache.put(key, places)
        return places

    async def reverse(self, lat: float, lon: float) -> Place | None:
        key = ("reverse", round(lat, 5), round(lon, 5))
        hit, value = self.cache.get(key)
        if hit:
            return value
        data = await self._get("reverse", {"lat": lat, "lon": lon, "zoom": 18})
        if not isinstance(data, dict):
            raise UpstreamBadResponseError("Geocoder returned an unexpected response")
        place = None if data.get("error") else parse_place(data)
        self.cache.put(key, place)
        return place
