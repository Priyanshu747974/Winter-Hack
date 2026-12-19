"""Insert or update the known zones. Safe to run many times.

python -m app.database.seed
"""

import logging

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.zones import ZONES
from app.database.connection import get_sessionmaker
from app.models import ZoneRecord

logger = logging.getLogger(__name__)


def seed_zones(session: Session) -> int:
    rows = [
        {
            "id": z.id,
            "name": z.name,
            "city": z.city,
            "lat": z.lat,
            "lon": z.lon,
            "elevation_m": z.elevation_m,
            "is_hill": z.is_hill,
        }
        for z in ZONES.values()
    ]
    stmt = insert(ZoneRecord).values(rows)
    stmt = stmt.on_conflict_do_update(
        index_elements=[ZoneRecord.id],
        set_={c: stmt.excluded[c] for c in ("name", "city", "lat", "lon", "elevation_m", "is_hill")},
    )
    session.execute(stmt)
    session.commit()
    return len(rows)


if __name__ == "__main__":
    logging.basicConfig(level="INFO")
    with get_sessionmaker()() as s:
        print(f"Seeded {seed_zones(s)} zones.")
