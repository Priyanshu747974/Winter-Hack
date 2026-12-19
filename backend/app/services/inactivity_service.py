"""Rider inactivity monitoring (v0.3).

Being still is normal (waiting for an order, a red light, a delivery). Unusual
inactivity is only a *possible* concern: it triggers a safety check-in, never a
direct notification. Only the latest location is kept on the session.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models import SafetySession
from app.repositories import safety_repo
from app.schemas.safety import LocationUpdate
from app.services import checkin_service
from app.utils.geo import haversine_m


def reference_time(session: SafetySession) -> datetime | None:
    """Since when the rider has been still: last movement or last confirmation, whichever is later."""
    if session.last_movement_at is None:
        return None  # no location data yet: inactivity is not evaluated
    times = [session.last_movement_at, session.last_confirmed_at]
    return max(t for t in times if t is not None)


def stationary_minutes(session: SafetySession, now: datetime) -> float | None:
    ref = reference_time(session)
    return None if ref is None else max(0.0, (now - ref).total_seconds() / 60)


def is_moving(session: SafetySession, data: LocationUpdate, settings: Settings) -> bool:
    s = settings.safety
    if data.moving:
        return True
    if data.speed_kmh is not None and data.speed_kmh >= s.movement_speed_kmh:
        return True
    if session.anchor_lat is None or session.anchor_lon is None:
        return True  # first fix starts the clock
    return (
        haversine_m((session.anchor_lat, session.anchor_lon), (data.lat, data.lon)) >= s.movement_distance_m
    )


def apply_location(
    db: Session, session: SafetySession, data: LocationUpdate, now: datetime, settings: Settings
) -> tuple[bool, bool, str | None]:
    """Store the latest location and judge movement. Returns (accepted, moved, note)."""
    at = data.recorded_at or now
    if at > now + timedelta(minutes=2):
        return False, False, "recorded_at is in the future; ignored"
    if session.last_location_at is not None and at <= session.last_location_at:
        return False, False, "older than the last update; ignored"
    session.last_lat, session.last_lon = data.lat, data.lon
    session.last_accuracy_m = data.accuracy_m
    session.last_location_at = at
    if session.status != "active" and session.status != "escalated":
        return True, False, f"session is {session.status}; movement not evaluated"
    if data.accuracy_m is not None and data.accuracy_m > settings.safety.max_location_accuracy_m:
        return True, False, "location too inaccurate to judge movement"
    moved = is_moving(session, data, settings)
    if moved:
        session.anchor_lat, session.anchor_lon = data.lat, data.lon
        session.last_movement_at = at
    return True, moved, None


def needs_check(session: SafetySession, now: datetime, settings: Settings) -> bool:
    minutes = stationary_minutes(session, now)
    return (
        session.status == "active"
        and minutes is not None
        and minutes >= settings.safety.inactivity_threshold_min
    )


def start_inactivity_check(db: Session, session: SafetySession, now: datetime, settings: Settings) -> bool:
    """Ask "are you safe?" now. Returns False if a check-in is already being asked."""
    open_c = safety_repo.open_checkin(db, session.id)
    if open_c is not None and open_c.status != "scheduled":
        return False  # already prompting the rider
    if open_c is not None:
        checkin_service.prompt(open_c, now, settings, kind="inactivity")  # bring the next one forward
        checkin = open_c
    else:
        checkin = checkin_service.schedule(db, session, now, kind="inactivity")
        checkin_service.prompt(checkin, now, settings)
    db.flush()
    safety_repo.audit(
        db,
        session.rider_id,
        session.id,
        "inactivity_detected",
        {
            "checkin_id": str(checkin.id),
            "stationary_min": round(stationary_minutes(session, now) or 0, 1),
            "threshold_min": settings.safety.inactivity_threshold_min,
        },
    )
    return True


def sweep_inactivity(db: Session, now: datetime, settings: Settings) -> int:
    cutoff = now - timedelta(minutes=settings.safety.inactivity_threshold_min)
    ids = db.scalars(
        select(SafetySession.id).where(
            SafetySession.status == "active",
            SafetySession.last_movement_at.is_not(None),
            SafetySession.last_movement_at <= cutoff,
        )
    ).all()
    started = 0
    for sid in ids:
        s = db.scalar(
            select(SafetySession)
            .where(SafetySession.id == sid, SafetySession.status == "active")
            .with_for_update(skip_locked=True)
        )
        if s is None or not needs_check(s, now, settings):
            db.rollback()
            continue
        if start_inactivity_check(db, s, now, settings):
            started += 1
        db.commit()
    return started
