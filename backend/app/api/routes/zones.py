from fastapi import APIRouter

from app.core.errors import NotFoundError
from app.core.zones import ZONES, get_zone
from app.schemas.zone import ZoneOut

router = APIRouter(prefix="/zones", tags=["zones"])


@router.get("", response_model=list[ZoneOut], summary="List supported zones")
def list_zones() -> list[ZoneOut]:
    return [ZoneOut(**z.__dict__) for z in ZONES.values()]


@router.get("/{zone_id}", response_model=ZoneOut, summary="Get one zone (id or alias)")
def get_one(zone_id: str) -> ZoneOut:
    z = get_zone(zone_id)
    if z is None:
        raise NotFoundError(f"Unknown zone '{zone_id}'")
    return ZoneOut(**z.__dict__)
