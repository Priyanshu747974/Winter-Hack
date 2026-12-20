import uuid
from datetime import date, datetime

from pydantic import BaseModel, Field

from app.schemas.common import Hazard, LocationOut, RiskLevel
from app.schemas.risk import RiskScore


class TimeWindow(BaseModel):
    start: datetime
    end: datetime = Field(..., description="Exclusive end (start of the next hour)")
    hours: int
    level: RiskLevel | None = None
    dominant: Hazard | None = None
    label: str


class DangerousHour(BaseModel):
    hour: datetime
    ride_risk: int
    dominant: Hazard
    reasons: list[str]


class ShiftPlanOut(BaseModel):
    location: LocationOut
    shift_date: date = Field(..., description="Date the evening shift starts")
    hours: list[RiskScore]
    best_window: TimeWindow | None
    avoid: list[TimeWindow]
    dangerous_hours: list[DangerousHour]
    summary: str


class ShiftLogCreate(BaseModel):
    rider_id: uuid.UUID | None = Field(None, description="Optional; must be the signed-in rider")
    zone_id: str | None = None
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)
    location_name: str | None = Field(None, max_length=120)
    started_at: datetime | None = Field(None, description="Defaults to now")


class ShiftLogEnd(BaseModel):
    ended_at: datetime | None = Field(None, description="Defaults to now")


class ShiftLogOut(BaseModel):
    id: uuid.UUID
    rider_id: uuid.UUID
    zone_id: str | None
    lat: float | None = None
    lon: float | None = None
    location_name: str | None = None
    started_at: datetime
    ended_at: datetime | None
    worst_level: RiskLevel | None
    worst_ride_risk: int | None
    conditions: dict | None

    model_config = {"from_attributes": True}
