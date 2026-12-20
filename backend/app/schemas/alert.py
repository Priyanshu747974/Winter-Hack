import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, Field


class AlertTrigger(StrEnum):
    stillness = "stillness"  # phone still too long in fog/ice
    hard_stop = "hard_stop"  # sudden deceleration
    manual = "manual"  # rider pressed SOS
    missed_checkin = "missed_checkin"  # v0.3: no answer to a safety check-in


class AlertStatus(StrEnum):
    pending = "pending"  # created, contact not notified (no contact on file)
    notified = "notified"  # notification handed to the notifier
    acknowledged = "acknowledged"  # contact saw it
    resolved = "resolved"  # rider is safe
    cancelled = "cancelled"  # false alarm (rider answered "Main theek hoon")


class AlertCreate(BaseModel):
    rider_id: uuid.UUID | None = Field(None, description="Optional; must be the signed-in rider")
    lat: float = Field(..., ge=-90, le=90)
    lon: float = Field(..., ge=-180, le=180)
    trigger: AlertTrigger = AlertTrigger.manual
    conditions: dict | None = Field(None, description="Optional snapshot, e.g. current risk")


class AlertLocationUpdate(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lon: float = Field(..., ge=-180, le=180)


class AlertStatusUpdate(BaseModel):
    status: AlertStatus


class AlertOut(BaseModel):
    id: uuid.UUID
    rider_id: uuid.UUID
    trigger: AlertTrigger
    status: AlertStatus
    last_lat: float
    last_lon: float
    last_seen_at: datetime
    notified_channel: str | None
    resolved_at: datetime | None
    conditions: dict | None
    created_at: datetime
    updated_at: datetime
    maps_url: str

    model_config = {"from_attributes": True}
