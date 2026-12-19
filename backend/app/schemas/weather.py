from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.common import LocationOut


class WeatherHour(BaseModel):
    time: datetime
    temp_c: float | None = Field(None, description="Air temperature at 2 m (°C)")
    humidity_pct: float | None = None
    wind_kmh: float | None = Field(None, description="Wind speed at 10 m (km/h)")
    visibility_m: float | None = None
    precip_mm: float | None = Field(None, description="Precipitation in this hour (mm)")
    rain_mm: float | None = None
    rain_6h_mm: float | None = Field(None, description="Precipitation in the previous 6 hours (mm)")
    snowfall_cm: float | None = Field(None, description="Snowfall in this hour (cm)")
    freezing_level_m: float | None = None
    pm25: float | None = Field(None, description="PM2.5 (µg/m³)")


class CurrentWeatherOut(BaseModel):
    location: LocationOut
    weather: WeatherHour
    source: str = "open-meteo"


class HourlyWeatherOut(BaseModel):
    location: LocationOut
    hours: list[WeatherHour]
    source: str = "open-meteo"
