"""Periodic safety check-ins and the sweep that drives them (v0.3).

All timing state is in PostgreSQL. `sweep(now)` is idempotent and safe to run
from several places at once (rows are claimed with FOR UPDATE SKIP LOCKED), so it
can be driven by APScheduler locally or by EventBridge Scheduler on AWS.

Check-in lifecycle:
    scheduled --due--> prompted --respond_by--> reminded --respond_by--> escalated
        any open state --rider confirms/pauses/ends--> confirmed (or cancelled)
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import ConflictError, NotFoundError
from app.integrations.aws.sns import NotificationGateway
from app.models import SafetyCheckin, SafetySession
from app.repositories import safety_repo
from app.schemas.safety import SweepOut
from app.services import escalation_service

logger = logging.getLogger(__name__)


def utcnow() -> datetime:
    return datetime.now(UTC)


def schedule(db: Session, session: SafetySession, at: datetime, kind: str = "scheduled") -> SafetyCheckin:
    checkin = SafetyCheckin(session_id=session.id, kind=kind, status="scheduled", scheduled_for=at)
    db.add(checkin)
    session.next_checkin_at = at
    return checkin


def prompt(checkin: SafetyCheckin, now: datetime, settings: Settings, kind: str | None = None) -> None:
    checkin.status = "prompted"
    checkin.prompted_at = now
    checkin.respond_by = now + timedelta(minutes=settings.safety.response_window_min)
    if kind:
        checkin.kind = kind


def record_response(
    db: Session,
    session: SafetySession,
    response: str,
    now: datetime,
    settings: Settings,
) -> tuple[list[SafetyCheckin], list]:
    """The rider interacted (confirm / pause / break / end): answer every unanswered
    check-in of the session. Returns (answered check-ins, queued all-clear ids)."""
    answered, all_clear_ids = [], []
    for c in safety_repo.unanswered_checkins(db, session.id):
        if c.status == "scheduled" and response != "confirmed":
            c.status = "cancelled"  # not asked yet; nothing to answer
            continue
        was_escalated = c.status == "escalated"
        c.status = "confirmed"
        c.responded_at = now
        c.response = response
        answered.append(c)
        if was_escalated:
            all_clear_ids += escalation_service.all_clear(db, c, session, now, settings)
    if answered or response == "confirmed":
        session.last_confirmed_at = now
    if session.status == "escalated":
        session.status = "active"
        safety_repo.audit(db, session.rider_id, session.id, "escalation_cleared", {"via": response})
    return answered, all_clear_ids


def confirm(
    db: Session,
    session: SafetySession,
    checkin_id,
    now: datetime,
    settings: Settings,
    gateway: NotificationGateway,
) -> SafetyCheckin:
    checkin = safety_repo.get_checkin(db, checkin_id)
    if checkin is None or checkin.session_id != session.id:
        raise NotFoundError(f"Check-in {checkin_id} not found")
    if checkin.status == "confirmed":
        return checkin  # idempotent
    if checkin.status == "cancelled":
        raise ConflictError("This check-in was cancelled (session paused or ended)")
    if session.status == "ended":
        raise ConflictError("Session has ended")
    _, all_clear_ids = record_response(db, session, "confirmed", now, settings)
    db.flush()  # the session factory does not autoflush
    if session.status == "active" and safety_repo.open_checkin(db, session.id) is None:
        schedule(db, session, now + timedelta(minutes=session.checkin_interval_min))
    safety_repo.audit(
        db,
        session.rider_id,
        session.id,
        "checkin_confirmed",
        {"checkin_id": str(checkin.id), "kind": checkin.kind},
    )
    db.commit()
    if all_clear_ids:
        escalation_service.deliver_ids(db, all_clear_ids, gateway, settings, now)
    db.refresh(checkin)
    return checkin


# --------------------------------------------------------------------- sweep
def _claim_checkin(db: Session, checkin_id, status: str) -> SafetyCheckin | None:
    return db.scalar(
        select(SafetyCheckin)
        .where(SafetyCheckin.id == checkin_id, SafetyCheckin.status == status)
        .with_for_update(skip_locked=True)
    )


def _claim_session(db: Session, session_id, statuses: tuple[str, ...]) -> SafetySession | None:
    return db.scalar(
        select(SafetySession)
        .where(SafetySession.id == session_id, SafetySession.status.in_(statuses))
        .with_for_update(skip_locked=True)
    )


def sweep(
    session_factory: Callable[[], Session],
    gateway: NotificationGateway,
    settings: Settings,
    now: datetime | None = None,
) -> SweepOut:
    from app.services import inactivity_service

    now = now or utcnow()
    counts = dict(
        resumed=0,
        prompted=0,
        reminded=0,
        escalated=0,
        inactivity_checks=0,
        notifications_sent=0,
        notifications_failed=0,
    )
    with session_factory() as db:
        # 1. Pauses and breaks that have run out: back to active, ask right away.
        ids = db.scalars(
            select(SafetySession.id).where(
                SafetySession.status.in_(("paused", "on_break")), SafetySession.paused_until <= now
            )
        ).all()
        for sid in ids:
            s = _claim_session(db, sid, ("paused", "on_break"))
            if s is None or s.paused_until is None or s.paused_until > now:
                db.rollback()
                continue
            s.status, s.paused_until = "active", None
            if safety_repo.open_checkin(db, s.id) is None:
                prompt(schedule(db, s, now), now, settings)
            safety_repo.audit(db, s.rider_id, s.id, "session_auto_resumed")
            db.commit()
            counts["resumed"] += 1

        # 2. Due check-ins: ask the rider.
        ids = db.scalars(
            select(SafetyCheckin.id)
            .join(SafetySession, SafetySession.id == SafetyCheckin.session_id)
            .where(
                SafetyCheckin.status == "scheduled",
                SafetyCheckin.scheduled_for <= now,
                SafetySession.status == "active",
            )
        ).all()
        for cid in ids:
            c = _claim_checkin(db, cid, "scheduled")
            if c is None:
                db.rollback()
                continue
            prompt(c, now, settings)
            s = db.get(SafetySession, c.session_id)
            safety_repo.audit(
                db, s.rider_id, s.id, "checkin_prompted", {"checkin_id": str(c.id), "kind": c.kind}
            )
            db.commit()
            counts["prompted"] += 1

        # 3. No answer within the response window: remind.
        ids = db.scalars(
            select(SafetyCheckin.id).where(
                SafetyCheckin.status == "prompted", SafetyCheckin.respond_by <= now
            )
        ).all()
        for cid in ids:
            c = _claim_checkin(db, cid, "prompted")
            if c is None:
                db.rollback()
                continue
            c.status = "reminded"
            c.reminded_at = now
            c.respond_by = now + timedelta(minutes=settings.safety.reminder_window_min)
            s = db.get(SafetySession, c.session_id)
            safety_repo.audit(db, s.rider_id, s.id, "checkin_reminded", {"checkin_id": str(c.id)})
            db.commit()
            counts["reminded"] += 1

        # 4. Still no answer after the reminder: escalate (once).
        ids = db.scalars(
            select(SafetyCheckin.id).where(
                SafetyCheckin.status == "reminded", SafetyCheckin.respond_by <= now
            )
        ).all()
        for cid in ids:
            c = _claim_checkin(db, cid, "reminded")
            if c is None:
                db.rollback()
                continue
            s = db.scalar(select(SafetySession).where(SafetySession.id == c.session_id).with_for_update())
            if s is None or s.status != "active":
                db.rollback()
                continue
            escalation_service.escalate(db, c, s, now, settings)
            db.commit()
            counts["escalated"] += 1

        # 5. Unusual inactivity in active sessions without an open check-in.
        counts["inactivity_checks"] = inactivity_service.sweep_inactivity(db, now, settings)

        # 6. Send queued notifications and due retries.
        ok, bad = escalation_service.deliver_due(db, gateway, settings, now)
        counts["notifications_sent"], counts["notifications_failed"] = ok, bad

    if any(counts.values()):
        logger.info("Safety sweep: %s", counts)
    return SweepOut(**counts)


def count_open(db: Session) -> int:
    return (
        db.scalar(select(func.count()).select_from(SafetySession).where(SafetySession.status != "ended")) or 0
    )
