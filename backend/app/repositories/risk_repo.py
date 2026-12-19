"""Database access for risk_grid."""

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import RiskGrid
from app.services.risk_engine import RiskAssessment


def upsert_assessments(db: Session, zone_id: str, assessments: list[RiskAssessment]) -> int:
    """Insert or update one row per (zone, hour)."""
    rows = []
    for a in assessments:
        if a.valid_hour is None:
            continue
        i = a.inputs
        rows.append(
            {
                "zone_id": zone_id,
                "valid_hour": a.valid_hour,
                "visibility_m": i.visibility_m,
                "temp_c": i.temp_c,
                "wind_kmh": i.wind_kmh,
                "humidity_pct": i.humidity_pct,
                "rain_6h_mm": i.rain_6h_mm,
                "snowfall_cm": i.snowfall_cm,
                "freezing_level_m": i.freezing_level_m,
                "pm25": i.pm25,
                "feels_like_riding_c": a.feels_like_riding_c,
                "s_fog": a.scores["fog"],
                "s_chill": a.scores["chill"],
                "s_ice": a.scores["ice"],
                "s_snow": a.scores["snow"],
                "s_air": a.scores["air"],
                "ride_risk": a.ride_risk,
                "level": a.level.value,
                "dominant": a.dominant,
            }
        )
    if not rows:
        return 0
    stmt = insert(RiskGrid).values(rows)
    update_cols = {k: stmt.excluded[k] for k in rows[0] if k not in ("zone_id", "valid_hour")}
    stmt = stmt.on_conflict_do_update(constraint="uq_risk_grid_zone_hour", set_=update_cols)
    db.execute(stmt)
    db.commit()
    return len(rows)


def list_between(db: Session, zone_id: str, start: datetime, end: datetime) -> list[RiskGrid]:
    stmt = (
        select(RiskGrid)
        .where(
            RiskGrid.zone_id == zone_id,
            RiskGrid.valid_hour >= start,
            RiskGrid.valid_hour < end,
        )
        .order_by(RiskGrid.valid_hour)
    )
    return list(db.scalars(stmt))
