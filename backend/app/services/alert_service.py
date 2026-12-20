"""Stuck-or-hurt alerts.

Alerts are stored, their status is tracked, and a `Notifier` is called.
`LogNotifier` is for local development only: it sends nothing. Production must
use the SNS notifier (checked when the settings are loaded).
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Protocol

from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError
from app.models import Rider, SafetyAlert
from app.repositories import alert_repo
from app.schemas.alert import AlertCreate, AlertLocationUpdate, AlertStatus

logger = logging.getLogger(__name__)

# Which status changes are allowed.
ALLOWED_TRANSITIONS: dict[AlertStatus, set[AlertStatus]] = {
    AlertStatus.pending: {
        AlertStatus.notified,
        AlertStatus.resolved,
        AlertStatus.cancelled,
    },
    AlertStatus.notified: {
        AlertStatus.acknowledged,
        AlertStatus.resolved,
        AlertStatus.cancelled,
    },
    AlertStatus.acknowledged: {AlertStatus.resolved},
    AlertStatus.resolved: set(),
    AlertStatus.cancelled: set(),
}
OPEN_STATUSES = {AlertStatus.pending, AlertStatus.notified, AlertStatus.acknowledged}


class Notifier(Protocol):
    channel: str

    def notify(self, rider: Rider, alert: SafetyAlert) -> bool: ...


class LogNotifier:
    """Development notifier: records that an alert was raised, without personal data."""

    channel = "log"

    def notify(self, rider: Rider, alert: SafetyAlert) -> bool:
        logger.warning(
            "SAFETY ALERT %s (%s): log notifier in use, no message was sent", alert.id, alert.trigger
        )
        return True


def maps_url(lat: float, lon: float) -> str:
    return f"https://maps.google.com/?q={lat:.6f},{lon:.6f}"


def has_contact(rider: Rider) -> bool:
    return bool(rider.trusted_contact_phone or rider.trusted_contact_email)


def create_alert(db: Session, rider: Rider, data: AlertCreate, notifier: Notifier) -> SafetyAlert:
    if data.rider_id is not None and data.rider_id != rider.id:
        raise NotFoundError(f"Rider {data.rider_id} not found")
    alert = alert_repo.add(
        db,
        SafetyAlert(
            rider_id=rider.id,
            trigger=data.trigger.value,
            status=AlertStatus.pending.value,
            last_lat=data.lat,
            last_lon=data.lon,
            last_seen_at=datetime.now(UTC),
            conditions=data.conditions,
        ),
    )
    # v0.3: a notifier that manages its own contacts (SNS) is called even without the legacy contact.
    if (has_contact(rider) or getattr(notifier, "handles_contacts", False)) and notifier.notify(rider, alert):
        alert.status = AlertStatus.notified.value
        alert.notified_channel = notifier.channel
        alert = alert_repo.save(db, alert)
    else:
        logger.warning("Alert %s stays pending: no contact could be notified", alert.id)
    return alert


def get_alert(db: Session, alert_id) -> SafetyAlert:
    alert = alert_repo.get(db, alert_id)
    if alert is None:
        raise NotFoundError(f"Alert {alert_id} not found")
    return alert


def get_owned(db: Session, rider: Rider, alert_id) -> SafetyAlert:
    alert = get_alert(db, alert_id)
    if alert.rider_id != rider.id:
        raise NotFoundError(f"Alert {alert_id} not found")
    return alert


def update_location(db: Session, rider: Rider, alert_id, data: AlertLocationUpdate) -> SafetyAlert:
    alert = get_owned(db, rider, alert_id)
    if AlertStatus(alert.status) not in OPEN_STATUSES:
        raise ConflictError(f"Alert is {alert.status}; location can no longer be updated")
    alert.last_lat, alert.last_lon = data.lat, data.lon
    alert.last_seen_at = datetime.now(UTC)
    return alert_repo.save(db, alert)


def change_status(db: Session, rider: Rider, alert_id, new_status: AlertStatus) -> SafetyAlert:
    alert = get_owned(db, rider, alert_id)
    current = AlertStatus(alert.status)
    if new_status == current:
        return alert
    if new_status not in ALLOWED_TRANSITIONS[current]:
        raise ConflictError(f"Cannot change alert from {current} to {new_status}")
    alert.status = new_status.value
    if new_status in (AlertStatus.resolved, AlertStatus.cancelled):
        alert.resolved_at = datetime.now(UTC)
    return alert_repo.save(db, alert)
