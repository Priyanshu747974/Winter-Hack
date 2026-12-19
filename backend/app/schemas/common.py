"""Shared Pydantic types."""

from enum import StrEnum

from pydantic import BaseModel, Field


class RiskLevel(StrEnum):
    green = "green"
    amber = "amber"
    red = "red"


class Hazard(StrEnum):
    fog = "fog"
    chill = "chill"
    ice = "ice"
    snow = "snow"
    air = "air"


class Coordinates(BaseModel):
    lat: float = Field(..., ge=-90, le=90, examples=[28.627])
    lon: float = Field(..., ge=-180, le=180, examples=[77.3727])


class LocationOut(BaseModel):
    zone_id: str | None = Field(None, description="Seeded zone id, if the location is a known zone")
    name: str
    lat: float
    lon: float
    elevation_m: float | None = None
    is_hill: bool = False


class Message(BaseModel):
    detail: str
