"""Glue between weather data and the risk engine.

Fetches weather through a `WeatherProvider`, turns each hour into
`RiskInputs`, scores it with the pure risk engine, and converts the result to
API schemas. No database access here (routes call repositories for that).
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.config import Settings
from app.core.errors import NotFoundError, ValidationFailedError
from app.core.zones import get_zone
from app.schemas.common import LocationOut
from app.schemas.risk import HazardScores, RiskInputsOut, RiskScore
from app.schemas.weather import WeatherHour
from app.services import risk_engine as engine
from app.services.weather_service import HourlyWeather, WeatherProvider


@dataclass(frozen=True)
class ResolvedLocation:
    zone_id: str | None
    name: str
    lat: float
    lon: float
    elevation_m: float | None
    is_hill: bool

    def to_schema(self) -> LocationOut:
        return LocationOut(**asdict(self))


def resolve_location(
    zone: str | None,
    lat: float | None,
    lon: float | None,
    hill_mode: bool | None = None,
) -> ResolvedLocation:
    """Accept either a zone id/alias ("noida", "shimla-mall-road") or lat+lon."""
    if zone:
        z = get_zone(zone)
        if z is None:
            raise NotFoundError(f"Unknown zone '{zone}'. See GET /api/v1/zones.")
        return ResolvedLocation(
            z.id,
            z.name,
            z.lat,
            z.lon,
            z.elevation_m,
            z.is_hill if hill_mode is None else hill_mode,
        )
    if lat is None or lon is None:
        raise ValidationFailedError("Give either 'zone' or both 'lat' and 'lon'.")
    return ResolvedLocation(None, f"{lat:.4f}, {lon:.4f}", lat, lon, None, bool(hill_mode))


def current_hour(tz: ZoneInfo) -> datetime:
    return datetime.now(tz).replace(minute=0, second=0, microsecond=0)


def inputs_from_weather(
    hw: HourlyWeather,
    *,
    elevation_m: float | None = None,
    grade_pct: float | None = None,
    hill_mode: bool | None = None,
    closure_reported: bool = False,
    riding_speed_kmh: float | None = None,
) -> engine.RiskInputs:
    return engine.RiskInputs(
        visibility_m=hw.visibility_m,
        temp_c=hw.temp_c,
        wind_kmh=hw.wind_kmh,
        humidity_pct=hw.humidity_pct,
        rain_6h_mm=hw.rain_6h_mm,
        snowfall_cm=hw.snowfall_cm,
        freezing_level_m=hw.freezing_level_m,
        pm25=hw.pm25,
        elevation_m=elevation_m,
        grade_pct=grade_pct,
        hill_mode=hill_mode,
        closure_reported=closure_reported,
        riding_speed_kmh=riding_speed_kmh,
    )


def assessment_to_schema(a: engine.RiskAssessment) -> RiskScore:
    i = a.inputs
    return RiskScore(
        valid_hour=a.valid_hour,
        inputs=RiskInputsOut(
            visibility_m=i.visibility_m,
            temp_c=i.temp_c,
            wind_kmh=i.wind_kmh,
            humidity_pct=i.humidity_pct,
            rain_6h_mm=i.rain_6h_mm,
            snowfall_cm=i.snowfall_cm,
            freezing_level_m=i.freezing_level_m,
            pm25=i.pm25,
            elevation_m=i.elevation_m,
            grade_pct=i.grade_pct,
            hill_mode=i.hill_mode,
            closure_reported=i.closure_reported,
        ),
        feels_like_riding_c=a.feels_like_riding_c,
        scores=HazardScores(**a.scores),
        ride_risk=a.ride_risk,
        level=a.level.value,
        dominant=a.dominant,
        reasons=a.reasons,
        recommended_speed_kmh=a.recommended_speed_kmh,
        speed_advice=a.speed_advice,
    )


def weather_to_schema(hw: HourlyWeather) -> WeatherHour:
    return WeatherHour(**asdict(hw))


class RiskService:
    def __init__(self, weather: WeatherProvider, settings: Settings) -> None:
        self.weather = weather
        self.settings = settings
        self.tz = ZoneInfo(settings.timezone)

    def is_baseline(self, hill_mode: bool | None, riding_speed_kmh: float | None) -> bool:
        """True when a score describes the zone itself and may be stored for everybody.

        Scores for one rider's own speed or a forced hill mode are answered, not stored."""
        default = self.settings.risk.chill.riding_speed_kmh
        return hill_mode is None and (riding_speed_kmh is None or riding_speed_kmh == default)

    async def weather_hours(self, loc: ResolvedLocation) -> list[HourlyWeather]:
        (hours,) = await self.weather.get_hourly([(loc.lat, loc.lon)])
        return hours

    @staticmethod
    def slice_hours(hours: list[HourlyWeather], start: datetime, count: int) -> list[HourlyWeather]:
        """Return `count` consecutive hours starting at `start` (must all exist)."""
        end = start + timedelta(hours=count)
        picked = [h for h in hours if start <= h.time < end]
        if len(picked) < count:
            raise ValidationFailedError(
                "Requested hours are outside the available forecast "
                f"({hours[0].time:%Y-%m-%d %H:%M} to {hours[-1].time:%Y-%m-%d %H:%M})."
                if hours
                else "No forecast data available."
            )
        return picked

    def assess_hour(
        self,
        hw: HourlyWeather,
        loc: ResolvedLocation,
        riding_speed_kmh: float | None = None,
    ) -> engine.RiskAssessment:
        inputs = inputs_from_weather(
            hw,
            elevation_m=loc.elevation_m,
            hill_mode=loc.is_hill,
            riding_speed_kmh=riding_speed_kmh,
        )
        return engine.assess(inputs, self.settings.risk, valid_hour=hw.time)

    async def hourly(
        self,
        loc: ResolvedLocation,
        start: datetime,
        count: int,
        riding_speed_kmh: float | None = None,
    ) -> list[engine.RiskAssessment]:
        hours = self.slice_hours(await self.weather_hours(loc), start, count)
        return [self.assess_hour(h, loc, riding_speed_kmh) for h in hours]

    async def current(
        self, loc: ResolvedLocation, riding_speed_kmh: float | None = None
    ) -> engine.RiskAssessment:
        (a,) = await self.hourly(loc, current_hour(self.tz), 1, riding_speed_kmh)
        return a
