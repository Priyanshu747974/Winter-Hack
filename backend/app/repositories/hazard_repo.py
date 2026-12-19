"""Database access for hazard_reports."""

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import HazardReport


def add(db: Session, report: HazardReport) -> HazardReport:
    db.add(report)
    db.commit()
    db.refresh(report)
    return report


def get(db: Session, hazard_id) -> HazardReport | None:
    return db.get(HazardReport, hazard_id)


def active_in_box(
    db: Session,
    now: datetime,
    min_lat: float,
    max_lat: float,
    min_lon: float,
    max_lon: float,
) -> list[HazardReport]:
    stmt = select(HazardReport).where(
        HazardReport.expires_at > now,
        HazardReport.lat.between(min_lat, max_lat),
        HazardReport.lon.between(min_lon, max_lon),
    )
    return list(db.scalars(stmt))
