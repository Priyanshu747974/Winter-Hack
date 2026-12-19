"""Schemas for trusted contacts and notification events (v0.3)."""

import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, Field, model_validator


class ContactChannel(StrEnum):
    email = "email"
    sms = "sms"


class NotifyOn(StrEnum):
    missed_checkin = "missed_checkin"
    inactivity = "inactivity"
    manual_sos = "manual_sos"


EMAIL_RE = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
E164_RE = r"^\+[1-9][0-9]{7,14}$"


class ContactCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    relationship: str | None = Field(None, max_length=40, examples=["brother"])
    channel: ContactChannel = ContactChannel.email
    email: str | None = Field(None, max_length=254, pattern=EMAIL_RE)
    phone: str | None = Field(None, pattern=E164_RE, description="E.164, e.g. +919876543210 (SMS only)")
    notify_on: list[NotifyOn] = Field(default_factory=lambda: list(NotifyOn))
    consent: bool = Field(..., description="Rider confirms this person may be notified (required: true)")

    @model_validator(mode="after")
    def _destination(self):
        if self.channel == ContactChannel.email and not self.email:
            raise ValueError("email is required for channel 'email'")
        if self.channel == ContactChannel.sms and not self.phone:
            raise ValueError("phone is required for channel 'sms'")
        if not self.notify_on:
            raise ValueError("notify_on must name at least one event")
        return self


class ContactUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=80)
    relationship: str | None = Field(None, max_length=40)
    notify_on: list[NotifyOn] | None = Field(None, min_length=1)
    is_active: bool | None = None


class ContactOut(BaseModel):
    id: uuid.UUID
    name: str
    relationship: str | None
    channel: ContactChannel
    destination_masked: str
    verification_status: str
    notify_on: list[NotifyOn]
    consent_at: datetime
    consent_version: str
    is_active: bool
    created_at: datetime
    updated_at: datetime
    note: str | None = None


class NotificationOut(BaseModel):
    id: uuid.UUID
    type: str
    channel: str
    status: str
    delivery_confirmed: bool
    contact_id: uuid.UUID | None
    contact_name: str | None
    destination_masked: str | None
    session_id: uuid.UUID | None
    checkin_id: uuid.UUID | None
    alert_id: uuid.UUID | None
    provider: str | None
    provider_message_id: str | None
    attempts: int
    last_error: str | None
    next_attempt_at: datetime | None
    accepted_at: datetime | None
    created_at: datetime
    updated_at: datetime
    status_note: str


class ContactTestOut(BaseModel):
    notification: NotificationOut
