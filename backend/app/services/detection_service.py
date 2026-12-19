"""On-device object detection events (v0.3). Metadata only, never images or video."""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import NotFoundError, ValidationFailedError
from app.models import DetectionEvent, Rider
from app.repositories import safety_repo
from app.schemas.detection import DetectionIn


def record(db: Session, rider: Rider, data: DetectionIn, now: datetime, settings: Settings) -> DetectionEvent:
    if data.confidence < settings.detection_min_confidence:
        raise ValidationFailedError(
            f"confidence {data.confidence:.2f} is below the minimum "
            f"{settings.detection_min_confidence:.2f}; not stored"
        )
    detected = data.detected_at
    if detected.tzinfo is None:
        raise ValidationFailedError("detected_at must include a time zone (e.g. 2026-12-18T21:30:00+05:30)")
    if detected > now + timedelta(minutes=5) or detected < now - timedelta(hours=24):
        raise ValidationFailedError("detected_at must be within the last 24 hours")
    min_lat, max_lat, min_lon, max_lon = settings.routing_coverage_bbox
    if not (min_lat <= data.lat <= max_lat and min_lon <= data.lon <= max_lon):
        raise ValidationFailedError("Location is outside the supported service area")
    if data.session_id is not None:
        s = safety_repo.get_session(db, data.session_id)
        if s is None or s.rider_id != rider.id:
            raise NotFoundError(f"Safety session {data.session_id} not found")
    event = DetectionEvent(
        rider_id=rider.id,
        session_id=data.session_id,
        category=data.category.value,
        confidence=round(data.confidence, 4),
        lat=data.lat,
        lon=data.lon,
        detected_at=detected,
        model_name=data.model_name,
        model_version=data.model_version,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return event
