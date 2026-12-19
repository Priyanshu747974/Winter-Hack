"""Schemas for safety sessions, check-ins and location updates (v0.3)."""

import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, Field

from app.schemas.voice import AudioRef


class SessionStatus(StrEnum):
    active = "active"
    paused = "paused"
    on_break = "on_break"
    escalated = "escalated"
    ended = "ended"


class CheckinStatus(StrEnum):
    scheduled = "scheduled"
    prompted = "prompted"
    reminded = "reminded"
    confirmed = "confirmed"
    escalated = "escalated"
    cancelled = "cancelled"


class SessionStart(BaseModel):
    consent_location: bool = Field(
        ..., description="Rider agrees that location is checked during this session (required: true)"
    )
    consent_notify_contacts: bool = Field(
        False, description="Rider agrees that trusted contacts may be notified if they do not respond"
    )
    shift_log_id: uuid.UUID | None = None
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)


class PauseIn(BaseModel):
    minutes: int = Field(..., ge=1, le=240)


class CheckinOut(BaseModel):
    id: uuid.UUID
    session_id: uuid.UUID
    kind: str
    status: CheckinStatus
    scheduled_for: datetime
    prompted_at: datetime | None
    reminded_at: datetime | None
    respond_by: datetime | None
    responded_at: datetime | None
    escalated_at: datetime | None
    message: str | None = None
    prompt_audio: AudioRef | None = None

    model_config = {"from_attributes": True}


class SessionOut(BaseModel):
    id: uuid.UUID
    rider_id: uuid.UUID
    shift_log_id: uuid.UUID | None
    status: SessionStatus
    started_at: datetime
    ended_at: datetime | None
    paused_until: datetime | None
    checkin_interval_min: float
    next_checkin_at: datetime | None
    last_confirmed_at: datetime | None
    last_lat: float | None
    last_lon: float | None
    last_location_at: datetime | None
    last_movement_at: datetime | None
    consent_location_at: datetime
    consent_notify_at: datetime | None
    open_checkin: CheckinOut | None = None
    notifiable_contacts: int = 0
    warnings: list[str] = Field(default_factory=list)
    disclaimer: str = (
        "Night Rider is a safety monitoring assistant, not an emergency service. "
        "It cannot detect accidents. In an emergency call 112."
    )


class LocationUpdate(BaseModel):
    session_id: uuid.UUID | None = Field(None, description="Default: the rider's open session")
    lat: float = Field(..., ge=-90, le=90)
    lon: float = Field(..., ge=-180, le=180)
    accuracy_m: float | None = Field(None, ge=0, le=100_000)
    speed_kmh: float | None = Field(None, ge=0, le=250)
    moving: bool | None = Field(None, description="Device motion sensor says the rider is moving")
    recorded_at: datetime | None = None


class LocationUpdateOut(BaseModel):
    session_id: uuid.UUID
    session_status: SessionStatus
    accepted: bool
    moved: bool
    stationary_min: float | None
    inactivity_threshold_min: float
    concern: str  # none | possible_inactivity
    open_checkin: CheckinOut | None = None
    note: str | None = None


class AuditEventOut(BaseModel):
    id: int
    event_type: str
    data: dict | None
    created_at: datetime

    model_config = {"from_attributes": True}


class SweepOut(BaseModel):
    resumed: int
    prompted: int
    reminded: int
    escalated: int
    inactivity_checks: int
    notifications_sent: int
    notifications_failed: int
