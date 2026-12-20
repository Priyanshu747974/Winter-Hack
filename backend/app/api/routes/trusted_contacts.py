"""Trusted contacts (v0.3). Several per rider, each with explicit consent.

The legacy single contact on the rider (PUT /riders/{id}/trusted-contact) is kept
for compatibility but is never used for safety escalation, because it was stored
without notification consent."""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Response, status

from app.api.deps import CurrentRiderDep, DbDep, SettingsDep, SnsDep, rate_limit
from app.repositories import safety_repo
from app.schemas.notifications import ContactCreate, ContactOut, ContactTestOut, ContactUpdate
from app.services import contact_service

router = APIRouter(prefix="/trusted-contacts", tags=["trusted contacts (v0.3)"])


@router.post(
    "",
    response_model=ContactOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register a trusted contact",
    dependencies=[rate_limit("contact_add_per_hour", 3600)],
)
def create_contact(
    body: ContactCreate, rider: CurrentRiderDep, db: DbDep, settings: SettingsDep, sns: SnsDep
) -> ContactOut:
    """Needs `consent: true`. For email, AWS sends the contact a confirmation link; the
    contact receives alerts only after clicking it (`verification_status: verified`)."""
    return contact_service.to_out(contact_service.create(db, rider, body, datetime.now(UTC), settings, sns))


@router.get("", response_model=list[ContactOut], summary="List trusted contacts")
def list_contacts(rider: CurrentRiderDep, db: DbDep) -> list[ContactOut]:
    return [contact_service.to_out(c) for c in safety_repo.contacts_for_rider(db, rider.id)]


@router.patch("/{contact_id}", response_model=ContactOut, summary="Update preferences")
def update_contact(
    contact_id: uuid.UUID, body: ContactUpdate, rider: CurrentRiderDep, db: DbDep
) -> ContactOut:
    return contact_service.to_out(contact_service.update(db, rider, contact_id, body))


@router.delete("/{contact_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Remove a trusted contact")
def delete_contact(contact_id: uuid.UUID, rider: CurrentRiderDep, db: DbDep, sns: SnsDep) -> Response:
    contact_service.delete(db, rider, contact_id, sns)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{contact_id}/refresh-verification", response_model=ContactOut, summary="Re-check email confirmation"
)
def refresh_verification(contact_id: uuid.UUID, rider: CurrentRiderDep, db: DbDep, sns: SnsDep) -> ContactOut:
    return contact_service.to_out(contact_service.refresh_verification(db, rider, contact_id, sns))


@router.post(
    "/{contact_id}/resend-verification",
    response_model=ContactOut,
    summary="Send the confirmation email again",
    dependencies=[rate_limit("contact_add_per_hour", 3600)],
)
def resend_verification(contact_id: uuid.UUID, rider: CurrentRiderDep, db: DbDep, sns: SnsDep) -> ContactOut:
    return contact_service.to_out(contact_service.resend_verification(db, rider, contact_id, sns))


@router.post(
    "/{contact_id}/test",
    response_model=ContactTestOut,
    summary="Send one test notification",
    dependencies=[rate_limit("contact_test_per_hour", 3600)],
)
def test_contact(
    contact_id: uuid.UUID, rider: CurrentRiderDep, db: DbDep, settings: SettingsDep, sns: SnsDep
) -> ContactTestOut:
    ev = contact_service.send_test(db, rider, contact_id, datetime.now(UTC), settings, sns)
    return ContactTestOut(notification=contact_service.notification_to_out(db, ev))
