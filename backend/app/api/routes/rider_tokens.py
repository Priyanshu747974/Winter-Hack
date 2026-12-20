"""Rider access tokens (v0.3)."""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from fastapi.security import HTTPAuthorizationCredentials

from app.api.deps import DbDep, SettingsDep, bearer_scheme, client_ip, get_rate_limiter
from app.core.errors import ConflictError, NotFoundError, UnauthorizedError
from app.core.security import hash_token, new_token
from app.models import RiderCredential
from app.repositories import rider_repo, safety_repo
from app.schemas.rider import AccessTokenOut

router = APIRouter(prefix="/riders", tags=["rider access (v0.3)"])


def issue_token(db, rider_id) -> str:
    """Create or replace the rider's token. The caller commits."""
    token = new_token()
    cred = safety_repo.credential_for_rider(db, rider_id)
    if cred is None:
        db.add(RiderCredential(rider_id=rider_id, token_hash=hash_token(token)))
    else:
        cred.token_hash = hash_token(token)
        cred.rotated_at = cred.last_used_at = datetime.now(UTC)
    return token


@router.post(
    "/{rider_id}/access-token",
    response_model=AccessTokenOut,
    status_code=status.HTTP_201_CREATED,
    summary="Get (or rotate) a rider's access token",
)
def claim_or_rotate_token(
    rider_id: uuid.UUID,
    request: Request,
    db: DbDep,
    settings: SettingsDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> AccessTokenOut:
    """For riders created before v0.3 (who never received a token): works once, while
    no token exists. To rotate an existing token, send the current one as Bearer."""
    get_rate_limiter(request).check(
        f"token_claim:{client_ip(request, settings)}", settings.rate_limits.token_claim_per_hour, 3600
    )
    if credentials is None and not settings.legacy_token_claim:
        raise UnauthorizedError("Please sign in again.")
    if rider_repo.get(db, rider_id) is None:
        raise NotFoundError(f"Rider {rider_id} not found")
    cred = safety_repo.credential_for_rider(db, rider_id)
    valid = (
        credentials is not None and hash_token(credentials.credentials) == cred.token_hash if cred else False
    )
    if cred is None and not settings.legacy_token_claim:
        raise UnauthorizedError("Please sign in again.")
    if valid and safety_repo.credential_expired(cred, datetime.now(UTC), settings.token_idle_days):
        raise UnauthorizedError("Please sign in again.")
    if cred is not None and not valid:
        raise ConflictError("This rider already has a token. Send the current token as Bearer to rotate it.")
    token = issue_token(db, rider_id)
    safety_repo.audit(db, rider_id, None, "token_rotated" if cred else "token_issued")
    db.commit()
    return AccessTokenOut(rider_id=rider_id, access_token=token)
