"""Database access for shift_logs."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ShiftLog


def add(db: Session, log: ShiftLog) -> ShiftLog:
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


def get(db: Session, log_id) -> ShiftLog | None:
    return db.get(ShiftLog, log_id)


def save(db: Session, log: ShiftLog) -> ShiftLog:
    db.commit()
    db.refresh(log)
    return log


def list_for_rider(db: Session, rider_id, limit: int = 50) -> list[ShiftLog]:
    stmt = (
        select(ShiftLog)
        .where(ShiftLog.rider_id == rider_id)
        .order_by(ShiftLog.started_at.desc())
        .limit(limit)
    )
    return list(db.scalars(stmt))
