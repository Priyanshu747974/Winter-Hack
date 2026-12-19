"""On-device object detection events (v0.3): metadata only, no images or video."""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentRiderDep, DbDep, SettingsDep, rate_limit
from app.repositories import safety_repo
from app.schemas.detection import DetectionIn, DetectionOut
from app.services import detection_service

router = APIRouter(prefix="/detection-events", tags=["object detection (v0.3)"])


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
