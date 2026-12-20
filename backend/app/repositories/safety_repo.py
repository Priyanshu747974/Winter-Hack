"""Database access for the voice and safety tables (v0.3)."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import (
    DetectionEvent,
    NotificationEvent,
    RiderCredential,
    SafetyAuditEvent,
    SafetyCheckin,
    SafetySession,
    TrustedContact,
)
from app.models.safety import OPEN_CHECKIN_STATUSES, OPEN_SESSION_STATUSES


# ------------------------------------------------------------- credentials
def credential_for_rider(db: Session, rider_id) -> RiderCredential | None:
    return db.get(RiderCredential, rider_id)


def credential_by_hash(db: Session, token_hash: str) -> RiderCredential | None:
    return db.scalar(select(RiderCredential).where(RiderCredential.token_hash == token_hash))


def credential_expired(cred: RiderCredential, now: datetime, idle_days: int) -> bool:
    """A token that nobody used for `idle_days` stops working (0 = never expires)."""
    last = cred.last_used_at or cred.rotated_at or cred.created_at
    return idle_days > 0 and last is not None and now - last > timedelta(days=idle_days)


def touch_credential(db: Session, cred: RiderCredential, now: datetime) -> None:
    """Remember that the token is in use. Written at most once a day per rider."""
    if cred.last_used_at is None or now - cred.last_used_at > timedelta(days=1):
        cred.last_used_at = now
        db.commit()


# ---------------------------------------------------------------- sessions
def open_session(db: Session, rider_id, *, lock: bool = False) -> SafetySession | None:
    stmt = select(SafetySession).where(
        SafetySession.rider_id == rider_id, SafetySession.status.in_(OPEN_SESSION_STATUSES)
    )
    if lock:
        stmt = stmt.with_for_update()
    return db.scalar(stmt)


def get_session(db: Session, session_id, *, lock: bool = False) -> SafetySession | None:
    stmt = select(SafetySession).where(SafetySession.id == session_id)
    if lock:
        stmt = stmt.with_for_update()
    return db.scalar(stmt)


def open_checkin(db: Session, session_id) -> SafetyCheckin | None:
    return db.scalar(
        select(SafetyCheckin).where(
            SafetyCheckin.session_id == session_id, SafetyCheckin.status.in_(OPEN_CHECKIN_STATUSES)
        )
    )


def unanswered_checkins(db: Session, session_id) -> list[SafetyCheckin]:
    """Open check-ins plus escalated ones the rider has not answered, locked for update."""
    stmt = (
        select(SafetyCheckin)
        .where(
            SafetyCheckin.session_id == session_id,
            SafetyCheckin.status.in_((*OPEN_CHECKIN_STATUSES, "escalated")),
            SafetyCheckin.responded_at.is_(None),
        )
        .with_for_update()
    )
    return list(db.scalars(stmt))


def pending_checkins_for_rider(db: Session, rider_id) -> list[SafetyCheckin]:
    stmt = (
        select(SafetyCheckin)
        .join(SafetySession, SafetySession.id == SafetyCheckin.session_id)
        .where(
            SafetySession.rider_id == rider_id,
            SafetyCheckin.status.in_(("prompted", "reminded", "escalated")),
            SafetyCheckin.responded_at.is_(None),
        )
        .order_by(SafetyCheckin.scheduled_for)
    )
    return list(db.scalars(stmt))


def get_checkin(db: Session, checkin_id) -> SafetyCheckin | None:
    return db.get(SafetyCheckin, checkin_id)


def audit(db: Session, rider_id, session_id, event_type: str, data: dict[str, Any] | None = None) -> None:
    """Add an audit row to the current transaction (the caller commits)."""
    db.add(SafetyAuditEvent(rider_id=rider_id, session_id=session_id, event_type=event_type, data=data))


def audit_for_session(db: Session, session_id, limit: int = 200) -> list[SafetyAuditEvent]:
    stmt = (
        select(SafetyAuditEvent)
        .where(SafetyAuditEvent.session_id == session_id)
        .order_by(SafetyAuditEvent.id)
        .limit(limit)
    )
    return list(db.scalars(stmt))


# ---------------------------------------------------------------- contacts
def contacts_for_rider(db: Session, rider_id) -> list[TrustedContact]:
    stmt = (
        select(TrustedContact).where(TrustedContact.rider_id == rider_id).order_by(TrustedContact.created_at)
    )
    return list(db.scalars(stmt))


def destination_shared(db: Session, contact: TrustedContact) -> bool:
    """Does any other contact entry use the same address?"""
    stmt = select(TrustedContact.id).where(
        TrustedContact.id != contact.id,
        TrustedContact.channel == contact.channel,
        TrustedContact.destination == contact.destination,
    )
    return db.scalar(stmt.limit(1)) is not None


def notifiable_contacts(db: Session, rider_id, event_type: str, sms_enabled: bool) -> list[TrustedContact]:
    stmt = select(TrustedContact).where(
        TrustedContact.rider_id == rider_id,
        TrustedContact.is_active.is_(True),
        TrustedContact.notify_on.contains([event_type]),
    )
    out = []
    for c in db.scalars(stmt):
        if (c.channel == "email" and c.verification_status == "verified") or (
            c.channel == "sms" and sms_enabled
        ):
            out.append(c)
    return out


# ----------------------------------------------------------- notifications
def insert_notification(db: Session, **values: Any) -> uuid.UUID | None:
    """Insert unless the dedupe_key exists. Returns the new id, or None for a duplicate."""
    values.setdefault("id", uuid.uuid4())
    stmt = (
        insert(NotificationEvent)
        .values(**values)
        .on_conflict_do_nothing(index_elements=["dedupe_key"])
        .returning(NotificationEvent.id)
    )
    return db.execute(stmt).scalar_one_or_none()


def notifications_for_rider(
    db: Session, rider_id, session_id=None, limit: int = 100
) -> list[NotificationEvent]:
    stmt = select(NotificationEvent).where(NotificationEvent.rider_id == rider_id)
    if session_id is not None:
        stmt = stmt.where(NotificationEvent.session_id == session_id)
    return list(db.scalars(stmt.order_by(NotificationEvent.created_at.desc()).limit(limit)))


def accepted_alerts_for_checkin(db: Session, checkin_id) -> list[NotificationEvent]:
    stmt = select(NotificationEvent).where(
        NotificationEvent.checkin_id == checkin_id,
        NotificationEvent.type.in_(("missed_checkin", "inactivity")),
        NotificationEvent.status.in_(("accepted", "delivered")),
    )
    return list(db.scalars(stmt))


# --------------------------------------------------------------- detection
def detections_for_rider(db: Session, rider_id, session_id=None, limit: int = 100) -> list[DetectionEvent]:
    stmt = select(DetectionEvent).where(DetectionEvent.rider_id == rider_id)
    if session_id is not None:
        stmt = stmt.where(DetectionEvent.session_id == session_id)
    return list(db.scalars(stmt.order_by(DetectionEvent.detected_at.desc()).limit(limit)))


def older_than(model, column, cutoff: datetime):
    return select(model).where(column < cutoff)
