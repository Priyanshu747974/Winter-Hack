import uuid

from fastapi import APIRouter, status

from app.api.deps import CurrentRiderDep, DbDep, NotifierDep, rate_limit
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
    dependencies=[rate_limit("alert_per_hour", 3600)],
)
def create_alert(body: AlertCreate, rider: CurrentRiderDep, db: DbDep, notifier: NotifierDep) -> AlertOut:
    """Stores the alert with the signed-in rider's last known location and calls the
    notifier. `notified` means a message was handed over for at least one verified,
    consented contact (not that it was read); otherwise the alert stays `pending`."""
    return alert_to_out(alert_service.create_alert(db, rider, body, notifier))


@router.get("/{alert_id}", response_model=AlertOut, summary="Get an alert")
def get_alert(alert_id: uuid.UUID, rider: CurrentRiderDep, db: DbDep) -> AlertOut:
    return alert_to_out(alert_service.get_owned(db, rider, alert_id))


@router.post(
    "/{alert_id}/location",
    response_model=AlertOut,
    summary="Update last known location",
)
def update_alert_location(
    alert_id: uuid.UUID, body: AlertLocationUpdate, rider: CurrentRiderDep, db: DbDep
) -> AlertOut:
    return alert_to_out(alert_service.update_location(db, rider, alert_id, body))


@router.patch("/{alert_id}/status", response_model=AlertOut, summary="Change alert status")
def update_alert_status(
    alert_id: uuid.UUID, body: AlertStatusUpdate, rider: CurrentRiderDep, db: DbDep
) -> AlertOut:
    """Allowed: pending -> notified/resolved/cancelled; notified -> acknowledged/resolved/cancelled;
    acknowledged -> resolved."""
    return alert_to_out(alert_service.change_status(db, rider, alert_id, body.status))
