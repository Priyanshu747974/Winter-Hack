"""Shared test setup.

* Uses a separate database (TEST_DATABASE_URL, default nightrider_test).
* Replaces Open-Meteo with a fake that serves synthetic scenarios, so tests
  never touch the network.
"""

from __future__ import annotations

import os
import tempfile
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://nightrider:nightrider@localhost:5432/nightrider_test"
)
os.environ["APP_ENV"] = "test"

# v0.3: automated tests must never reach AWS or cost money.
# MOCK mode everywhere, no background scheduler, dummy credentials so that even an
# accidental real boto3 client could not sign requests for a real account.
os.environ["AWS_MODE"] = "mock"
os.environ.pop("POLLY_MODE", None)
os.environ.pop("SNS_MODE", None)
os.environ.pop("AWS_PROFILE", None)
os.environ["AWS_ACCESS_KEY_ID"] = "testing"
os.environ["AWS_SECRET_ACCESS_KEY"] = "testing"
os.environ["AWS_SESSION_TOKEN"] = "testing"
os.environ["AUDIO_STORAGE"] = "local"
os.environ["AUDIO_LOCAL_DIR"] = tempfile.mkdtemp(prefix="nr-audio-")
os.environ["SAFETY__SCHEDULER"] = "off"
os.environ["ALERT_NOTIFIER"] = "log"
os.environ.pop("INTERNAL_API_KEY", None)

from fastapi.testclient import TestClient  # noqa: E402

from app.api.deps import get_weather_provider  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.database.base import Base  # noqa: E402
from app.database.connection import get_engine, get_sessionmaker  # noqa: E402
from app.database.seed import seed_zones  # noqa: E402
from app.main import create_app  # noqa: E402
from app.services.weather_service import HourlyWeather, merge_air, parse_air_quality, parse_forecast  # noqa: E402
from tests.scenarios import air_payload, forecast_payload  # noqa: E402

IST = ZoneInfo("Asia/Kolkata")


class FakeWeather:
    """Serves synthetic hourly weather from yesterday to 3 days ahead."""

    def __init__(self) -> None:
        self.calls = 0

    async def get_hourly(self, points: list[tuple[float, float]]) -> list[list[HourlyWeather]]:
        self.calls += 1
        start = (datetime.now(IST) - timedelta(days=1)).date()
        fc = forecast_payload(points, start)
        aq = air_payload(points, start)
        per_loc = parse_forecast(fc, IST)
        pms = parse_air_quality(aq)
        return [merge_air(h, pm) for h, pm in zip(per_loc, pms, strict=True)]

    async def get_elevations(self, points: list[tuple[float, float]]) -> list[float]:
        return [2200.0 + i * 30 if lat > 30 else 200.0 for i, (lat, _) in enumerate(points)]


@pytest.fixture(scope="session")
def settings():
    return get_settings()


@pytest.fixture(scope="session")
def _database():
    engine = get_engine()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with get_sessionmaker()() as s:
        seed_zones(s)
    yield
    Base.metadata.drop_all(engine)


@pytest.fixture()
def client(_database):
    app = create_app()
    fake = FakeWeather()
    app.dependency_overrides[get_weather_provider] = lambda: fake
    with TestClient(app) as c:
        c.fake_weather = fake  # type: ignore[attr-defined]
        yield c


# ------------------------------- v0.3 fixtures ------------------------------ #
@pytest.fixture()
def sns(client):
    """The MockSns instance the app uses (records every publish)."""
    return client.app.state.sns


@pytest.fixture()
def polly(client):
    return client.app.state.polly


@pytest.fixture()
def use_settings(client):
    """Replace the settings the API sees, e.g. use_settings(fast_settings())."""

    def _apply(custom):
        client.app.dependency_overrides[get_settings] = lambda: custom
        return custom

    yield _apply
    client.app.dependency_overrides.pop(get_settings, None)


@pytest.fixture(autouse=True)
def _fresh_audio_cache():
    """Each test starts with an empty local audio cache."""
    import shutil

    shutil.rmtree(os.environ["AUDIO_LOCAL_DIR"], ignore_errors=True)
    yield


V03_TABLES = (
    "notification_events",
    "safety_audit_events",
    "detection_events",
    "voice_warning_events",
    "safety_checkins",
    "safety_sessions",
    "trusted_contacts",
    "riders",  # also empties credentials, hazard reports, shift logs and alerts
)


@pytest.fixture(autouse=True)
def _clean_safety_tables(request):
    """The safety sweep is global and phone numbers are unique, so each test starts empty."""
    if "client" not in request.fixturenames:
        yield
        return
    request.getfixturevalue("_database")
    from sqlalchemy import text

    with get_engine().begin() as conn:
        conn.execute(text(f"TRUNCATE {', '.join(V03_TABLES)} CASCADE"))
    yield
