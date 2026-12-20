"""Escalation to trusted contacts and notification delivery (v0.3).

Rules that keep this honest and safe:
* A contact is notified only if it is active, the rider consented when adding it,
  it is verified (email confirmed through SNS), it opted into that event type,
  and the rider allowed contact notification when starting the session.
* Every notification has a unique `dedupe_key`, so a retry, a second sweep or a
  second app instance can never create it twice.
* Status is `accepted` when SNS returned a MessageId. It is never reported as
  delivered unless the provider confirms delivery (SNS email cannot).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.integrations.aws.sns import NotificationGateway
from app.models import NotificationEvent, Rider, SafetyAlert, SafetyCheckin, SafetySession, TrustedContact
from app.repositories import safety_repo
from app.services.alert_service import maps_url

logger = logging.getLogger(__name__)

DISCLAIMER = (
    "This is an automated message from Night Rider, a safety monitoring assistant. "
    "It is not an emergency service and cannot confirm an accident. "
    "If you believe the rider is in danger, call 112."
)


def _ascii_name(name: str) -> str:
    cleaned = "".join(ch for ch in name if ch.isascii() and (ch.isalnum() or ch in " .-_")).strip()
    return cleaned[:40] or "a rider"


def _fmt_time(ts: datetime | None, tz: str) -> str:
    if ts is None:
        return "unknown time"
    return ts.astimezone(ZoneInfo(tz)).strftime("%d %b %Y, %I:%M %p IST")


def build_message(
    event_type: str,
    rider: Rider,
    contact: TrustedContact,
    session: SafetySession | None,
    alert: SafetyAlert | None,
    settings: Settings,
) -> tuple[str, str]:
    """Return (subject, body). The subject is ASCII (an SNS requirement)."""
    name = _ascii_name(rider.display_name)
    lat = (
        session.last_lat if session and session.last_lat is not None else (alert.last_lat if alert else None)
    )
    lon = (
        session.last_lon if session and session.last_lon is not None else (alert.last_lon if alert else None)
    )
    seen = (
        session.last_location_at
        if session and session.last_location_at
        else (alert.last_seen_at if alert else None)
    )
    location = (
        f"Last known location: {maps_url(lat, lon)} (at {_fmt_time(seen, settings.timezone)})"
        if lat is not None and lon is not None
        else "Last known location: not available"
    )
    greeting = f"Hello {contact.name},"
    if event_type == "all_clear":
        return (
            f"Night Rider: {name} confirmed they are safe",
            f"NIGHT RIDER UPDATE\n\n{greeting}\n\n{rider.display_name} has now confirmed that they are safe. "
            f"No further action is needed for the earlier alert.\n\n{DISCLAIMER}",
        )
    if event_type == "test":
        return (
            "Night Rider: test notification",
            f"NIGHT RIDER TEST\n\n{greeting}\n\n{rider.display_name} added you as a trusted contact in "
            f"Night Rider. This is only a test; no action is needed.\n\n{DISCLAIMER}",
        )
    if event_type == "manual_sos":
        lead = f"{rider.display_name} pressed the SOS button in Night Rider."
    elif event_type == "inactivity":
        lead = (
            f"{rider.display_name}'s phone stopped moving for an unusual time during a work shift, "
            "and they did not answer repeated safety confirmation requests."
        )
    else:
        lead = (
            f"{rider.display_name} has not responded to repeated safety confirmation requests "
            "during a work shift."
        )
    return (
        f"NIGHT RIDER SAFETY ALERT: {name}",
        f"NIGHT RIDER SAFETY ALERT\n\n{greeting}\n\n{lead}\n\n{location}\n\n"
        f"Please try contacting the rider.\n\n{DISCLAIMER}",
    )


def queue_for_contacts(
    db: Session,
    *,
    rider_id,
    contacts: list[TrustedContact],
    event_type: str,
    key_suffix: str,
    now: datetime,
    session_id=None,
    checkin_id=None,
    alert_id=None,
) -> list:
    """Create one queued notification per contact (duplicates are silently skipped)."""
    created = []
    for c in contacts:
        new_id = safety_repo.insert_notification(
            db,
            dedupe_key=f"{event_type}:{key_suffix}:{c.id}",
            rider_id=rider_id,
            session_id=session_id,
            checkin_id=checkin_id,
            contact_id=c.id,
            alert_id=alert_id,
            type=event_type,
            channel=c.channel,
            status="queued",
            attempts=0,
            next_attempt_at=now,
        )
        if new_id is not None:
            created.append(new_id)
    return created


def escalate(
    db: Session, checkin: SafetyCheckin, session: SafetySession, now: datetime, settings: Settings
) -> int:
    """Mark a reminded check-in as escalated and queue contact notifications.

    The caller holds a row lock on the check-in and has verified it is `reminded`
    (so the rider has not confirmed). Returns the number of notifications queued."""
    checkin.status = "escalated"
    checkin.escalated_at = now
    session.status = "escalated"
    event_type = "inactivity" if checkin.kind == "inactivity" else "missed_checkin"

    alert = None
    if session.last_lat is not None and session.last_lon is not None:
        alert = SafetyAlert(
            rider_id=session.rider_id,
            trigger="missed_checkin",
            status="pending",
            last_lat=session.last_lat,
            last_lon=session.last_lon,
            last_seen_at=session.last_location_at or now,
            conditions={"checkin_id": str(checkin.id), "session_id": str(session.id), "kind": checkin.kind},
        )
        db.add(alert)
        db.flush()

    contacts = (
        safety_repo.notifiable_contacts(db, session.rider_id, event_type, settings.notify.sms_enabled)
        if session.consent_notify_at is not None
        else []
    )
    queued = queue_for_contacts(
        db,
        rider_id=session.rider_id,
        contacts=contacts,
        event_type=event_type,
        key_suffix=str(checkin.id),
        now=now,
        session_id=session.id,
        checkin_id=checkin.id,
        alert_id=alert.id if alert else None,
    )
    reason = None
    if session.consent_notify_at is None:
        reason = "rider did not allow contact notification for this session"
    elif not contacts:
        reason = "no active, verified, consented contact for this event"
    safety_repo.audit(
        db,
        session.rider_id,
        session.id,
        "checkin_escalated",
        {
            "checkin_id": str(checkin.id),
            "kind": checkin.kind,
            "notifications_queued": len(queued),
            "alert_id": str(alert.id) if alert else None,
            "no_notification_reason": reason,
        },
    )
    logger.warning(
        "Safety escalation: session %s check-in %s, %d notification(s) queued%s",
        session.id,
        checkin.id,
        len(queued),
        f" ({reason})" if reason else "",
    )
    return len(queued)


def _due_filter(now: datetime, settings: Settings):
    stale = now - timedelta(minutes=settings.safety.stale_sending_min)
    return or_(
        and_(NotificationEvent.status.in_(("queued", "retrying")), NotificationEvent.next_attempt_at <= now),
        and_(NotificationEvent.status == "sending", NotificationEvent.updated_at <= stale),
    )


def deliver_one(
    db: Session, event_id, gateway: NotificationGateway, settings: Settings, now: datetime
) -> str | None:
    """Try to send one due notification. Returns its new status, or None if another worker has it."""
    ev = db.scalar(
        select(NotificationEvent)
        .where(NotificationEvent.id == event_id, _due_filter(now, settings))
        .with_for_update(skip_locked=True)
    )
    if ev is None:
        return None
    ev.status = "sending"
    ev.attempts += 1
    db.commit()  # claim it before the external call

    contact = db.get(TrustedContact, ev.contact_id) if ev.contact_id else None
    rider = db.get(Rider, ev.rider_id)
    if contact is None or not contact.is_active or rider is None:
        ev.status = "skipped"
        ev.last_error = "contact removed or deactivated"
        ev.next_attempt_at = None
        db.commit()
        return ev.status

    session = db.get(SafetySession, ev.session_id) if ev.session_id else None
    alert = db.get(SafetyAlert, ev.alert_id) if ev.alert_id else None
    subject, body = build_message(ev.type, rider, contact, session, alert, settings)
    if contact.channel == "email":
        result = gateway.publish_to_contact(contact.destination, subject, body)
    else:
        result = gateway.publish_sms(contact.destination, body)

    ev.provider = gateway.provider
    if result.accepted:
        ev.status = "accepted"
        ev.provider_message_id = result.message_id
        ev.accepted_at = now
        ev.last_error = None
        ev.next_attempt_at = None
        if alert is not None and alert.status == "pending":
            alert.status = "notified"
            alert.notified_channel = f"{gateway.provider}-{contact.channel}"
    else:
        ev.last_error = (result.error or "unknown error")[:300]
        if ev.attempts >= settings.notify.max_attempts:
            ev.status = "failed"
            ev.next_attempt_at = None
            logger.error("Notification %s failed after %d attempts: %s", ev.id, ev.attempts, ev.last_error)
        else:
            ev.status = "retrying"
            ev.next_attempt_at = now + timedelta(
                seconds=settings.notify.retry_backoff_s * 2 ** (ev.attempts - 1)
            )
    if ev.session_id:
        safety_repo.audit(
            db,
            ev.rider_id,
            ev.session_id,
            "notification_" + ev.status,
            {"notification_id": str(ev.id), "type": ev.type, "attempt": ev.attempts, "error": ev.last_error},
        )
    db.commit()
    return ev.status


def deliver_due(
    db: Session, gateway: NotificationGateway, settings: Settings, now: datetime
) -> tuple[int, int]:
    """Send every due notification. Returns (accepted, failed_or_retrying)."""
    ids = list(db.scalars(select(NotificationEvent.id).where(_due_filter(now, settings))))
    ok = bad = 0
    for event_id in ids:
        status = deliver_one(db, event_id, gateway, settings, now)
        if status == "accepted":
            ok += 1
        elif status in ("failed", "retrying"):
            bad += 1
    return ok, bad


def deliver_ids(
    db: Session, ids: list, gateway: NotificationGateway, settings: Settings, now: datetime
) -> int:
    return sum(deliver_one(db, i, gateway, settings, now) == "accepted" for i in ids)


def all_clear(
    db: Session, checkin: SafetyCheckin, session: SafetySession, now: datetime, settings: Settings
) -> list:
    """Queue an 'all clear' for contacts who were alerted about this check-in."""
    if not settings.notify.send_all_clear:
        return []
    alerted = safety_repo.accepted_alerts_for_checkin(db, checkin.id)
    contacts = [db.get(TrustedContact, e.contact_id) for e in alerted if e.contact_id]
    contacts = [c for c in contacts if c is not None and c.is_active]
    alert_id = next((e.alert_id for e in alerted if e.alert_id), None)
    return queue_for_contacts(
        db,
        rider_id=session.rider_id,
        contacts=contacts,
        event_type="all_clear",
        key_suffix=str(checkin.id),
        now=now,
        session_id=session.id,
        checkin_id=checkin.id,
        alert_id=alert_id,
    )


class SnsAlertNotifier:
    """`Notifier` for the existing POST /alerts (manual SOS) when ALERT_NOTIFIER=sns.

    Sends to the rider's consented, verified contacts that opted into `manual_sos`."""

    channel = "sns"
    handles_contacts = True  # alert_service: call even if the legacy contact columns are empty

    def __init__(self, db: Session, gateway: NotificationGateway, settings: Settings) -> None:
        self.db = db
        self.gateway = gateway
        self.settings = settings

    def notify(self, rider: Rider, alert: SafetyAlert) -> bool:
        from datetime import UTC

        now = datetime.now(UTC)
        contacts = safety_repo.notifiable_contacts(
            self.db, rider.id, "manual_sos", self.settings.notify.sms_enabled
        )
        ids = queue_for_contacts(
            self.db,
            rider_id=rider.id,
            contacts=contacts,
            event_type="manual_sos",
            key_suffix=str(alert.id),
            now=now,
            alert_id=alert.id,
        )
        self.db.commit()
        sent = deliver_ids(self.db, ids, self.gateway, self.settings, now)
        if not contacts:
            logger.warning("Manual SOS %s: rider has no verified, consented contact for SOS", alert.id)
        return sent > 0
