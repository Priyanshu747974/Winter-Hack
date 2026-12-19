"""Open-Meteo integration.

This module only talks to Open-Meteo and turns its JSON into clean Python
objects (`HourlyWeather`). It contains no risk logic.

APIs used (free, no key):
  * Forecast:     visibility, temperature, humidity, wind, rain, snowfall, freezing level
  * Air quality:  PM2.5
  * Elevation:    terrain height for route points

Several locations are fetched in one request by passing comma-separated
coordinates. Results are cached in memory for `weather_cache_ttl_s` seconds.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Any, Protocol
from zoneinfo import ZoneInfo

import httpx
from pydantic import BaseModel, ValidationError

from app.core.config import Settings
from app.core.errors import ExternalServiceError

logger = logging.getLogger(__name__)

FORECAST_VARS = [
    "temperature_2m",
    "relative_humidity_2m",
    "precipitation",
    "rain",
    "snowfall",
    "visibility",
    "wind_speed_10m",
    "freezing_level_height",
    "apparent_temperature",  # added for route segments (informational, not scored)
]


@dataclass(frozen=True)
class HourlyWeather:
    time: datetime  # timezone-aware (Asia/Kolkata)
    temp_c: float | None
    humidity_pct: float | None
    precip_mm: float | None
    rain_mm: float | None
    snowfall_cm: float | None
    visibility_m: float | None
    wind_kmh: float | None
    freezing_level_m: float | None
    rain_6h_mm: float | None = None  # filled in after parsing
    pm25: float | None = None  # filled in from the air-quality API
    apparent_temp_c: float | None = None  # Open-Meteo "feels like" (informational)
    us_aqi: float | None = None  # US AQI from the air-quality API (informational)


Point = tuple[float, float]  # (lat, lon)


class WeatherProvider(Protocol):
    """Anything that can return hourly weather for a list of points.

    The API layer depends on this protocol, so tests can plug in a fake.
    """

    async def get_hourly(self, points: list[Point]) -> list[list[HourlyWeather]]: ...

    async def get_elevations(self, points: list[Point]) -> list[float]: ...


# --------------------------------------------------------------------------- #
# Response validation
# --------------------------------------------------------------------------- #
class _Hourly(BaseModel):
    time: list[str]
    model_config = {"extra": "allow"}


class _LocationResponse(BaseModel):
    latitude: float
    longitude: float
    timezone: str | None = None
    hourly: _Hourly


class _ElevationResponse(BaseModel):
    elevation: list[float]


def _as_list(payload: Any) -> list[Any]:
    """Open-Meteo returns an object for one location and a list for several."""
    return payload if isinstance(payload, list) else [payload]


def _series(hourly: _Hourly, name: str, n: int) -> list[float | None]:
    values = getattr(hourly, name, None) or (hourly.model_extra or {}).get(name)
    if values is None:
        return [None] * n
    if len(values) != n:
        raise ExternalServiceError(f"Open-Meteo returned a malformed '{name}' series")
    return [None if v is None else float(v) for v in values]


def parse_forecast(payload: Any, tz: ZoneInfo) -> list[list[HourlyWeather]]:
    """Turn a forecast response (one or many locations) into HourlyWeather lists."""
    try:
        locations = [_LocationResponse.model_validate(item) for item in _as_list(payload)]
    except ValidationError as exc:
        raise ExternalServiceError(f"Unexpected Open-Meteo forecast response: {exc.errors()[:1]}") from exc

    result: list[list[HourlyWeather]] = []
    for loc in locations:
        n = len(loc.hourly.time)
        cols = {name: _series(loc.hourly, name, n) for name in FORECAST_VARS}
        hours = [
            HourlyWeather(
                time=datetime.fromisoformat(loc.hourly.time[i]).replace(tzinfo=tz),
                temp_c=cols["temperature_2m"][i],
                humidity_pct=cols["relative_humidity_2m"][i],
                precip_mm=cols["precipitation"][i],
                rain_mm=cols["rain"][i],
                snowfall_cm=cols["snowfall"][i],
                visibility_m=cols["visibility"][i],
                wind_kmh=cols["wind_speed_10m"][i],
                freezing_level_m=cols["freezing_level_height"][i],
                apparent_temp_c=cols["apparent_temperature"][i],
            )
            for i in range(n)
        ]
        result.append(add_rain_6h(hours))
    return result


def add_rain_6h(hours: list[HourlyWeather]) -> list[HourlyWeather]:
    """Fill `rain_6h_mm`: total precipitation in the 6 hours before each hour."""
    out: list[HourlyWeather] = []
    for i, h in enumerate(hours):
        window = [x.precip_mm for x in hours[max(0, i - 6) : i] if x.precip_mm is not None]
        out.append(replace(h, rain_6h_mm=round(sum(window), 2) if i > 0 else None))
    return out


def parse_air_quality(payload: Any, variable: str = "pm2_5") -> list[dict[str, float | None]]:
    """Return, per location, a map of ISO hour string -> PM2.5 (or another air variable)."""
    try:
        locations = [_LocationResponse.model_validate(item) for item in _as_list(payload)]
    except ValidationError as exc:
        raise ExternalServiceError("Unexpected Open-Meteo air-quality response") from exc
    maps: list[dict[str, float | None]] = []
    for loc in locations:
        pm = _series(loc.hourly, variable, len(loc.hourly.time))
        maps.append(dict(zip(loc.hourly.time, pm, strict=True)))
    return maps


def merge_air(
    hours: list[HourlyWeather],
    pm_by_time: dict[str, float | None],
    aqi_by_time: dict[str, float | None] | None = None,
) -> list[HourlyWeather]:
    aqi = aqi_by_time or {}
    return [
        replace(
            h,
            pm25=pm_by_time.get(h.time.strftime("%Y-%m-%dT%H:%M")),
            us_aqi=aqi.get(h.time.strftime("%Y-%m-%dT%H:%M")),
        )
        for h in hours
    ]


# --------------------------------------------------------------------------- #
# Service
# --------------------------------------------------------------------------- #
class OpenMeteoWeatherService:
    """Async client for Open-Meteo with a small in-memory cache."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self.settings = settings
        self.client = client
        self.tz = ZoneInfo(settings.timezone)
        self._cache: dict[Point, tuple[float, list[HourlyWeather]]] = {}

    # ----- public API ----------------------------------------------------- #
    async def get_hourly(self, points: list[Point]) -> list[list[HourlyWeather]]:
        """Hourly weather (yesterday, today, next 2 days) for each point."""
        if not points:
            return []
        keys = [(round(lat, 4), round(lon, 4)) for lat, lon in points]
        now = time.monotonic()
        missing = [k for k in dict.fromkeys(keys) if not self._fresh(k, now)]

        # Open-Meteo accepts many coordinates per call; chunk to stay polite.
        for i in range(0, len(missing), 50):
            chunk = missing[i : i + 50]
            data = await self._fetch_chunk(chunk)
            for key, hours in zip(chunk, data, strict=True):
                self._cache[key] = (now, hours)

        return [self._cache[k][1] for k in keys]

    async def get_elevations(self, points: list[Point]) -> list[float]:
        """Terrain elevation in metres for up to 100 points per call."""
        out: list[float] = []
        for i in range(0, len(points), 100):
            chunk = points[i : i + 100]
            params = {
                "latitude": ",".join(f"{p[0]:.5f}" for p in chunk),
                "longitude": ",".join(f"{p[1]:.5f}" for p in chunk),
            }
            payload = await self._get_json(self.settings.open_meteo_elevation_url, params, "elevation")
            try:
                out.extend(_ElevationResponse.model_validate(payload).elevation)
            except ValidationError as exc:
                raise ExternalServiceError("Unexpected Open-Meteo elevation response") from exc
        return out

    # ----- internals ------------------------------------------------------ #
    def _fresh(self, key: Point, now: float) -> bool:
        hit = self._cache.get(key)
        return hit is not None and now - hit[0] < self.settings.weather_cache_ttl_s

    async def _fetch_chunk(self, chunk: list[Point]) -> list[list[HourlyWeather]]:
        coords = {
            "latitude": ",".join(f"{lat:.4f}" for lat, _ in chunk),
            "longitude": ",".join(f"{lon:.4f}" for _, lon in chunk),
            "timezone": self.settings.timezone,
        }
        forecast_params = {
            **coords,
            "hourly": ",".join(FORECAST_VARS),
            "past_days": 1,
            "forecast_days": 3,
            "wind_speed_unit": "kmh",
        }
        air_params = {**coords, "hourly": "pm2_5,us_aqi", "past_days": 1, "forecast_days": 3}

        forecast_task = self._get_json(self.settings.open_meteo_forecast_url, forecast_params, "forecast")
        air_task = self._get_json(self.settings.open_meteo_air_url, air_params, "air quality")
        forecast_payload, air_payload = await asyncio.gather(forecast_task, air_task, return_exceptions=True)

        if isinstance(forecast_payload, BaseException):
            raise forecast_payload  # weather is essential
        per_location = parse_forecast(forecast_payload, self.tz)

        if isinstance(air_payload, BaseException):
            # Air quality is optional: keep going with pm25 = None.
            logger.warning("Air-quality fetch failed, continuing without PM2.5: %s", air_payload)
            return per_location
        try:
            pm_maps = parse_air_quality(air_payload)
            aqi_maps = parse_air_quality(air_payload, "us_aqi")
        except ExternalServiceError as exc:
            logger.warning("%s; continuing without PM2.5", exc.detail)
            return per_location
        return [merge_air(h, pm, aqi) for h, pm, aqi in zip(per_location, pm_maps, aqi_maps, strict=True)]

    async def _get_json(self, url: str, params: dict[str, Any], label: str) -> Any:
        started = time.perf_counter()
        try:
            resp = await self.client.get(url, params=params, timeout=self.settings.http_timeout_s)
            resp.raise_for_status()
            payload = resp.json()
        except httpx.TimeoutException as exc:
            raise ExternalServiceError(f"Open-Meteo {label} request timed out") from exc
        except httpx.HTTPStatusError as exc:
            raise ExternalServiceError(
                f"Open-Meteo {label} returned HTTP {exc.response.status_code}"
            ) from exc
        except (httpx.HTTPError, ValueError) as exc:
            raise ExternalServiceError(f"Could not reach Open-Meteo {label}: {exc}") from exc
        finally:
            logger.info(
                "open-meteo %s took %.0f ms",
                label,
                (time.perf_counter() - started) * 1000,
            )
        if isinstance(payload, dict) and payload.get("error"):
            raise ExternalServiceError(f"Open-Meteo {label} error: {payload.get('reason')}")
        return payload
