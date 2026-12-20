"""Trusted contacts with explicit consent and SNS-based email verification (v0.3)."""

from __future__ import annotations

import logging
from datetime import datetime

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.core.security import mask_destination
from app.integrations.aws.sns import NotificationGateway
from app.models import NotificationEvent, Rider, TrustedContact
from app.repositories import safety_repo
from app.schemas.notifications import ContactCreate, ContactOut, ContactUpdate, NotificationOut
from app.services import escalation_service

logger = logging.getLogger(__name__)

STATUS_NOTES = {
    "pending_confirmation": "Waiting for the contact to click the confirmation link in the email from AWS.",
    "verified": "Confirmed. This contact can receive safety alerts.",
    "failed": "Could not start verification. Try resend-verification later.",
    "expired": "The confirmation link expired (AWS removes it after about 3 days). Use resend-verification.",
    "not_required": "SMS contacts need no confirmation step.",
}


def to_out(c: TrustedContact) -> ContactOut:
    return ContactOut(
        id=c.id,
        name=c.name,
        relationship=c.relationship,
        channel=c.channel,
        destination_masked=mask_destination(c.channel, c.destination),
        phone_masked=mask_destination("sms", c.phone) if c.phone else None,
        verification_status=c.verification_status,
        notify_on=c.notify_on,
        consent_at=c.consent_at,
        consent_version=c.consent_version,
        is_active=c.is_active,
        created_at=c.created_at,
        updated_at=c.updated_at,
        note=STATUS_NOTES.get(c.verification_status),
    )


def get_owned(db: Session, rider: Rider, contact_id) -> TrustedContact:
    c = db.get(TrustedContact, contact_id)
    if c is None or c.rider_id != rider.id:
        raise NotFoundError(f"Trusted contact {contact_id} not found")
    return c


def _start_verification(c: TrustedContact, rider: Rider, gateway: NotificationGateway) -> None:
    if c.channel != "email":
        c.verification_status = "not_required"
        return
    result = gateway.subscribe_email(c.destination, str(c.id), str(rider.id))
    c.verification_status = result.status
    if result.subscription_arn:
        c.sns_subscription_arn = result.subscription_arn


def create(
    db: Session,
    rider: Rider,
    data: ContactCreate,
    now: datetime,
    settings: Settings,
    gateway: NotificationGateway,
) -> TrustedContact:
    if not data.consent:
        raise ValidationFailedError(
            "consent must be true: the rider must agree that this person may be notified"
        )
    if data.channel == "sms" and not settings.notify.sms_enabled:
        raise ValidationFailedError(
            "SMS contacts are disabled (SMS to Indian numbers needs DLT registration). Use email."
        )
    existing = safety_repo.contacts_for_rider(db, rider.id)
    if len(existing) >= settings.notify.max_contacts:
        raise ConflictError(f"A rider can have at most {settings.notify.max_contacts} trusted contacts")
    destination = (data.email or "").strip().lower() if data.channel == "email" else data.phone
    if any(c.destination == destination and c.channel == data.channel for c in existing):
        raise ConflictError("This contact is already registered")
    c = TrustedContact(
        rider_id=rider.id,
        name=data.name,
        relationship=data.relationship,
        channel=data.channel.value,
        destination=destination,
        phone=data.phone,
        verification_status="unverified",
        notify_on=[n.value for n in data.notify_on],
        consent_at=now,
        consent_version=settings.safety.consent_version,
        is_active=True,
    )
    db.add(c)
    db.flush()
    _start_verification(c, rider, gateway)
    safety_repo.audit(
        db,
        rider.id,
        None,
        "contact_added",
        {"contact_id": str(c.id), "channel": c.channel, "notify_on": c.notify_on},
    )
    db.commit()
    db.refresh(c)
    return c


def update(db: Session, rider: Rider, contact_id, data: ContactUpdate) -> TrustedContact:
    c = get_owned(db, rider, contact_id)
    changes = data.model_dump(exclude_unset=True)
    if "notify_on" in changes and changes["notify_on"] is not None:
        changes["notify_on"] = [n.value if hasattr(n, "value") else n for n in changes["notify_on"]]
    for key, value in changes.items():
        if value is not None:
            setattr(c, key, value)
            if key == "phone" and c.channel == "sms":
                c.destination = value
    safety_repo.audit(
        db, rider.id, None, "contact_updated", {"contact_id": str(c.id), "fields": sorted(changes)}
    )
    db.commit()
    db.refresh(c)
    return c


def delete(db: Session, rider: Rider, contact_id, gateway: NotificationGateway) -> None:
    c = get_owned(db, rider, contact_id)
    if not safety_repo.destination_shared(db, c):  # other riders still need the subscription
        gateway.unsubscribe(c.sns_subscription_arn)
    safety_repo.audit(db, rider.id, None, "contact_removed", {"contact_id": str(c.id)})
    db.delete(c)  # notification history keeps the row with contact_id = NULL
    db.commit()


def refresh_verification(
    db: Session, rider: Rider, contact_id, gateway: NotificationGateway
) -> TrustedContact:
    c = get_owned(db, rider, contact_id)
    if c.channel == "email":
        c.verification_status = gateway.subscription_status(c.sns_subscription_arn)
        db.commit()
        db.refresh(c)
    return c


def resend_verification(
    db: Session, rider: Rider, contact_id, gateway: NotificationGateway
) -> TrustedContact:
    c = get_owned(db, rider, contact_id)
    if c.channel == "email" and c.verification_status == "verified":
        raise ConflictError("Contact is already verified")
    _start_verification(c, rider, gateway)
    db.commit()
    db.refresh(c)
    return c


def send_test(
    db: Session, rider: Rider, contact_id, now: datetime, settings: Settings, gateway: NotificationGateway
) -> NotificationEvent:
    import uuid

    c = get_owned(db, rider, contact_id)
    if c.channel == "email" and c.verification_status != "verified":
        raise ConflictError("Contact has not confirmed the email subscription yet")
    ids = escalation_service.queue_for_contacts(
        db, rider_id=rider.id, contacts=[c], event_type="test", key_suffix=str(uuid.uuid4()), now=now
    )
    db.commit()
    escalation_service.deliver_ids(db, ids, gateway, settings, now)
    return db.get(NotificationEvent, ids[0])


STATUS_EXPLAINED = {
    "queued": "Waiting to be sent.",
    "sending": "Being handed to the provider.",
    "accepted": "The provider accepted the message. Delivery to the inbox is not confirmed "
    "(Amazon SNS does not report delivery for email).",
    "delivered": "The provider confirmed delivery.",
    "retrying": "The last attempt failed; it will be retried automatically.",
    "failed": "All attempts failed. See last_error.",
    "skipped": "Not sent: the contact was removed or deactivated.",
}


def notification_to_out(db: Session, e: NotificationEvent) -> NotificationOut:
    c = db.get(TrustedContact, e.contact_id) if e.contact_id else None
    return NotificationOut(
        id=e.id,
        type=e.type,
        channel=e.channel,
        status=e.status,
        delivery_confirmed=e.status == "delivered",
        contact_id=e.contact_id,
        contact_name=c.name if c else None,
        destination_masked=mask_destination(c.channel, c.destination) if c else None,
        session_id=e.session_id,
        checkin_id=e.checkin_id,
        alert_id=e.alert_id,
        provider=e.provider,
        provider_message_id=e.provider_message_id,
        attempts=e.attempts,
        last_error=e.last_error,
        next_attempt_at=e.next_attempt_at,
        accepted_at=e.accepted_at,
        created_at=e.created_at,
        updated_at=e.updated_at,
        status_note=STATUS_EXPLAINED.get(e.status, ""),
    )
