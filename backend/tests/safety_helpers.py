"""Shared helpers for the v0.3 voice and safety tests."""

from __future__ import annotations

import itertools
from datetime import UTC, datetime

from app.core.config import Settings, get_settings

API = "/api/v1"

_numbers = itertools.count(9_000_000_001)


def utcnow() -> datetime:
    return datetime.now(UTC)


def fast_settings(**safety) -> Settings:
    """Settings with shortened safety timings (1-minute check-ins instead of 60)."""
    base = get_settings()
    values = dict(checkin_interval_min=1.0, response_window_min=1.0, reminder_window_min=1.0)
    values.update(safety)
    return base.model_copy(update={"safety": base.safety.model_copy(update=values)})


def with_settings(base: Settings | None = None, **top) -> Settings:
    base = base or get_settings()
    return base.model_copy(update=top)


def new_rider(
    client, name: str = "Ravi", language: str = "hi", phone: str | None = None
) -> tuple[str, dict[str, str]]:
    r = client.post(
        f"{API}/riders",
        json={
            "display_name": name,
            "phone": phone or f"+91{next(_numbers)}",
            "language": language,
            "home_zone_id": "noida-sec-62",
        },
    )
    assert r.status_code == 201, r.text
    body = r.json()
    return body["id"], {"Authorization": f"Bearer {body['access_token']}"}


def add_contact(client, headers, email="family@example.com", phone="+919876501234", notify_on=None, **extra):
    payload = {
        "name": "Sunita",
        "relationship": "sister",
        "email": email,
        "phone": phone,
        "consent": True,
        **extra,
    }
    if notify_on is not None:
        payload["notify_on"] = notify_on
    r = client.post(f"{API}/trusted-contacts", json=payload, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def start_session(client, headers, notify=True, lat=28.627, lon=77.3727):
    r = client.post(
        f"{API}/safety/sessions",
        json={"consent_location": True, "consent_notify_contacts": notify, "lat": lat, "lon": lon},
        headers=headers,
    )
    assert r.status_code == 201, r.text
    return r.json()
