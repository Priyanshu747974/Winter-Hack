"""On-device object detection events (v0.3). Metadata only, never images or video."""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import NotFoundError, ValidationFailedError
from app.models import DetectionEvent, Rider
from app.repositories import safety_repo
from app.schemas.detection import DetectionIn, NearbyDetectionOut
from app.services.voice_phrases import obstacle_alert_text
from app.utils.geo import bounding_box, haversine_m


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


def nearby(
    db: Session,
    *,
    lat: float,
    lon: float,
    radius_m: float,
    max_age_min: int,
    now: datetime,
    low_visibility: bool = False,
) -> list[NearbyDetectionOut]:
    cutoff = now - timedelta(minutes=max_age_min)
    min_lat, max_lat, min_lon, max_lon = bounding_box((lat, lon), radius_m)
    rows = db.scalars(
        select(DetectionEvent)
        .where(
            DetectionEvent.detected_at >= cutoff,
            DetectionEvent.lat.between(min_lat, max_lat),
            DetectionEvent.lon.between(min_lon, max_lon),
        )
        .order_by(DetectionEvent.detected_at.desc())
        .limit(200)
    )
    out: list[NearbyDetectionOut] = []
    for e in rows:
        dist = haversine_m((lat, lon), (e.lat, e.lon))
        if dist <= radius_m:
            out.append(
                NearbyDetectionOut(
                    id=e.id,
                    category=e.category,
                    confidence=e.confidence,
                    lat=e.lat,
                    lon=e.lon,
                    distance_m=round(dist, 1),
                    detected_at=e.detected_at,
                    warning_text_en=obstacle_alert_text(
                        e.category, dist, "en", low_visibility=low_visibility
                    ),
                    warning_text_hi=obstacle_alert_text(
                        e.category, dist, "hi", low_visibility=low_visibility
                    ),
                )
            )
    out.sort(key=lambda item: item.distance_m)
    return out
