"""Schemas for road routing, segment risk and route comparison.

Used by POST /route/generate, POST /route/alternatives and the geocoding
endpoints. The legacy POST /route/risk keeps its own schemas in `route.py`.

GeoJSON geometries use [longitude, latitude] order (RFC 7946). Every other
point in these schemas is an explicit {"lat": .., "lon": ..} object.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.common import Coordinates, RiskLevel
from app.schemas.risk import RiskScore


class HillModeOption(StrEnum):
    auto = "auto"  # from elevation (> 1000 m) or slope (> 6 %)
    on = "on"  # forced on
    off = "off"  # forced off


def hill_mode_to_flag(value: HillModeOption) -> bool | None:
    return {HillModeOption.auto: None, HillModeOption.on: True, HillModeOption.off: False}[value]


class LineString(BaseModel):
    type: Literal["LineString"] = "LineString"
    coordinates: list[list[float]] = Field(..., description="[[lon, lat], ...] (GeoJSON order)")


class RoutePlanRequest(BaseModel):
    pickup: Coordinates
    drop: Coordinates
    departure_time: datetime | None = Field(
        None,
        description="When the rider leaves. Must include a timezone offset, e.g. 2026-12-18T20:00:00+05:30. "
        "Defaults to now.",
    )
    alternatives: bool = Field(True, description="Ask the routing engine for alternative routes")
    profile: str | None = Field(None, description="Routing profile; defaults to OSRM_PROFILE (driving)")
    hill_mode: HillModeOption = Field(HillModeOption.auto, description="auto | on | off")
    riding_speed_kmh: float = Field(30, gt=0, le=80, description="Used for riding wind chill")

    @field_validator("hill_mode", mode="before")
    @classmethod
    def _bool_hill_mode(cls, v: object) -> object:
        # Accept the legacy boolean / null form too.
        if v is None:
            return "auto"
        if isinstance(v, bool):
            return "on" if v else "off"
        return v

    @field_validator("departure_time")
    @classmethod
    def _tz_aware(cls, v: datetime | None) -> datetime | None:
        if v is not None and (v.tzinfo is None or v.utcoffset() is None):
            raise ValueError("departure_time must include a timezone offset, e.g. +05:30")
        return v

    @model_validator(mode="after")
    def _not_same_point(self) -> RoutePlanRequest:
        if (self.pickup.lat, self.pickup.lon) == (self.drop.lat, self.drop.lon):
            raise ValueError("pickup and drop must be different points")
        return self


# --------------------------------------------------------------------------- #
# Route generation (no risk)
# --------------------------------------------------------------------------- #
class RouteStepOut(BaseModel):
    instruction: str
    maneuver: str
    modifier: str | None
    road_name: str
    distance_m: float
    duration_s: float
    location: Coordinates


class WaypointOut(BaseModel):
    name: str
    location: Coordinates = Field(..., description="Input point snapped onto the road")
    snap_distance_m: float | None = Field(None, description="Distance from the input point to the road")


class ProviderMeta(BaseModel):
    name: str
    profile: str
    alternatives_requested: bool
    routes_returned: int
    note: str = (
        "Road geometry from OpenStreetMap data via OSRM. The public OSRM demo server is best-effort, "
        "uses a car profile and has no uptime guarantee."
    )


class GeneratedRoute(BaseModel):
    route_id: str
    provider_index: int = Field(..., description="0 = the routing engine's primary route")
    summary: str = Field("", description="Main roads, from the routing engine")
    distance_m: float
    distance_km: float
    duration_s: float
    duration_min: float
    start: Coordinates
    destination: Coordinates
    geometry: LineString
    steps: list[RouteStepOut]
    waypoints: list[WaypointOut]


class RouteGenerateOut(BaseModel):
    request_id: uuid.UUID
    generated_at: datetime
    pickup: Coordinates
    drop: Coordinates
    provider: ProviderMeta
    routes: list[GeneratedRoute]


# --------------------------------------------------------------------------- #
# Segment risk
# --------------------------------------------------------------------------- #
DataStatus = Literal["ok", "partial", "unavailable"]


class SegmentElevation(BaseModel):
    status: DataStatus
    start_m: float | None
    end_m: float | None
    mean_m: float | None
    slope_pct: float | None = Field(None, description="(end - start) / horizontal distance x 100")


class SegmentHillMode(BaseModel):
    active: bool
    source: Literal["manual", "elevation", "slope", "off", "manual-off", "unknown"] = Field(
        ...,
        description="Why hill mode is on/off. 'unknown' = auto mode but elevation was unavailable.",
    )
    mountain_hazard: bool = Field(
        False, description="Hill segment with ice, snow or a closure at amber or worse: highlight it"
    )


class SegmentWeather(BaseModel):
    status: DataStatus
    valid_hour: datetime | None = Field(None, description="Forecast hour used (hour the rider arrives)")
    grid_cell: Coordinates | None = Field(None, description="~5 km weather grid cell this segment uses")
    temp_c: float | None = None
    apparent_temp_c: float | None = None
    humidity_pct: float | None = None
    visibility_m: float | None = None
    wind_kmh: float | None = None
    precip_mm: float | None = None
    snowfall_cm: float | None = None
    pm25: float | None = None
    us_aqi: float | None = Field(None, description="US AQI from Open-Meteo, where available")
    missing: list[str] = Field(default_factory=list, description="Inputs the provider did not return")


class SegmentHazardReport(BaseModel):
    id: uuid.UUID
    type: str
    severity: int
    note: str | None
    distance_m: float = Field(..., description="Distance from the report to this segment")
    min_risk: int = Field(..., description="Minimum segment risk this report imposes")
    expires_at: datetime | None


class SegmentRisk(BaseModel):
    status: DataStatus = Field(..., description="ok = full data; partial = some inputs missing; unavailable")
    fog: int | None = Field(None, ge=0, le=100)
    chill: int | None = Field(None, ge=0, le=100, description="Riding chill")
    ice: int | None = Field(None, ge=0, le=100, description="Black ice")
    snow: int | None = Field(None, ge=0, le=100)
    air: int | None = Field(None, ge=0, le=100, description="Air pollution (PM2.5)")
    weather_risk: int | None = Field(None, description="max of the five, before rider reports")
    overall_risk: int | None = Field(
        None,
        ge=0,
        le=100,
        description="max(five scores, rider-report floors). If weather is unavailable this is only the "
        "rider-report floor (a lower bound) or null.",
    )
    level: RiskLevel | None = Field(None, description="green 0-34, amber 35-69, red 70-100")
    classification: Literal["low", "moderate", "high"] | None = None
    color: str | None = Field(None, description="Suggested map colour")
    main_hazard: str | None = Field(None, description="fog | chill | ice | snow | air | rider_report")
    reasons: list[str] = Field(default_factory=list)
    feels_like_riding_c: float | None = None
    detail: RiskScore | None = Field(None, description="Full risk-engine output (same shape as /risk)")


class RouteSegmentOut(BaseModel):
    segment_id: str
    route_id: str
    index: int
    start: Coordinates
    end: Coordinates
    geometry: LineString
    distance_m: float
    start_offset_m: float = Field(..., description="Distance along the route where this segment starts")
    cumulative_distance_m: float = Field(..., description="Distance along the route where it ends")
    duration_s: float
    eta_start: datetime
    eta_end: datetime
    elevation: SegmentElevation
    hill_mode: SegmentHillMode
    weather: SegmentWeather
    risk: SegmentRisk
    hazard_reports: list[SegmentHazardReport]
    closure: bool = Field(False, description="An active road-closure report is within range")


class RouteRiskSummaryOut(BaseModel):
    overall_risk: int | None = Field(None, description="Highest segment risk on the route")
    level: RiskLevel | None
    main_hazard: str | None
    max_segment_risk: int | None
    avg_segment_risk: float | None = Field(None, description="Distance-weighted mean of assessed segments")
    green_segments: int
    moderate_segments: int
    high_segments: int
    unassessed_segments: int
    high_risk_distance_m: float
    moderate_risk_distance_m: float
    exposure_score: float = Field(
        ..., description="Sum of risk x km over amber/red segments (lower is safer)"
    )
    closure_conflicts: int
    hill_segments: int
    text: str


class AnalysedRoute(GeneratedRoute):
    rank: int = Field(..., description="1 = safest by the ranking rules")
    recommended: bool
    excluded: bool = Field(False, description="True if the route crosses an active road closure")
    exclusion_reason: str | None = None
    risk_summary: RouteRiskSummaryOut
    segments: list[RouteSegmentOut]


class Recommendation(BaseModel):
    route_id: str | None
    explanation: list[str]
    ranking_rules: list[str]


class DataQuality(BaseModel):
    status: DataStatus
    weather: DataStatus
    elevation: DataStatus
    hazards: DataStatus
    weather_resolution_km: float = 5.0
    notes: list[str]


class RouteAnalysisOut(BaseModel):
    request_id: uuid.UUID
    generated_at: datetime
    departure_time: datetime
    pickup: Coordinates
    drop: Coordinates
    hill_mode: HillModeOption
    provider: ProviderMeta
    recommended_route_id: str | None
    recommendation: Recommendation
    routes: list[AnalysedRoute]
    data_quality: DataQuality
    disclaimer: str


# --------------------------------------------------------------------------- #
# Geocoding
# --------------------------------------------------------------------------- #
class Place(BaseModel):
    name: str
    display_name: str
    location: Coordinates
    type: str | None = None
    importance: float | None = None
    bbox: list[float] | None = Field(None, description="[min_lat, max_lat, min_lon, max_lon]")


class GeocodeOut(BaseModel):
    query: str
    count: int
    results: list[Place]
    attribution: str = "Data © OpenStreetMap contributors, ODbL. Search by Nominatim."


class ReverseGeocodeOut(BaseModel):
    location: Coordinates
    place: Place | None
    attribution: str = "Data © OpenStreetMap contributors, ODbL. Search by Nominatim."
