"""Notification records (v0.3): what was sent to whom, with an honest status."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentRiderDep, DbDep
from app.repositories import safety_repo
from app.schemas.notifications import NotificationOut
from app.services import contact_service

router = APIRouter(prefix="/notifications", tags=["trusted contacts (v0.3)"])


@router.get("", response_model=list[NotificationOut], summary="The rider's notification events")
def list_notifications(
    rider: CurrentRiderDep,
    db: DbDep,
    session_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[NotificationOut]:
    """`accepted` means Amazon SNS took the message; `delivery_confirmed` stays false for
    email because SNS does not report email delivery."""
    rows = safety_repo.notifications_for_rider(db, rider.id, session_id, limit)
    return [contact_service.notification_to_out(db, e) for e in rows]
