import uuid
from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentRiderDep, DbDep, RiskServiceDep
from app.api.routes.risk import persist
from app.core.errors import NotFoundError, ValidationFailedError
from app.core.zones import get_zone
from app.models import Rider, ShiftLog
from app.repositories import risk_repo, shift_repo
from app.schemas.shift import (
    DangerousHour,
    ShiftLogCreate,
    ShiftLogEnd,
    ShiftLogOut,
    ShiftPlanOut,
    TimeWindow,
)
from app.services import shift_service as shift
from app.services.risk_service import assessment_to_schema, resolve_location

router = APIRouter(prefix="/shift", tags=["shift planner"])


def _window_out(w: shift.Window) -> TimeWindow:
    return TimeWindow(
        start=w.start,
        end=w.end,
        hours=w.hours,
        level=w.level.value if w.level else None,
        dominant=w.dominant,
        label=w.label,
    )


@router.get("/plan", response_model=ShiftPlanOut, summary="Tonight's shift plan (6 PM to 8 AM)")
async def shift_plan(
    db: DbDep,
    svc: RiskServiceDep,
    zone: Annotated[str | None, Query(description="Zone id or alias")] = None,
    lat: Annotated[float | None, Query(ge=-90, le=90)] = None,
    lon: Annotated[float | None, Query(ge=-180, le=180)] = None,
    shift_date: Annotated[
        date | None,
        Query(alias="date", description="Evening the shift starts (default: tonight)"),
    ] = None,
    hill_mode: bool | None = None,
    riding_speed_kmh: Annotated[float | None, Query(gt=0, le=80)] = None,
) -> ShiftPlanOut:
    """Hourly Ride Risk from 6 PM to 8 AM, the safest continuous window,
    the hours to avoid, and why they are dangerous."""
    loc = resolve_location(zone, lat, lon, hill_mode)
    day = shift_date or shift.default_shift_date(datetime.now(svc.tz))
    start = shift.shift_start_for(day, svc.tz)
    hours = await svc.hourly(loc, start, shift.SHIFT_HOURS, riding_speed_kmh)
    if svc.is_baseline(hill_mode, riding_speed_kmh):
        persist(db, loc, hours)

    best = shift.best_window(hours)
    avoid = shift.avoid_windows(hours)
    dangerous = [
        DangerousHour(
            hour=a.valid_hour,
            ride_risk=a.ride_risk,
            dominant=a.dominant,
            reasons=a.reasons,
        )
        for a in hours
        if a.level == shift.RiskLevel.RED and a.valid_hour is not None
    ]
    return ShiftPlanOut(
        location=loc.to_schema(),
        shift_date=day,
        hours=[assessment_to_schema(a) for a in hours],
        best_window=_window_out(best) if best else None,
        avoid=[_window_out(w) for w in avoid],
        dangerous_hours=dangerous,
        summary=shift.summary_text(best, avoid),
    )


# ----------------------------- shift logs --------------------------------- #
def _own_log(db, rider: Rider, log_id: uuid.UUID) -> ShiftLog:
    log = shift_repo.get(db, log_id)
    if log is None or log.rider_id != rider.id:
        raise NotFoundError(f"Shift log {log_id} not found")
    return log


@router.post(
    "/logs",
    response_model=ShiftLogOut,
    status_code=status.HTTP_201_CREATED,
    summary="Start a shift log",
)
def start_shift_log(db: DbDep, rider: CurrentRiderDep, body: ShiftLogCreate) -> ShiftLog:
    if body.rider_id is not None and body.rider_id != rider.id:
        raise NotFoundError(f"Rider {body.rider_id} not found")
    zone_id: str | None = None
    lat = body.lat
    lon = body.lon
    location_name = body.location_name.strip() if body.location_name else None
    if body.zone_id:
        z = get_zone(body.zone_id)
        if z is None:
            raise NotFoundError(f"Unknown zone '{body.zone_id}'")
        zone_id = z.id
        lat = z.lat if lat is None else lat
        lon = z.lon if lon is None else lon
        location_name = location_name or z.name
    elif lat is None or lon is None:
        raise ValidationFailedError("Give either 'zone_id' or both 'lat' and 'lon'.")
    else:
        location_name = location_name or f"{lat:.4f}, {lon:.4f}"
    return shift_repo.add(
        db,
        ShiftLog(
            rider_id=rider.id,
            zone_id=zone_id,
            lat=lat,
            lon=lon,
            location_name=location_name,
            started_at=body.started_at or datetime.now(UTC),
        ),
    )


@router.post("/logs/{log_id}/end", response_model=ShiftLogOut, summary="End a shift log")
async def end_shift_log(
    db: DbDep,
    svc: RiskServiceDep,
    rider: CurrentRiderDep,
    log_id: uuid.UUID,
    body: ShiftLogEnd | None = None,
) -> ShiftLog:
    """Close the shift and attach a proof-of-conditions summary from stored risk scores
    (for seeded zones) or live coordinates snapshot (for any location in India)."""
    log = _own_log(db, rider, log_id)
    if log.ended_at is not None:
        raise ValidationFailedError("Shift already ended")
    ended = (body.ended_at if body and body.ended_at else None) or datetime.now(UTC)
    if ended <= log.started_at:
        raise ValidationFailedError("ended_at must be after started_at")

    log.ended_at = ended
    rows = (
        risk_repo.list_between(
            db,
            log.zone_id,
            log.started_at.replace(minute=0, second=0, microsecond=0),
            ended,
        )
        if log.zone_id
        else []
    )
    if rows:
        worst = max(rows, key=lambda r: r.ride_risk)
        log.worst_ride_risk = worst.ride_risk
        log.worst_level = worst.level
        log.conditions = {
            "hours_recorded": len(rows),
            "risky_hours": [
                {
                    "hour": r.valid_hour.isoformat(),
                    "level": r.level,
                    "dominant": r.dominant,
                    "ride_risk": r.ride_risk,
                    "visibility_m": r.visibility_m,
                    "feels_like_riding_c": r.feels_like_riding_c,
                }
                for r in rows
                if r.level != "green"
            ],
            "min_visibility_m": min(
                (r.visibility_m for r in rows if r.visibility_m is not None),
                default=None,
            ),
            "min_feels_like_c": min(
                (r.feels_like_riding_c for r in rows if r.feels_like_riding_c is not None),
                default=None,
            ),
        }
    elif log.lat is not None and log.lon is not None:
        try:
            loc = resolve_location(None, log.lat, log.lon)
            a = await svc.current(loc)
            log.worst_ride_risk = a.ride_risk
            log.worst_level = a.level.value
            log.conditions = {
                "hours_recorded": 1,
                "risky_hours": []
                if a.level.value == "green"
                else [
                    {
                        "hour": a.valid_hour.isoformat() if a.valid_hour else ended.isoformat(),
                        "level": a.level.value,
                        "dominant": a.dominant,
                        "ride_risk": a.ride_risk,
                        "visibility_m": a.inputs.visibility_m,
                        "feels_like_riding_c": a.feels_like_riding_c,
                    }
                ],
                "min_visibility_m": a.inputs.visibility_m,
                "min_feels_like_c": a.feels_like_riding_c,
            }
        except Exception:  # noqa: BLE001
            log.conditions = {"hours_recorded": 0, "note": "Live snapshot unavailable when shift ended"}
    else:
        log.conditions = {
            "hours_recorded": 0,
            "note": "No stored risk scores for this period",
        }
    return shift_repo.save(db, log)


@router.get("/logs/{log_id}", response_model=ShiftLogOut, summary="Get a shift log")
def get_shift_log(db: DbDep, rider: CurrentRiderDep, log_id: uuid.UUID) -> ShiftLog:
    return _own_log(db, rider, log_id)
