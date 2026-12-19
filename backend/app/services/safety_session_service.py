"""Safety session lifecycle: start, pause, break, resume, end (v0.3)."""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.integrations.aws.sns import NotificationGateway
from app.models import Rider, SafetySession
from app.repositories import safety_repo, shift_repo
from app.schemas.safety import LocationUpdate, SessionStart
from app.services import checkin_service, escalation_service, inactivity_service


def get_owned(db: Session, rider: Rider, session_id, *, lock: bool = False) -> SafetySession:
    s = safety_repo.get_session(db, session_id, lock=lock)
    if s is None or s.rider_id != rider.id:
        raise NotFoundError(f"Safety session {session_id} not found")
    return s


def start(db: Session, rider: Rider, data: SessionStart, now: datetime, settings: Settings) -> SafetySession:
    if not data.consent_location:
        raise ValidationFailedError("consent_location must be true to start safety monitoring")
    existing = safety_repo.open_session(db, rider.id)
    if existing is not None:
        raise ConflictError(f"Rider already has an open safety session ({existing.id}); end it first")
    if data.shift_log_id is not None:
        log = shift_repo.get(db, data.shift_log_id)
        if log is None or log.rider_id != rider.id:
            raise NotFoundError(f"Shift log {data.shift_log_id} not found")
    s = SafetySession(
        rider_id=rider.id,
        shift_log_id=data.shift_log_id,
        status="active",
        started_at=now,
        checkin_interval_min=settings.safety.checkin_interval_min,
        consent_location_at=now,
        consent_notify_at=now if data.consent_notify_contacts else None,
        consent_version=settings.safety.consent_version,
    )
    if data.lat is not None and data.lon is not None:
        s.last_lat, s.last_lon, s.last_location_at = data.lat, data.lon, now
        s.anchor_lat, s.anchor_lon, s.last_movement_at = data.lat, data.lon, now
    db.add(s)
    try:
        db.flush()
    except IntegrityError as exc:  # two starts at the same moment
        db.rollback()
        raise ConflictError("Rider already has an open safety session") from exc
    checkin_service.schedule(db, s, now + timedelta(minutes=s.checkin_interval_min))
    safety_repo.audit(
        db,
        rider.id,
        s.id,
        "session_started",
        {
            "consent_location": True,
            "consent_notify_contacts": data.consent_notify_contacts,
            "consent_version": s.consent_version,
            "checkin_interval_min": s.checkin_interval_min,
        },
    )
    db.commit()
    db.refresh(s)
    return s


def _respond_and_deliver(db, s, response, now, settings, gateway):
    _, all_clear_ids = checkin_service.record_response(db, s, response, now, settings)
    return all_clear_ids


def pause(
    db: Session,
    rider: Rider,
    session_id,
    minutes: int,
    kind: str,
    now: datetime,
    settings: Settings,
    gateway: NotificationGateway,
) -> SafetySession:
    """kind: 'paused' or 'on_break'. Pausing counts as the rider answering open check-ins."""
    limit = settings.safety.max_break_min if kind == "on_break" else settings.safety.max_pause_min
    if minutes > limit:
        raise ValidationFailedError(
            f"{'Break' if kind == 'on_break' else 'Pause'} can be at most {limit} minutes"
        )
    s = get_owned(db, rider, session_id, lock=True)
    if s.status == "ended":
        raise ConflictError("Session has ended")
    ids = _respond_and_deliver(db, s, "break" if kind == "on_break" else "pause", now, settings, gateway)
    s.status = kind
    s.paused_until = now + timedelta(minutes=minutes)
    s.next_checkin_at = s.paused_until
    safety_repo.audit(
        db, rider.id, s.id, "session_" + ("break" if kind == "on_break" else "paused"), {"minutes": minutes}
    )
    db.commit()
    if ids:
        escalation_service.deliver_ids(db, ids, gateway, settings, now)
    db.refresh(s)
    return s


def resume(
    db: Session, rider: Rider, session_id, now: datetime, settings: Settings, gateway: NotificationGateway
) -> SafetySession:
    s = get_owned(db, rider, session_id, lock=True)
    if s.status not in ("paused", "on_break"):
        raise ConflictError(f"Session is {s.status}; only a paused session or break can be resumed")
    s.status, s.paused_until = "active", None
    s.last_confirmed_at = now  # the rider is clearly there
    if s.last_movement_at is not None:
        s.last_movement_at = max(s.last_movement_at, now)
    db.flush()
    if safety_repo.open_checkin(db, s.id) is None:
        checkin_service.schedule(db, s, now + timedelta(minutes=s.checkin_interval_min))
    safety_repo.audit(db, rider.id, s.id, "session_resumed")
    db.commit()
    db.refresh(s)
    return s


def end(
    db: Session, rider: Rider, session_id, now: datetime, settings: Settings, gateway: NotificationGateway
) -> SafetySession:
    s = get_owned(db, rider, session_id, lock=True)
    if s.status == "ended":
        return s  # idempotent
    ids = _respond_and_deliver(db, s, "end", now, settings, gateway)
    s.status, s.ended_at, s.paused_until, s.next_checkin_at = "ended", now, None, None
    safety_repo.audit(db, rider.id, s.id, "session_ended")
    db.commit()
    if ids:
        escalation_service.deliver_ids(db, ids, gateway, settings, now)
    db.refresh(s)
    return s


def location_update(
    db: Session, rider: Rider, data: LocationUpdate, now: datetime, settings: Settings
) -> tuple[SafetySession, bool, bool, str | None, bool]:
    """Returns (session, accepted, moved, note, inactivity_check_started)."""
    if data.session_id is not None:
        s = get_owned(db, rider, data.session_id, lock=True)
    else:
        s = safety_repo.open_session(db, rider.id, lock=True)
        if s is None:
            raise NotFoundError("No open safety session. Start one with POST /safety/sessions")
    if s.status == "ended":
        raise ConflictError("Session has ended")
    accepted, moved, note = inactivity_service.apply_location(db, s, data, now, settings)
    started = False
    if accepted and inactivity_service.needs_check(s, now, settings):
        started = inactivity_service.start_inactivity_check(db, s, now, settings)
    db.commit()
    db.refresh(s)
    return s, accepted, moved, note, started
