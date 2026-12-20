import uuid

from fastapi import APIRouter, Request, status
from sqlalchemy import select

from app.api.deps import DbDep, SettingsDep, get_rate_limiter
from app.api.routes.alerts import alert_to_out
from app.api.routes.rider_tokens import issue_token  # v0.3
from app.core.errors import NotFoundError, UnauthorizedError
from app.core.security import hash_pin, verify_pin
from app.core.zones import get_zone
from app.models import Rider
from app.repositories import alert_repo, rider_repo, shift_repo
from app.schemas.alert import AlertOut
from app.schemas.rider import (
    RiderCreate,
    RiderCreatedOut,
    RiderLogin,
    RiderOut,
    RiderUpdate,
    TrustedContact,
    TrustedContactOut,
)
from app.schemas.shift import ShiftLogOut

router = APIRouter(prefix="/riders", tags=["riders"])


def rider_to_out(r: Rider) -> RiderOut:
    contact = (
        TrustedContactOut(
            name=r.trusted_contact_name,
            phone=r.trusted_contact_phone,
            email=r.trusted_contact_email,
        )
        if r.trusted_contact_name
        else None
    )
    return RiderOut(
        id=r.id,
        display_name=r.display_name,
        phone=r.phone,
        has_pin=bool(r.pin_hash),
        language=r.language,
        riding_speed_kmh=r.riding_speed_kmh,
        home_zone_id=r.home_zone_id,
        trusted_contact=contact,
        created_at=r.created_at,
        updated_at=r.updated_at,
    )


def _zone_id_or_404(zone_id: str | None) -> str | None:
    if zone_id is None:
        return None
    z = get_zone(zone_id)
    if z is None:
        raise NotFoundError(f"Unknown zone '{zone_id}'")
    return z.id


def _get_or_404(db, rider_id: uuid.UUID) -> Rider:
    r = rider_repo.get(db, rider_id)
    if r is None:
        raise NotFoundError(f"Rider {rider_id} not found")
    return r


@router.post(
    "",
    response_model=RiderCreatedOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a rider",
)
def create_rider(body: RiderCreate, db: DbDep) -> RiderCreatedOut:
    """Also returns `access_token` (v0.3), shown only once: the bearer token for the
    voice and safety endpoints. All other fields are unchanged."""
    c = body.trusted_contact
    rider = Rider(
        display_name=body.display_name,
        phone=body.phone,
        pin_hash=hash_pin(body.pin) if body.pin else None,
        language=body.language,
        riding_speed_kmh=body.riding_speed_kmh,
        home_zone_id=_zone_id_or_404(body.home_zone_id),
        trusted_contact_name=c.name if c else None,
        trusted_contact_phone=c.phone if c else None,
        trusted_contact_email=c.email if c else None,
    )
    rider = rider_repo.add(db, rider)
    token = issue_token(db, rider.id)  # v0.3
    db.commit()
    return RiderCreatedOut(**rider_to_out(rider).model_dump(), access_token=token)


@router.post(
    "/login",
    response_model=RiderCreatedOut,
    summary="Sign in with phone number and 4-6 digit PIN",
)
def login_rider(
    body: RiderLogin,
    request: Request,
    db: DbDep,
    settings: SettingsDep,
) -> RiderCreatedOut:
    """Allows returning riders to sign in from any device using their phone + PIN."""
    client = request.client.host if request.client else "unknown"
    get_rate_limiter(request).check(f"login:{client}", settings.rate_limits.token_claim_per_hour, 3600)
    matches = list(
        db.scalars(
            select(Rider)
            .where(Rider.phone == body.phone, Rider.pin_hash.is_not(None))
            .order_by(Rider.updated_at.desc())
        )
    )
    rider = next((r for r in matches if r.pin_hash and verify_pin(body.pin, r.pin_hash)), None)
    if rider is None:
        raise UnauthorizedError("Invalid phone number or PIN.")
    token = issue_token(db, rider.id)
    db.commit()
    return RiderCreatedOut(**rider_to_out(rider).model_dump(), access_token=token)


@router.get("/{rider_id}", response_model=RiderOut, summary="Get a rider")
def get_rider(rider_id: uuid.UUID, db: DbDep) -> RiderOut:
    return rider_to_out(_get_or_404(db, rider_id))


@router.patch("/{rider_id}", response_model=RiderOut, summary="Update a rider")
def update_rider(rider_id: uuid.UUID, body: RiderUpdate, db: DbDep) -> RiderOut:
    rider = _get_or_404(db, rider_id)
    changes = body.model_dump(exclude_unset=True)
    if "pin" in changes:
        pin_val = changes.pop("pin")
        if pin_val:
            rider.pin_hash = hash_pin(pin_val)
    if "home_zone_id" in changes:
        changes["home_zone_id"] = _zone_id_or_404(changes["home_zone_id"])
    for key, value in changes.items():
        setattr(rider, key, value)
    return rider_to_out(rider_repo.save(db, rider))


@router.put(
    "/{rider_id}/trusted-contact",
    response_model=RiderOut,
    summary="Set the trusted contact",
)
def set_trusted_contact(rider_id: uuid.UUID, body: TrustedContact, db: DbDep) -> RiderOut:
    rider = _get_or_404(db, rider_id)
    rider.trusted_contact_name = body.name
    rider.trusted_contact_phone = body.phone
    rider.trusted_contact_email = body.email
    return rider_to_out(rider_repo.save(db, rider))


@router.delete(
    "/{rider_id}/trusted-contact",
    response_model=RiderOut,
    summary="Remove the trusted contact",
)
def remove_trusted_contact(rider_id: uuid.UUID, db: DbDep) -> RiderOut:
    rider = _get_or_404(db, rider_id)
    rider.trusted_contact_name = rider.trusted_contact_phone = rider.trusted_contact_email = None
    return rider_to_out(rider_repo.save(db, rider))


@router.get(
    "/{rider_id}/alerts",
    response_model=list[AlertOut],
    summary="A rider's safety alerts",
)
def rider_alerts(rider_id: uuid.UUID, db: DbDep) -> list[AlertOut]:
    _get_or_404(db, rider_id)
    return [alert_to_out(a) for a in alert_repo.list_for_rider(db, rider_id)]


@router.get(
    "/{rider_id}/shift-logs",
    response_model=list[ShiftLogOut],
    summary="A rider's shift logs",
)
def rider_shift_logs(rider_id: uuid.UUID, db: DbDep) -> list:
    _get_or_404(db, rider_id)
    return shift_repo.list_for_rider(db, rider_id)
