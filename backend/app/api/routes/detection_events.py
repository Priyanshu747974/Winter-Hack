"""On-device object detection events (v0.3): metadata only, no images or video."""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentRiderDep, DbDep, SettingsDep, rate_limit
from app.repositories import safety_repo
from app.schemas.detection import DetectionIn, DetectionOut, NearbyDetectionsOut
from app.services import detection_service

router = APIRouter(prefix="/detection-events", tags=["object detection (v0.3)"])


@router.get(
    "/nearby",
    response_model=NearbyDetectionsOut,
    summary="Recent nearby obstacle detections (helps in low visibility)",
)
def nearby_detections(
    db: DbDep,
    lat: Annotated[float, Query(ge=-90, le=90)],
    lon: Annotated[float, Query(ge=-180, le=180)],
    radius_m: Annotated[float, Query(ge=100, le=20_000)] = 1500,
    max_age_min: Annotated[int, Query(ge=5, le=120)] = 30,
    low_visibility: bool = False,
) -> NearbyDetectionsOut:
    """Returns recent possible obstacle alerts near a location without exposing rider identity."""
    items = detection_service.nearby(
        db,
        lat=lat,
        lon=lon,
        radius_m=radius_m,
        max_age_min=max_age_min,
        now=datetime.now(UTC),
        low_visibility=low_visibility,
    )
    return NearbyDetectionsOut(count=len(items), detections=items)


@router.post(
    "",
    response_model=DetectionOut,
    status_code=status.HTTP_201_CREATED,
    summary="Record an object detection",
    dependencies=[rate_limit("detection_per_min")],
)
def create_detection(
    body: DetectionIn, rider: CurrentRiderDep, db: DbDep, settings: SettingsDep
) -> DetectionOut:
    """Send only metadata (category, confidence, location, time). Any image/video field is
    rejected. A detection is stored as a *possible* obstacle; it does not create a hazard pin."""
    return DetectionOut.model_validate(detection_service.record(db, rider, body, datetime.now(UTC), settings))


@router.get("", response_model=list[DetectionOut], summary="The rider's detection events")
def list_detections(
    rider: CurrentRiderDep,
    db: DbDep,
    session_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[DetectionOut]:
    return [
        DetectionOut.model_validate(e)
        for e in safety_repo.detections_for_rider(db, rider.id, session_id, limit)
    ]
