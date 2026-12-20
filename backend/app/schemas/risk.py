from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.common import Hazard, LocationOut, RiskLevel


class RiskInputsOut(BaseModel):
    visibility_m: float | None = None
    temp_c: float | None = None
    wind_kmh: float | None = None
    humidity_pct: float | None = None
    rain_6h_mm: float | None = None
    snowfall_cm: float | None = None
    freezing_level_m: float | None = None
    pm25: float | None = None
    elevation_m: float | None = None
    grade_pct: float | None = None
    hill_mode: bool | None = None
    closure_reported: bool = False


class HazardScores(BaseModel):
    fog: int = Field(..., ge=0, le=100)
    chill: int = Field(..., ge=0, le=100)
    ice: int = Field(..., ge=0, le=100)
    snow: int = Field(..., ge=0, le=100)
    air: int = Field(..., ge=0, le=100)


class RiskScore(BaseModel):
    valid_hour: datetime | None
    inputs: RiskInputsOut
    feels_like_riding_c: float | None = Field(None, description="Wind chill at wind + riding speed")
    scores: HazardScores
    ride_risk: int = Field(..., ge=0, le=100, description="max of the five hazard scores")
    level: RiskLevel
    dominant: Hazard
    reasons: list[str]
    recommended_speed_kmh: int | None = Field(
        None, ge=0, le=80, description="Condition-based safe riding speed limit (km/h)"
    )
    speed_advice: str | None = None


class CurrentRiskOut(BaseModel):
    location: LocationOut
    risk: RiskScore


class HourlyRiskOut(BaseModel):
    location: LocationOut
    hours: list[RiskScore]


class HazardExplanation(BaseModel):
    hazard: Hazard
    score: int
    level: RiskLevel
    reason: str | None
    method: str
    thresholds: dict[str, float]


class RiskExplanationOut(BaseModel):
    location: LocationOut
    valid_hour: datetime | None
    ride_risk: int
    level: RiskLevel
    dominant: Hazard
    summary: str
    hazards: list[HazardExplanation]
    disclaimer: str


class CompareEntry(BaseModel):
    location: LocationOut
    risk: RiskScore


class CompareOut(BaseModel):
    valid_hour: datetime | None
    entries: list[CompareEntry]
    safer: str | None = Field(None, description="Name of the safer location, or null if equal")
    summary: str


class MethodologyOut(BaseModel):
    formula: str
    levels: dict[str, str]
    hazards: dict[str, str]
    thresholds: dict
    disclaimer: str
