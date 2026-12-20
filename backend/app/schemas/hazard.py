import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, Field


class HazardType(StrEnum):
    fog = "fog"
    ice = "ice"
    snow = "snow"
    vehicle = "vehicle"  # parked / broken-down vehicle
    accident = "accident"
    closure = "closure"
    pothole = "pothole"
    other = "other"
    # added in v0.3 for voice reports
    waterlogging = "waterlogging"
    fallen_object = "fallen_object"
    animal = "animal"  # cattle or other animals on the road
    obstruction = "obstruction"


class ReportSource(StrEnum):
    voice = "voice"
    tap = "tap"


class HazardCreate(BaseModel):
    rider_id: uuid.UUID | None = Field(None, description="Optional; must be the signed-in rider")
    type: HazardType
    severity: int = Field(2, ge=1, le=3, description="1 = minor, 2 = serious, 3 = dangerous")
    lat: float = Field(..., ge=-90, le=90)
    lon: float = Field(..., ge=-180, le=180)
    note: str | None = Field(None, max_length=280, examples=["aage truck khada hai"])
    source: ReportSource = ReportSource.tap


class HazardOut(BaseModel):
    """What everybody can read. It never says who reported the hazard."""

    id: uuid.UUID
    type: HazardType
    severity: int
    lat: float
    lon: float
    note: str | None
    source: ReportSource
    created_at: datetime
    expires_at: datetime

    model_config = {"from_attributes": True}


class OwnHazardOut(HazardOut):
    """The answer to the rider who sent the report."""

    rider_id: uuid.UUID | None


class NearbyHazard(HazardOut):
    distance_m: float


class NearbyHazardsOut(BaseModel):
    count: int
    hazards: list[NearbyHazard]
