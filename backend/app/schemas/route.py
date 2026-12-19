import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.common import Coordinates, Hazard, RiskLevel
from app.schemas.risk import RiskScore


class RouteRiskRequest(BaseModel):
    pickup: Coordinates
    drop: Coordinates
    depart_at: datetime | None = Field(None, description="Defaults to now. Include a timezone offset.")
    riding_speed_kmh: float = Field(30, gt=0, le=80, description="Used for riding wind chill")
    hill_mode: bool | None = Field(
        None,
        description="true = force hill mode, false = force off, null = auto from elevation/slope",
    )
    path: list[Coordinates] | None = Field(
        None,
        description="Optional road geometry (pickup to drop). If given, no routing provider is called.",
        min_length=2,
    )

    departure_time: datetime | None = Field(
        None, description="Alias of depart_at (same meaning); used only when depart_at is not given."
    )

    @field_validator("hill_mode", mode="before")
    @classmethod
    def _hill_mode_words(cls, v: object) -> object:
        # Also accept "auto" / "on" / "off" (same words as /route/alternatives).
        if isinstance(v, str) and v.lower() in ("auto", "on", "off"):
            return {"auto": None, "on": True, "off": False}[v.lower()]
        return v

    @model_validator(mode="after")
    def _not_same_point(self) -> "RouteRiskRequest":
        if (self.pickup.lat, self.pickup.lon) == (self.drop.lat, self.drop.lon):
            raise ValueError("pickup and drop must be different points")
        if self.depart_at is None and self.departure_time is not None:
            self.depart_at = self.departure_time
        return self


class RouteSegment(BaseModel):
    index: int
    km_start: float
    km_end: float
    coords: list[tuple[float, float]] = Field(..., description="[[lat, lon], ...]")
    eta: datetime
    elevation_m: float | None
    grade_pct: float | None
    hill_mode: bool
    risk: RiskScore = Field(..., description="Weather-based risk for this segment and hour")
    hazard_ids: list[uuid.UUID] = Field(default_factory=list, description="Active rider reports nearby")
    ride_risk: int = Field(..., description="Final score including rider reports")
    level: RiskLevel


class RouteWorst(BaseModel):
    segment_index: int
    km_start: float
    ride_risk: int
    dominant: Hazard


class RouteSummary(BaseModel):
    green_km: float
    amber_km: float
    red_km: float
    worst: RouteWorst | None
    text: str


class RouteRiskOut(BaseModel):
    provider: str
    distance_km: float
    duration_min: float
    hill_mode: bool = Field(..., description="True if any segment is in hill mode")
    segments: list[RouteSegment]
    summary: RouteSummary
