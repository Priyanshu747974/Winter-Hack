"""Integration status and internal hooks (v0.3)."""

import hmac
from typing import Annotated

from fastapi import APIRouter, Header, Request
from pydantic import BaseModel

from app.api.deps import SettingsDep, SnsDep
from app.core.errors import ForbiddenError, NotFoundError
from app.database.connection import get_sessionmaker
from app.schemas.safety import SweepOut
from app.services import checkin_service, safety_scheduler

router = APIRouter(tags=["integrations (v0.3)"])


class IntegrationStatus(BaseModel):
    aws_mode: str
    polly: str
    sns: str
    audio_storage: str
    aws_region: str
    polly_voice: str
    sns_topic_configured: bool
    scheduler: str
    alert_notifier: str
    note: str = "No credentials or secrets are ever returned by this API."


@router.get(
    "/integrations/status", response_model=IntegrationStatus, summary="MOCK/REAL mode of each AWS service"
)
def integrations_status(request: Request, settings: SettingsDep) -> IntegrationStatus:
    state = request.app.state
    return IntegrationStatus(
        aws_mode=settings.aws_mode,
        polly=f"{settings.polly_effective_mode} ({getattr(state.polly, 'provider', '?')})",
        sns=f"{settings.sns_effective_mode} ({getattr(state.sns, 'provider', '?')})",
        audio_storage=getattr(state.audio_store, "kind", "?"),
        aws_region=settings.aws_region,
        polly_voice=f"{settings.polly_voice_id} / {settings.polly_engine} / {settings.polly_language_code}",
        sns_topic_configured=bool(settings.sns_topic_arn),
        scheduler=settings.safety.scheduler,
        alert_notifier=settings.alert_notifier,
    )


def _check_key(settings, key: str | None) -> None:
    if settings.internal_api_key is None:
        raise NotFoundError("Not found")  # internal endpoints are off
    if not key or not hmac.compare_digest(key, settings.internal_api_key.get_secret_value()):
        raise ForbiddenError("Invalid internal key")


@router.post(
    "/internal/safety/sweep", response_model=SweepOut, summary="Run one safety sweep (for EventBridge)"
)
def internal_sweep(
    settings: SettingsDep, sns: SnsDep, x_internal_key: Annotated[str | None, Header()] = None
) -> SweepOut:
    """Disabled unless INTERNAL_API_KEY is set. Safe to call any number of times."""
    _check_key(settings, x_internal_key)
    return checkin_service.sweep(get_sessionmaker(), sns, settings)


@router.post("/internal/maintenance/cleanup", summary="Apply the data-retention policy")
def internal_cleanup(settings: SettingsDep, x_internal_key: Annotated[str | None, Header()] = None) -> dict:
    _check_key(settings, x_internal_key)
    return safety_scheduler.cleanup(settings)
