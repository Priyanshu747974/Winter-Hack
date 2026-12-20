"""FastAPI dependencies. Tests override these to plug in fakes."""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings

# --- added for voice and rider safety (v0.3) ---
from app.core.errors import NotFoundError, UnauthorizedError  # noqa: E402
from app.core.rate_limit import RateLimiter  # noqa: E402
from app.core.security import hash_token  # noqa: E402
from app.database.connection import get_db
from app.integrations.aws.audio_storage import AudioStore  # noqa: E402
from app.integrations.aws.polly import SpeechSynthesizer  # noqa: E402
from app.integrations.aws.sns import NotificationGateway  # noqa: E402
from app.models import Rider  # noqa: E402
from app.repositories import rider_repo, safety_repo  # noqa: E402
from app.services.alert_service import LogNotifier, Notifier

# --- added for risk-aware routing ---
from app.services.elevation_service import ElevationCache, ElevationService, make_elevation_service
from app.services.escalation_service import SnsAlertNotifier  # noqa: E402
from app.services.geocoding_service import GeocodingProvider, NominatimGeocoder
from app.services.risk_service import RiskService
from app.services.route_analysis_service import RouteAnalysisService
from app.services.route_service import RouteService, RoutingProvider, make_router
from app.services.routing_provider import OsrmRoutingProvider, RoadRoutingProvider, RouteCache
from app.services.voice_service import VoiceService  # noqa: E402
from app.services.weather_service import WeatherProvider

bearer_scheme = HTTPBearer(auto_error=False, description="Rider access token from POST /riders")

SettingsDep = Annotated[Settings, Depends(get_settings)]
DbDep = Annotated[Session, Depends(get_db)]


def get_weather_provider(request: Request) -> WeatherProvider:
    return request.app.state.weather


def get_routing_provider(request: Request, settings: SettingsDep) -> RoutingProvider:
    return make_router(settings, request.app.state.http)


WeatherDep = Annotated[WeatherProvider, Depends(get_weather_provider)]
RouterDep = Annotated[RoutingProvider, Depends(get_routing_provider)]


def get_risk_service(weather: WeatherDep, settings: SettingsDep) -> RiskService:
    return RiskService(weather, settings)


def get_route_service(weather: WeatherDep, settings: SettingsDep) -> RouteService:
    return RouteService(weather, settings)


RiskServiceDep = Annotated[RiskService, Depends(get_risk_service)]
RouteServiceDep = Annotated[RouteService, Depends(get_route_service)]


# --------------------------------------------------------------------------- #
# Risk-aware routing (added). Caches live on app.state so they survive requests.
# --------------------------------------------------------------------------- #
def _state(request: Request, name: str, factory):
    value = getattr(request.app.state, name, None)
    if value is None:
        value = factory()
        setattr(request.app.state, name, value)
    return value


def get_road_router(request: Request, settings: SettingsDep) -> RoadRoutingProvider:
    cache = _state(request, "route_cache", lambda: RouteCache(settings.route_cache_ttl_s))
    return OsrmRoutingProvider(settings, request.app.state.http, cache)


def get_elevation_service(request: Request, settings: SettingsDep, weather: WeatherDep) -> ElevationService:
    cache = _state(
        request,
        "elevation_cache",
        lambda: ElevationCache(settings.elevation_cache_ttl_s, settings.elevation_cache_max_entries),
    )
    return make_elevation_service(settings, request.app.state.http, weather, cache)


def get_geocoder(request: Request, settings: SettingsDep) -> GeocodingProvider:
    state = _state(request, "geocoder_state", dict)
    return NominatimGeocoder(settings, request.app.state.http, state)


RoadRouterDep = Annotated[RoadRoutingProvider, Depends(get_road_router)]
ElevationDep = Annotated[ElevationService, Depends(get_elevation_service)]
GeocoderDep = Annotated[GeocodingProvider, Depends(get_geocoder)]


def get_route_analysis_service(
    router: RoadRouterDep, weather: WeatherDep, elevation: ElevationDep, settings: SettingsDep
) -> RouteAnalysisService:
    return RouteAnalysisService(router, weather, elevation, settings)


RouteAnalysisDep = Annotated[RouteAnalysisService, Depends(get_route_analysis_service)]


# --------------------------------------------------------------------------- #
# Voice and rider safety (added in v0.3). AWS gateways are built once in
# main.lifespan (MOCK or REAL) and kept on app.state; tests override these.
# --------------------------------------------------------------------------- #
def get_polly(request: Request) -> SpeechSynthesizer:
    return request.app.state.polly


def get_sns(request: Request) -> NotificationGateway:
    return request.app.state.sns


def get_audio_store(request: Request) -> AudioStore:
    return request.app.state.audio_store


PollyDep = Annotated[SpeechSynthesizer, Depends(get_polly)]
SnsDep = Annotated[NotificationGateway, Depends(get_sns)]
AudioStoreDep = Annotated[AudioStore, Depends(get_audio_store)]


def get_voice_service(settings: SettingsDep, polly: PollyDep, store: AudioStoreDep) -> VoiceService:
    return VoiceService(settings, polly, store)


VoiceDep = Annotated[VoiceService, Depends(get_voice_service)]


def get_notifier(db: DbDep, settings: SettingsDep, sns: SnsDep) -> Notifier:
    """Notifier for POST /alerts. "log" keeps the v0.2 behaviour; "sns" uses trusted contacts."""
    if settings.alert_notifier.lower() == "sns":
        return SnsAlertNotifier(db, sns, settings)
    return LogNotifier()


NotifierDep = Annotated[Notifier, Depends(get_notifier)]


def get_current_rider(
    db: DbDep,
    settings: SettingsDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> Rider:
    """The rider who owns the bearer token. Cognito can replace this function later."""
    if credentials is None or not credentials.credentials:
        raise UnauthorizedError("Missing rider token. Send 'Authorization: Bearer <access_token>'.")
    cred = safety_repo.credential_by_hash(db, hash_token(credentials.credentials))
    now = datetime.now(UTC)
    if cred is None or safety_repo.credential_expired(cred, now, settings.token_idle_days):
        raise UnauthorizedError("Invalid or expired rider token. Please sign in again.")
    rider = rider_repo.get(db, cred.rider_id)
    if rider is None:
        raise UnauthorizedError("Invalid rider token")
    safety_repo.touch_credential(db, cred, now)
    return rider


CurrentRiderDep = Annotated[Rider, Depends(get_current_rider)]


def get_own_rider(rider_id: uuid.UUID, rider: CurrentRiderDep) -> Rider:
    """The signed-in rider, only if the `rider_id` in the path is their own.

    Someone else's id answers 404, exactly like an id that does not exist."""
    if rider_id != rider.id:
        raise NotFoundError(f"Rider {rider_id} not found")
    return rider


OwnRiderDep = Annotated[Rider, Depends(get_own_rider)]


def client_ip(request: Request, settings: Settings) -> str:
    """The caller's address, for limits on endpoints that work without sign-in.

    Behind a proxy every request comes from the proxy's address, so the proxy must
    overwrite CLIENT_IP_HEADER with the real one. Leave it unset without such a proxy:
    a caller could otherwise send any value."""
    if settings.client_ip_header:
        forwarded = request.headers.get(settings.client_ip_header, "").strip()
        if forwarded:
            return forwarded[:64]
    return request.client.host if request.client else "unknown"


def get_rate_limiter(request: Request) -> RateLimiter:
    return _state(request, "rate_limiter", RateLimiter)


def rate_limit(name: str, window_s: float = 60.0):
    """Dependency factory: limit `name` per rider, using settings.rate_limits.<name>."""

    def _check(request: Request, rider: CurrentRiderDep, settings: SettingsDep) -> None:
        limit = getattr(settings.rate_limits, name)
        get_rate_limiter(request).check(f"{name}:{rider.id}", limit, window_s)

    return Depends(_check)
