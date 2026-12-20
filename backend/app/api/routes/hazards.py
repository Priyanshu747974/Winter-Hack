import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentRiderDep, DbDep, SettingsDep, rate_limit
from app.core.errors import NotFoundError
from app.models import HazardReport
from app.repositories import hazard_repo
from app.schemas.hazard import HazardCreate, HazardOut, NearbyHazard, NearbyHazardsOut, OwnHazardOut
from app.services import hazard_service

router = APIRouter(prefix="/hazards", tags=["hazards"])


@router.post(
    "",
    response_model=OwnHazardOut,
    status_code=status.HTTP_201_CREATED,
    summary="Report a hazard",
    dependencies=[rate_limit("hazard_per_min")],
)
def report_hazard(
    body: HazardCreate, rider: CurrentRiderDep, db: DbDep, settings: SettingsDep
) -> HazardReport:
    """Report fog, ice, snow, a parked vehicle, an accident, a closure or a pothole.
    Reports expire after 30 minutes (closures after 3 hours)."""
    return hazard_service.create_report(db, rider, body, settings)


@router.get("/nearby", response_model=NearbyHazardsOut, summary="Active hazards near a point")
def nearby_hazards(
    db: DbDep,
    lat: Annotated[float, Query(ge=-90, le=90)],
    lon: Annotated[float, Query(ge=-180, le=180)],
    radius_m: Annotated[float, Query(gt=0, le=50_000)] = 3000,
) -> NearbyHazardsOut:
    found = hazard_service.nearby(db, (lat, lon), radius_m)
    items = [
        NearbyHazard(**HazardOut.model_validate(h).model_dump(), distance_m=round(d, 1)) for h, d in found
    ]
    return NearbyHazardsOut(count=len(items), hazards=items)


@router.get("/{hazard_id}", response_model=HazardOut, summary="Get one hazard report")
def get_hazard(hazard_id: uuid.UUID, db: DbDep) -> HazardReport:
    h = hazard_repo.get(db, hazard_id)
    if h is None:
        raise NotFoundError(f"Hazard {hazard_id} not found")
    return h
