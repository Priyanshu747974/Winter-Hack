"""Synthetic Open-Meteo responses for tests.

These are NOT real observations. They are hand-made nights that exercise
the risk engine: a foggy, polluted Noida night and a wet, freezing Shimla
night. Payloads use the exact Open-Meteo JSON shape so the real parser is
tested too.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any


def _noida(hour: int) -> dict[str, float]:
    fog = 0 <= hour <= 6  # dense fog after midnight
    return {
        "temperature_2m": 6.0 if fog else 11.0,
        "relative_humidity_2m": 97 if fog else 70,
        "precipitation": 0.0,
        "rain": 0.0,
        "snowfall": 0.0,
        "visibility": 80.0 if fog else (400.0 if hour in (22, 23) else 4000.0),
        "wind_speed_10m": 8.0 if fog else 6.0,
        "freezing_level_height": 3200.0,
        "pm2_5": 270.0 if fog else 120.0,
    }


def _shimla(hour: int) -> dict[str, float]:
    night = hour >= 21 or hour <= 7
    return {
        "temperature_2m": -1.0 if night else 6.0,
        "relative_humidity_2m": 93 if night else 70,
        "precipitation": 1.2 if hour in (17, 18, 19) else 0.0,
        "rain": 1.2 if hour in (17, 18, 19) else 0.0,
        "snowfall": 0.3 if hour in (3, 4) else 0.0,
        "visibility": 6000.0,
        "wind_speed_10m": 12.0,
        "freezing_level_height": 1800.0 if night else 2600.0,
        "pm2_5": 25.0,
    }


SCENARIOS = {"noida": _noida, "shimla": _shimla}
FORECAST_VARS = [
    "temperature_2m",
    "relative_humidity_2m",
    "precipitation",
    "rain",
    "snowfall",
    "visibility",
    "wind_speed_10m",
    "freezing_level_height",
]


def scenario_for(lat: float) -> str:
    return "shimla" if lat > 30 else "noida"


def _times(start: date, days: int) -> list[datetime]:
    t0 = datetime.combine(start, datetime.min.time())
    return [t0 + timedelta(hours=i) for i in range(days * 24)]


def forecast_payload(points: list[tuple[float, float]], start: date, days: int = 4) -> Any:
    out = []
    for lat, lon in points:
        fn = SCENARIOS[scenario_for(lat)]
        times = _times(start, days)
        rows = [fn(t.hour) for t in times]
        out.append(
            {
                "latitude": lat,
                "longitude": lon,
                "timezone": "Asia/Kolkata",
                "hourly": {"time": [t.strftime("%Y-%m-%dT%H:%M") for t in times]}
                | {v: [r[v] for r in rows] for v in FORECAST_VARS},
            }
        )
    return out[0] if len(out) == 1 else out


def air_payload(points: list[tuple[float, float]], start: date, days: int = 4) -> Any:
    out = []
    for lat, lon in points:
        fn = SCENARIOS[scenario_for(lat)]
        times = _times(start, days)
        out.append(
            {
                "latitude": lat,
                "longitude": lon,
                "hourly": {
                    "time": [t.strftime("%Y-%m-%dT%H:%M") for t in times],
                    "pm2_5": [fn(t.hour)["pm2_5"] for t in times],
                },
            }
        )
    return out[0] if len(out) == 1 else out
