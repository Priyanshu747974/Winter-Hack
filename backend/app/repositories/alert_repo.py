"""Database access for safety_alerts."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import SafetyAlert


def add(db: Session, alert: SafetyAlert) -> SafetyAlert:
    db.add(alert)
    db.commit()
    db.refresh(alert)
    return alert


def get(db: Session, alert_id) -> SafetyAlert | None:
    return db.get(SafetyAlert, alert_id)


def save(db: Session, alert: SafetyAlert) -> SafetyAlert:
    db.commit()
    db.refresh(alert)
    return alert


def list_for_rider(db: Session, rider_id, limit: int = 50) -> list[SafetyAlert]:
    stmt = (
        select(SafetyAlert)
        .where(SafetyAlert.rider_id == rider_id)
        .order_by(SafetyAlert.created_at.desc())
        .limit(limit)
    )
    return list(db.scalars(stmt))
