import uuid

from fastapi import APIRouter, status

from app.api.deps import DbDep, NotifierDep
from app.models import SafetyAlert
from app.schemas.alert import (
    AlertCreate,
    AlertLocationUpdate,
    AlertOut,
    AlertStatusUpdate,
)
from app.services import alert_service

router = APIRouter(prefix="/alerts", tags=["safety alerts"])


def alert_to_out(a: SafetyAlert) -> AlertOut:
    return AlertOut.model_validate(
        {
            **{c.name: getattr(a, c.name) for c in a.__table__.columns},
            "maps_url": alert_service.maps_url(a.last_lat, a.last_lon),
        }
    )


@router.post(
    "",
    response_model=AlertOut,
    status_code=status.HTTP_201_CREATED,
    summary="Raise a stuck-or-hurt alert",
)
def create_alert(body: AlertCreate, db: DbDep, notifier: NotifierDep) -> AlertOut:
    """Stores the alert with the rider's last known location. If the rider has a
    trusted contact, the notifier is called (for now it only logs; SNS comes later)
    and the status becomes `notified`; otherwise it stays `pending`."""
    return alert_to_out(alert_service.create_alert(db, body, notifier))


@router.get("/{alert_id}", response_model=AlertOut, summary="Get an alert")
def get_alert(alert_id: uuid.UUID, db: DbDep) -> AlertOut:
    return alert_to_out(alert_service.get_alert(db, alert_id))


@router.post(
    "/{alert_id}/location",
    response_model=AlertOut,
    summary="Update last known location",
)
def update_alert_location(alert_id: uuid.UUID, body: AlertLocationUpdate, db: DbDep) -> AlertOut:
    return alert_to_out(alert_service.update_location(db, alert_id, body))


@router.patch("/{alert_id}/status", response_model=AlertOut, summary="Change alert status")
def update_alert_status(alert_id: uuid.UUID, body: AlertStatusUpdate, db: DbDep) -> AlertOut:
    """Allowed: pending -> notified/resolved/cancelled; notified -> acknowledged/resolved/cancelled;
    acknowledged -> resolved."""
    return alert_to_out(alert_service.change_status(db, alert_id, body.status))
