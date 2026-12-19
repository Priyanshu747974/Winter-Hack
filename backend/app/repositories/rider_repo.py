"""Database access for riders."""

from sqlalchemy.orm import Session

from app.models import Rider


def add(db: Session, rider: Rider) -> Rider:
    db.add(rider)
    db.commit()
    db.refresh(rider)
    return rider


def get(db: Session, rider_id) -> Rider | None:
    return db.get(Rider, rider_id)


def save(db: Session, rider: Rider) -> Rider:
    db.commit()
    db.refresh(rider)
    return rider
