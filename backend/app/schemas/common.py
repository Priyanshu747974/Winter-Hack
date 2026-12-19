"""Shared Pydantic types and validators."""

import re
from enum import StrEnum
from typing import Annotated

from pydantic import AfterValidator, BaseModel, BeforeValidator, Field

# Strict phone validation:
# - Indian 10-digit mobile starting with 6-9 (normalized to +91XXXXXXXXXX)
# - Indian E.164: +91 followed by 10 digits starting with 6-9
# - Other international E.164: + followed by [1-9] and 9-14 more digits (10-15 total)
_IN_10_DIGIT_RE = re.compile(r"^[6-9][0-9]{9}$")
_IN_E164_RE = re.compile(r"^\+91[6-9][0-9]{9}$")
_INTL_E164_RE = re.compile(r"^\+[1-9][0-9]{9,14}$")
_PHONE_STRIP_RE = re.compile(r"[\s\-().]+")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def normalize_phone(value: str) -> str:
    """Validate and normalize a phone number to E.164 format (e.g. +919876543210)."""
    if not isinstance(value, str):
        raise ValueError("Phone number must be a string")
    cleaned = _PHONE_STRIP_RE.sub("", value.strip())
    if not cleaned:
        raise ValueError("Phone number is required")
    if _IN_10_DIGIT_RE.match(cleaned):
        return f"+91{cleaned}"
    if cleaned.startswith("+91"):
        if not _IN_E164_RE.match(cleaned):
            raise ValueError("Enter a valid 10-digit Indian mobile number (e.g. +919876543210)")
        return cleaned
    if not _INTL_E164_RE.match(cleaned):
        raise ValueError("Enter a valid phone number (10-digit Indian mobile or E.164 like +919876543210)")
    return cleaned


def normalize_email(value: str) -> str:
    """Trim, lowercase, and validate an email address."""
    if not isinstance(value, str):
        raise ValueError("Email must be a string")
    cleaned = value.strip().lower()
    if not cleaned or len(cleaned) > 254 or not _EMAIL_RE.match(cleaned):
        raise ValueError("Enter a valid email address")
    return cleaned


def _strip_text(value):
    return value.strip() if isinstance(value, str) else value


def _empty_to_none(value):
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


NormalizedPhone = Annotated[str, BeforeValidator(_strip_text), AfterValidator(normalize_phone)]
NormalizedEmail = Annotated[str, BeforeValidator(_empty_to_none), AfterValidator(normalize_email)]
TrimmedStr = Annotated[str, BeforeValidator(_strip_text)]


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
