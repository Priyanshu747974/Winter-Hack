from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import RiskServiceDep
from app.schemas.weather import CurrentWeatherOut, HourlyWeatherOut
from app.services.risk_service import current_hour, resolve_location, weather_to_schema

router = APIRouter(prefix="/weather", tags=["weather"])

ZoneQ = Annotated[
    str | None,
    Query(description="Zone id or alias, e.g. 'noida' or 'shimla-mall-road'"),
]
LatQ = Annotated[float | None, Query(ge=-90, le=90)]
LonQ = Annotated[float | None, Query(ge=-180, le=180)]


@router.get(
    "/current",
    response_model=CurrentWeatherOut,
    summary="Current weather for a location",
)
async def current_weather(
    svc: RiskServiceDep, zone: ZoneQ = None, lat: LatQ = None, lon: LonQ = None
) -> CurrentWeatherOut:
    loc = resolve_location(zone, lat, lon)
    (hour,) = svc.slice_hours(await svc.weather_hours(loc), current_hour(svc.tz), 1)
    return CurrentWeatherOut(location=loc.to_schema(), weather=weather_to_schema(hour))


@router.get("/hourly", response_model=HourlyWeatherOut, summary="Hourly forecast for a location")
async def hourly_weather(
    svc: RiskServiceDep,
    zone: ZoneQ = None,
    lat: LatQ = None,
    lon: LonQ = None,
    hours: Annotated[int, Query(ge=1, le=48)] = 24,
) -> HourlyWeatherOut:
    loc = resolve_location(zone, lat, lon)
    data = svc.slice_hours(await svc.weather_hours(loc), current_hour(svc.tz), hours)
    return HourlyWeatherOut(location=loc.to_schema(), hours=[weather_to_schema(h) for h in data])
