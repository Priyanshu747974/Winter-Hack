import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.common import NormalizedEmail, NormalizedPhone, TrimmedStr


class TrustedContact(BaseModel):
    name: TrimmedStr = Field(..., min_length=1, max_length=80)
    phone: NormalizedPhone = Field(..., examples=["+919876543210"])
    email: NormalizedEmail | None = Field(None, max_length=254)


class TrustedContactOut(BaseModel):
    name: str
    phone: str | None = None
    email: str | None = None


class RiderCreate(BaseModel):
    display_name: TrimmedStr = Field(..., min_length=1, max_length=80, examples=["Ravi"])
    phone: NormalizedPhone = Field(..., examples=["+919876543210"])
    pin: str | None = Field(None, pattern=r"^[0-9]{4,6}$", description="Optional 4-6 digit sign-in PIN")
    language: str = Field("hi", pattern=r"^(hi|en)$")
    riding_speed_kmh: int = Field(30, ge=5, le=80)
    home_zone_id: str | None = Field(None, examples=["noida-sec-62"])
    trusted_contact: TrustedContact | None = None


class RiderUpdate(BaseModel):
    display_name: TrimmedStr | None = Field(None, min_length=1, max_length=80)
    phone: NormalizedPhone | None = None
    pin: str | None = Field(None, pattern=r"^[0-9]{4,6}$", description="Set or update 4-6 digit sign-in PIN")
    language: str | None = Field(None, pattern=r"^(hi|en)$")
    riding_speed_kmh: int | None = Field(None, ge=5, le=80)
    home_zone_id: str | None = None


class RiderLogin(BaseModel):
    phone: NormalizedPhone = Field(..., examples=["+919876543210"])
    pin: str = Field(..., pattern=r"^[0-9]{4,6}$")


class RiderOut(BaseModel):
    id: uuid.UUID
    display_name: str
    phone: str | None
    has_pin: bool = False
    language: str
    riding_speed_kmh: int
    home_zone_id: str | None
    trusted_contact: TrustedContactOut | None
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
