"""Schemas for on-device object detection events (v0.3). Metadata only."""

import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field


class DetectionCategory(StrEnum):
    truck = "truck"
    car = "car"
    bus = "bus"
    motorcycle = "motorcycle"
    cattle = "cattle"
    animal_herd = "animal_herd"
    other_obstacle = "other_obstacle"


class DetectionIn(BaseModel):
    # extra="forbid": an image, frame or video field is rejected, never stored.
    model_config = ConfigDict(extra="forbid")

    category: DetectionCategory
    confidence: float = Field(..., ge=0, le=1)
    lat: float = Field(..., ge=-90, le=90)
    lon: float = Field(..., ge=-180, le=180)
    detected_at: datetime
    session_id: uuid.UUID | None = None
    model_name: str | None = Field(None, max_length=64, examples=["yolov8n"])
    model_version: str | None = Field(None, max_length=32)


class DetectionOut(BaseModel):
    id: uuid.UUID
    category: DetectionCategory
    confidence: float
    lat: float
    lon: float
    detected_at: datetime
    session_id: uuid.UUID | None
    model_name: str | None
    model_version: str | None
    created_at: datetime
    assessment: str = "possible_obstacle"
    note: str = (
        "Recorded as a possible obstacle reported by an on-device model. "
        "A detection is not a confirmed danger and may be a false positive."
    )

    model_config = {"from_attributes": True}


class NearbyDetectionOut(BaseModel):
    id: uuid.UUID
    category: DetectionCategory
    confidence: float
    lat: float
    lon: float
    distance_m: float
    detected_at: datetime
    assessment: str = "possible_obstacle"
    warning_text_en: str
    warning_text_hi: str


class NearbyDetectionsOut(BaseModel):
    count: int
    detections: list[NearbyDetectionOut]
