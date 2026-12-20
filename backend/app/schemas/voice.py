"""Schemas for Hindi voice warnings and voice hazard reports (v0.3)."""

import uuid
from enum import StrEnum

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import RiskLevel
from app.schemas.hazard import HazardType, OwnHazardOut


class Language(StrEnum):
    hi = "hi"
    en = "en"


class ClientScores(BaseModel):
    """Hazard scores the frontend already received from /risk or /route/alternatives."""

    fog: int = Field(0, ge=0, le=100)
    chill: int = Field(0, ge=0, le=100)
    ice: int = Field(0, ge=0, le=100)
    snow: int = Field(0, ge=0, le=100)
    air: int = Field(0, ge=0, le=100)


class VoiceWarningRequest(BaseModel):
    """Give ONE source of risk: `scores` (already computed), or `zone`, or `lat`+`lon`
    (the backend asks the existing risk service). `route_level` adds the route warning."""

    zone: str | None = Field(None, examples=["noida"])
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)
    scores: ClientScores | None = None
    route_level: RiskLevel | None = Field(None, description="Overall level of the route the rider chose")
    language: Language | None = None
    include_audio: bool = True


class AudioRef(BaseModel):
    audio_id: str
    url: str
    content_type: str = "audio/mpeg"
    provider: str  # mock | polly | cache
    cached: bool


class SpokenText(BaseModel):
    key: str
    text: str
    language: Language
    audio: AudioRef | None = None
    fallback: str | None = Field(
        None, description="'speech_synthesis' when no audio could be made: speak `text` in the browser"
    )


class VoiceWarning(SpokenText):
    hazard: str  # fog | chill | ice | snow | air | route
    score: int | None = None


class VoiceWarningResponse(BaseModel):
    risk_source: str  # client | computed
    ride_risk: int | None = None
    level: RiskLevel | None = None
    warnings: list[VoiceWarning]
    suppressed: list[str] = Field(default_factory=list, description="Keys skipped by the repeat cooldown")


class PhraseOut(SpokenText):
    pass


# ---- voice hazard reports ---- #
class TranscriptIn(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=280, examples=["आगे सड़क पर बड़ा गड्ढा है"])
    lat: float = Field(..., ge=-90, le=90)
    lon: float = Field(..., ge=-180, le=180)

    @field_validator("transcript")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        v = " ".join(v.split())
        if not any(ch.isalnum() for ch in v):
            raise ValueError("transcript has no words")
        return v


class CategoryCandidate(BaseModel):
    category: HazardType
    label_hi: str
    matched: list[str]


class HazardParseOut(BaseModel):
    transcript: str
    suggested_category: HazardType
    confidence: float = Field(..., ge=0, le=1)
    alternatives: list[CategoryCandidate]
    matched: list[str]
    needs_confirmation: bool = True
    confirmation: SpokenText
    lat: float
    lon: float


class VoiceHazardSubmit(TranscriptIn):
    category: HazardType = Field(..., description="The category the rider confirmed or corrected")
    confirmed: bool = Field(..., description="Must be true: the rider checked the category")
    severity: int = Field(2, ge=1, le=3)
    session_id: uuid.UUID | None = None


class VoiceHazardOut(BaseModel):
    hazard: OwnHazardOut
    corrected: bool = Field(..., description="True if the rider changed the suggested category")
    suggested_category: HazardType
    confirmation: SpokenText


class ObstacleAlertIn(BaseModel):
    category: str = Field(..., min_length=1, max_length=32, examples=["truck"])
    distance_m: float | None = Field(None, ge=0, le=20_000)
    low_visibility: bool = False
    language: Language = Language.hi
