"""Hazard reports: create with an expiry, find active ones nearby."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import NotFoundError
from app.models import HazardReport
from app.repositories import hazard_repo, rider_repo
from app.schemas.hazard import HazardCreate, HazardType
from app.services.route_service import NearbyReport
from app.utils.geo import LatLon, bounding_box, haversine_m


def create_report(db: Session, data: HazardCreate, settings: Settings) -> HazardReport:
    if data.rider_id is not None and rider_repo.get(db, data.rider_id) is None:
        raise NotFoundError(f"Rider {data.rider_id} not found")
    ttl = (
        settings.hazard_closure_ttl_min
        if data.type == HazardType.closure
        else settings.hazard_default_ttl_min
    )
    report = HazardReport(
        rider_id=data.rider_id,
        type=data.type.value,
        severity=data.severity,
        lat=data.lat,
        lon=data.lon,
        note=data.note,
        source=data.source.value,
        expires_at=datetime.now(UTC) + timedelta(minutes=ttl),
    )
    return hazard_repo.add(db, report)


def nearby(db: Session, center: LatLon, radius_m: float) -> list[tuple[HazardReport, float]]:
    """Active reports within radius_m, nearest first."""
    box = bounding_box(center, radius_m)
    candidates = hazard_repo.active_in_box(db, datetime.now(UTC), *box)
    with_dist = [(h, haversine_m(center, (h.lat, h.lon))) for h in candidates]
    return sorted([x for x in with_dist if x[1] <= radius_m], key=lambda x: x[1])


def reports_along(db: Session, points: list[LatLon], margin_m: float) -> list[NearbyReport]:
    """Active reports inside the bounding box of a route (+ margin)."""
    lats = [p[0] for p in points]
    lons = [p[1] for p in points]
    lo = bounding_box((min(lats), min(lons)), margin_m)
    hi = bounding_box((max(lats), max(lons)), margin_m)
    rows = hazard_repo.active_in_box(db, datetime.now(UTC), lo[0], hi[1], lo[2], hi[3])
    return [
        NearbyReport(
            h.id,
            h.type,
            h.severity,
            h.lat,
            h.lon,
            expires_at=h.expires_at,
            note=h.note,
            created_at=h.created_at,
        )
        for h in rows
    ]
