import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class TrustedContact(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    phone: str | None = Field(None, pattern=r"^\+?[0-9 ]{7,20}$")
    email: str | None = Field(None, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class RiderCreate(BaseModel):
    display_name: str = Field(..., min_length=1, max_length=80, examples=["Ravi"])
    phone: str | None = Field(None, pattern=r"^\+?[0-9 ]{7,20}$")
    language: str = Field("hi", pattern=r"^(hi|en)$")
    riding_speed_kmh: int = Field(30, ge=5, le=80)
    home_zone_id: str | None = Field(None, examples=["noida-sec-62"])
    trusted_contact: TrustedContact | None = None


class RiderUpdate(BaseModel):
    display_name: str | None = Field(None, min_length=1, max_length=80)
    phone: str | None = Field(None, pattern=r"^\+?[0-9 ]{7,20}$")
    language: str | None = Field(None, pattern=r"^(hi|en)$")
    riding_speed_kmh: int | None = Field(None, ge=5, le=80)
    home_zone_id: str | None = None


class RiderOut(BaseModel):
    id: uuid.UUID
    display_name: str
    phone: str | None
    language: str
    riding_speed_kmh: int
    home_zone_id: str | None
    trusted_contact: TrustedContact | None
    created_at: datetime
    updated_at: datetime


# ---- v0.3: rider access token ---- #
class RiderCreatedOut(RiderOut):
    """Response of POST /riders. `access_token` is shown only here, once. Store it on the device."""

    access_token: str | None = Field(
        None, description="Bearer token for the voice and safety endpoints (v0.3). Shown once."
    )


class AccessTokenOut(BaseModel):
    rider_id: uuid.UUID
    access_token: str
    token_type: str = "bearer"
    note: str = "Shown once. Send as 'Authorization: Bearer <token>' to the voice and safety endpoints."
