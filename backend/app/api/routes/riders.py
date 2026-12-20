from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import APIRouter, Request, Response, status
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentRiderDep, DbDep, OwnRiderDep, SettingsDep, client_ip, get_rate_limiter
from app.api.routes.alerts import alert_to_out
from app.api.routes.rider_tokens import issue_token  # v0.3
from app.core.errors import ConflictError, NotFoundError, UnauthorizedError
from app.core.security import hash_pin, hash_token, new_token, verify_pin
from app.core.zones import get_zone
from app.models import Rider
from app.repositories import alert_repo, rider_repo, safety_repo, shift_repo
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


PHONE_TAKEN = "This phone number already has an account. Please sign in with your PIN."


def _check_phone_free(db, phone: str) -> None:
    if rider_repo.get_by_phone(db, phone) is not None:
        raise ConflictError(PHONE_TAKEN)


@contextmanager
def _phone_conflict(db) -> Iterator[None]:
    """Two requests can pass the check above together; the unique index then decides."""
    try:
        yield
    except IntegrityError as exc:
        db.rollback()
        if "uq_riders_phone" in str(exc.orig):
            raise ConflictError(PHONE_TAKEN) from exc
        raise


@router.post(
    "",
    response_model=RiderCreatedOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a rider",
)
def create_rider(body: RiderCreate, request: Request, db: DbDep, settings: SettingsDep) -> RiderCreatedOut:
    """Also returns `access_token` (v0.3), shown only once: the bearer token for the
    voice and safety endpoints. All other fields are unchanged."""
    get_rate_limiter(request).check(
        f"signup:{client_ip(request, settings)}", settings.rate_limits.signup_per_ip_per_hour, 3600
    )
    _check_phone_free(db, body.phone)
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
    with _phone_conflict(db):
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
    # Many riders can share one address (mobile networks, a proxy), so that limit is wide.
    # The limits per phone number are what stops somebody from guessing a PIN.
    limiter, limits = get_rate_limiter(request), settings.rate_limits
    limiter.check(f"login-ip:{client_ip(request, settings)}", limits.login_per_ip_per_hour, 3600)
    limiter.check(f"login-phone-h:{body.phone}", limits.login_per_phone_per_hour, 3600)
    limiter.check(f"login-phone-d:{body.phone}", limits.login_per_phone_per_day, 86400)
    rider = rider_repo.get_by_phone(db, body.phone)
    if rider is None or not rider.pin_hash or not verify_pin(body.pin, rider.pin_hash):
        raise UnauthorizedError("Invalid phone number or PIN.")
    token = issue_token(db, rider.id)
    db.commit()
    return RiderCreatedOut(**rider_to_out(rider).model_dump(), access_token=token)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, summary="Sign out and revoke the token")
def logout_rider(rider: CurrentRiderDep, db: DbDep) -> Response:
    """The token stops working at once. Signing in again with phone + PIN issues a new one."""
    cred = safety_repo.credential_for_rider(db, rider.id)
    if cred is not None:
        cred.token_hash = hash_token(new_token())  # nobody knows this token
        safety_repo.audit(db, rider.id, None, "token_revoked")
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{rider_id}", response_model=RiderOut, summary="Get a rider")
def get_rider(rider: OwnRiderDep) -> RiderOut:
    return rider_to_out(rider)


@router.patch("/{rider_id}", response_model=RiderOut, summary="Update a rider")
def update_rider(rider: OwnRiderDep, body: RiderUpdate, db: DbDep) -> RiderOut:
    changes = body.model_dump(exclude_unset=True)
    # These columns must keep a value; an explicit null means "leave as it is".
    for key in ("display_name", "phone", "language", "riding_speed_kmh"):
        if changes.get(key, "") is None:
            changes.pop(key)
    if "phone" in changes and changes["phone"] != rider.phone:
        _check_phone_free(db, changes["phone"])
    if "pin" in changes:
        pin_val = changes.pop("pin")
        if pin_val:
            rider.pin_hash = hash_pin(pin_val)
    if "home_zone_id" in changes:
        changes["home_zone_id"] = _zone_id_or_404(changes["home_zone_id"])
    for key, value in changes.items():
        setattr(rider, key, value)
    with _phone_conflict(db):
        return rider_to_out(rider_repo.save(db, rider))


@router.put(
    "/{rider_id}/trusted-contact",
    response_model=RiderOut,
    summary="Set the trusted contact",
)
def set_trusted_contact(rider: OwnRiderDep, body: TrustedContact, db: DbDep) -> RiderOut:
    rider.trusted_contact_name = body.name
    rider.trusted_contact_phone = body.phone
    rider.trusted_contact_email = body.email
    return rider_to_out(rider_repo.save(db, rider))


@router.delete(
    "/{rider_id}/trusted-contact",
    response_model=RiderOut,
    summary="Remove the trusted contact",
)
def remove_trusted_contact(rider: OwnRiderDep, db: DbDep) -> RiderOut:
    rider.trusted_contact_name = rider.trusted_contact_phone = rider.trusted_contact_email = None
    return rider_to_out(rider_repo.save(db, rider))


@router.get(
    "/{rider_id}/alerts",
    response_model=list[AlertOut],
    summary="A rider's safety alerts",
)
def rider_alerts(rider: OwnRiderDep, db: DbDep) -> list[AlertOut]:
    return [alert_to_out(a) for a in alert_repo.list_for_rider(db, rider.id)]


@router.get(
    "/{rider_id}/shift-logs",
    response_model=list[ShiftLogOut],
    summary="A rider's shift logs",
)
def rider_shift_logs(rider: OwnRiderDep, db: DbDep) -> list:
    return shift_repo.list_for_rider(db, rider.id)
