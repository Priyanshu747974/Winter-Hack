from fastapi import APIRouter
from pydantic import BaseModel

from app.api.deps import SettingsDep
from app.database.connection import check_database

router = APIRouter(tags=["health"])


class HealthOut(BaseModel):
    status: str
    db: str
    version: str


@router.get("/health", response_model=HealthOut, summary="Health check")
def health(settings: SettingsDep) -> HealthOut:
    """Cheap check used by load balancers. `status` is `ok` even if the DB is down,
    so the container is not restarted for a database problem; check `db`."""
    return HealthOut(status="ok", db="ok" if check_database() else "down", version=settings.version)
