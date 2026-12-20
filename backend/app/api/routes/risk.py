import logging
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.deps import DbDep, RiskServiceDep, SettingsDep
from app.core.config import RiskThresholds
from app.repositories import risk_repo
from app.schemas.risk import (
    CompareEntry,
    CompareOut,
    CurrentRiskOut,
    HazardExplanation,
    HourlyRiskOut,
    MethodologyOut,
    RiskExplanationOut,
)
from app.services import risk_engine as engine
from app.services.risk_service import (
    ResolvedLocation,
    assessment_to_schema,
    current_hour,
    resolve_location,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/risk", tags=["risk"])

ZoneQ = Annotated[str | None, Query(description="Zone id or alias, e.g. 'noida' or 'shimla'")]
LatQ = Annotated[float | None, Query(ge=-90, le=90)]
LonQ = Annotated[float | None, Query(ge=-180, le=180)]
HillQ = Annotated[bool | None, Query(description="Force hill mode on/off (default: zone setting)")]
SpeedQ = Annotated[
    float | None,
    Query(gt=0, le=80, description="Riding speed for wind chill (default 30)"),
]

DISCLAIMER = (
    "Scores use first-version thresholds (IMD fog bands, standard wind-chill formula, "
    "CPCB PM2.5 bands). They are not scientifically validated for riders. Use them as guidance."
)


def persist(db: Session, loc: ResolvedLocation, assessments: list[engine.RiskAssessment]) -> None:
    """Store scores for known zones. A DB problem must not break the risk answer."""
    if loc.zone_id is None:
        return
    try:
        risk_repo.upsert_assessments(db, loc.zone_id, assessments)
    except SQLAlchemyError as exc:
        db.rollback()
        logger.warning("Could not store risk scores for %s: %s", loc.zone_id, exc)


@router.get("/current", response_model=CurrentRiskOut, summary="Current Ride Risk")
async def current_risk(
    db: DbDep,
    svc: RiskServiceDep,
    zone: ZoneQ = None,
    lat: LatQ = None,
    lon: LonQ = None,
    hill_mode: HillQ = None,
    riding_speed_kmh: SpeedQ = None,
) -> CurrentRiskOut:
    loc = resolve_location(zone, lat, lon, hill_mode)
    a = await svc.current(loc, riding_speed_kmh)
    if svc.is_baseline(hill_mode, riding_speed_kmh):
        persist(db, loc, [a])
    return CurrentRiskOut(location=loc.to_schema(), risk=assessment_to_schema(a))


@router.get("/hourly", response_model=HourlyRiskOut, summary="Hourly Ride Risk forecast")
async def hourly_risk(
    db: DbDep,
    svc: RiskServiceDep,
    zone: ZoneQ = None,
    lat: LatQ = None,
    lon: LonQ = None,
    hours: Annotated[int, Query(ge=1, le=48)] = 24,
    hill_mode: HillQ = None,
    riding_speed_kmh: SpeedQ = None,
) -> HourlyRiskOut:
    loc = resolve_location(zone, lat, lon, hill_mode)
    items = await svc.hourly(loc, current_hour(svc.tz), hours, riding_speed_kmh)
    if svc.is_baseline(hill_mode, riding_speed_kmh):
        persist(db, loc, items)
    return HourlyRiskOut(location=loc.to_schema(), hours=[assessment_to_schema(a) for a in items])


def _methods(t: RiskThresholds) -> dict[str, tuple[str, dict[str, float]]]:
    return {
        "fog": (
            "Visibility bands (IMD fog categories): mist under "
            f"{t.fog.clear_m:.0f} m, moderate under {t.fog.amber_below_m:.0f} m, dense under "
            f"{t.fog.red_below_m:.0f} m, very dense (max) under {t.fog.max_below_m:.0f} m.",
            t.fog.model_dump(),
        ),
        "chill": (
            "Wind chill = 13.12 + 0.6215T - 11.37V^0.16 + 0.3965TV^0.16, with V = wind + riding speed. "
            f"Amber below {t.chill.amber_below_c:.0f} °C, red below {t.chill.red_below_c:.0f} °C.",
            t.chill.model_dump(),
        ),
        "ice": (
            f"At or below {t.ice.freeze_c:.0f} °C: rain in last 6 h and humidity >= {t.ice.humid_pct:.0f}% "
            "are danger signs; one = amber, both = red; slopes/hills add risk.",
            t.ice.model_dump(),
        ),
        "snow": (
            f"Any snowfall = amber; over {t.snow.red_above_cm_h} cm/h or a closure report = red; "
            "freezing level at road height = low risk.",
            t.snow.model_dump(),
        ),
        "air": (
            f"PM2.5 {t.air.amber_from:.0f}-{t.air.red_above:.0f} µg/m³ = amber, above "
            f"{t.air.red_above:.0f} = red.",
            t.air.model_dump(),
        ),
    }


@router.get("/explain", response_model=RiskExplanationOut, summary="Explain a Ride Risk score")
async def explain_risk(
    svc: RiskServiceDep,
    settings: SettingsDep,
    zone: ZoneQ = None,
    lat: LatQ = None,
    lon: LonQ = None,
    at: Annotated[datetime | None, Query(description="Hour to explain (default: now)")] = None,
    hill_mode: HillQ = None,
    riding_speed_kmh: SpeedQ = None,
) -> RiskExplanationOut:
    loc = resolve_location(zone, lat, lon, hill_mode)
    if at is None:
        start = current_hour(svc.tz)
    else:
        # A time without an offset is read as India time.
        local = at.astimezone(svc.tz) if at.tzinfo else at.replace(tzinfo=svc.tz)
        start = local.replace(minute=0, second=0, microsecond=0)
    (a,) = await svc.hourly(loc, start, 1, riding_speed_kmh)
    t = settings.risk
    schema = assessment_to_schema(a)
    methods = _methods(t)
    hazards = []
    for name in engine.HAZARDS:
        score = a.scores[name]
        hazards.append(
            HazardExplanation(
                hazard=name,
                score=score,
                level=engine.level_for(score, t).value,
                reason=_reason_for(name, a),
                method=methods[name][0],
                thresholds=methods[name][1],
            )
        )
    top = a.reasons[0]
    summary = (
        f"{a.level.value.upper()} ({a.ride_risk}/100). Main hazard: {a.dominant}. {top}."
        if a.ride_risk > 0
        else "GREEN (0/100). No significant winter hazard."
    )
    return RiskExplanationOut(
        location=loc.to_schema(),
        valid_hour=a.valid_hour,
        ride_risk=a.ride_risk,
        level=schema.level,
        dominant=schema.dominant,
        summary=summary,
        hazards=hazards,
        disclaimer=DISCLAIMER,
    )


_REASON_PREFIX = {
    "fog": "Visibility",
    "chill": "Feels like",
    "ice": ("Black ice", "Near freezing"),
    "snow": ("Snowfall", "Heavy snowfall", "Freezing level", "Road closure"),
    "air": "PM2.5",
}


def _reason_for(hazard: str, a: engine.RiskAssessment) -> str | None:
    prefix = _REASON_PREFIX[hazard]
    return next((r for r in a.reasons if r.startswith(prefix)), None)


@router.get("/compare", response_model=CompareOut, summary="Compare current risk between places")
async def compare_risk(
    db: DbDep,
    svc: RiskServiceDep,
    zones: Annotated[list[str] | None, Query(description="Zones (default: noida, shimla)")] = None,
    a_lat: LatQ = None,
    a_lon: LonQ = None,
    a_name: Annotated[str | None, Query(max_length=80)] = None,
    b_lat: LatQ = None,
    b_lon: LonQ = None,
    b_name: Annotated[str | None, Query(max_length=80)] = None,
    riding_speed_kmh: SpeedQ = None,
) -> CompareOut:
    locations: list[ResolvedLocation] = []
    if a_lat is not None and a_lon is not None and b_lat is not None and b_lon is not None:
        loc_a = resolve_location(None, a_lat, a_lon)
        loc_b = resolve_location(None, b_lat, b_lon)
        locations = [
            ResolvedLocation(
                None, a_name or loc_a.name, loc_a.lat, loc_a.lon, loc_a.elevation_m, loc_a.is_hill
            ),
            ResolvedLocation(
                None, b_name or loc_b.name, loc_b.lat, loc_b.lon, loc_b.elevation_m, loc_b.is_hill
            ),
        ]
    else:
        for z in zones or ["noida", "shimla"]:
            locations.append(resolve_location(z, None, None))
    entries: list[CompareEntry] = []
    for loc in locations:
        a = await svc.current(loc, riding_speed_kmh)
        if svc.is_baseline(None, riding_speed_kmh):
            persist(db, loc, [a])
        entries.append(CompareEntry(location=loc.to_schema(), risk=assessment_to_schema(a)))
    ordered = sorted(entries, key=lambda e: e.risk.ride_risk)
    safer = None
    if len(ordered) >= 2 and ordered[0].risk.ride_risk < ordered[1].risk.ride_risk:
        safer = ordered[0].location.name
    parts = [
        f"{e.location.name}: {e.risk.level.value} {e.risk.ride_risk}/100 "
        f"({'clear' if e.risk.ride_risk == 0 else e.risk.dominant.value})"
        for e in entries
    ]
    summary = "; ".join(parts) + (f". Safer now: {safer}." if safer else ". Similar risk.")
    return CompareOut(
        valid_hour=entries[0].risk.valid_hour if entries else None,
        entries=entries,
        safer=safer,
        summary=summary,
    )


@router.get("/methodology", response_model=MethodologyOut, summary="How scores are calculated")
def methodology(settings: SettingsDep) -> MethodologyOut:
    t = settings.risk
    return MethodologyOut(
        formula="RideRisk = max(fog, chill, ice, snow, air), each 0-100",
        levels={
            "green": f"0-{t.levels.amber_from - 1}",
            "amber": f"{t.levels.amber_from}-{t.levels.red_from - 1}",
            "red": f"{t.levels.red_from}-100",
        },
        hazards={k: v[0] for k, v in _methods(t).items()},
        thresholds=t.model_dump(),
        disclaimer=DISCLAIMER,
    )
