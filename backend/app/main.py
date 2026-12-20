"""Night Rider API entry point.

Run locally:
    uvicorn app.main:app --reload
Swagger UI: http://127.0.0.1:8000/docs
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    alerts,
    detection_events,
    hazards,
    health,
    internal,
    notifications,
    rider_tokens,
    riders,
    risk,
    route,
    safety,
    shift,
    trusted_contacts,
    voice,
    weather,
    zones,
)
from app.core.config import get_settings
from app.core.errors import register_exception_handlers
from app.core.logging import log_requests, setup_logging
from app.core.production import check_production
from app.integrations.aws.audio_storage import make_audio_store
from app.integrations.aws.polly import make_polly
from app.integrations.aws.sns import make_sns
from app.services.safety_scheduler import SafetyScheduler
from app.services.weather_service import OpenMeteoWeatherService

API_PREFIX = "/api/v1"


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    # One shared HTTP client for the whole app (connection pooling).
    async with httpx.AsyncClient(headers={"User-Agent": "night-rider/0.3"}) as client:
        app.state.http = client
        app.state.weather = OpenMeteoWeatherService(settings, client)
        # v0.3: AWS gateways (MOCK by default: no credentials, no network) and the
        # safety scheduler. Built here once so REAL-mode clients are reused.
        app.state.polly = make_polly(settings)
        app.state.sns = make_sns(settings)
        app.state.audio_store = make_audio_store(settings, API_PREFIX)
        scheduler = SafetyScheduler(app.state.sns, settings)
        scheduler.start()
        try:
            yield
        finally:
            scheduler.shutdown()


def create_app() -> FastAPI:
    settings = get_settings()
    setup_logging(settings.log_level, settings.log_format)
    check_production(settings)

    app = FastAPI(
        title=settings.app_name,
        version=settings.version,
        description=(
            "Winter safety co-pilot for night delivery riders in North India. "
            "Scores fog, riding chill, black ice, snow and air pollution; "
            "Ride Risk = max of the five."
        ),
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    log_requests(app)
    register_exception_handlers(app)

    for module in (health, zones, weather, risk, shift, route, hazards, riders, alerts):
        app.include_router(module.router, prefix=API_PREFIX)
    # v0.3: voice and rider safety
    for module in (rider_tokens, voice, safety, trusted_contacts, notifications, detection_events, internal):
        app.include_router(module.router, prefix=API_PREFIX)

    @app.get("/", include_in_schema=False)
    def root() -> dict[str, str]:
        return {
            "name": settings.app_name,
            "docs": "/docs",
            "health": f"{API_PREFIX}/health",
        }

    return app


app = create_app()
