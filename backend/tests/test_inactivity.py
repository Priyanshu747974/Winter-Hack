"""Inactivity is a possible concern only: it asks the rider, it never alerts anyone directly."""

from datetime import datetime, timedelta

from app.database.connection import get_sessionmaker
from app.services import checkin_service
from tests.safety_helpers import API, add_contact, fast_settings, new_rider, start_session

HOME = (28.627, 77.3727)


def loc(client, h, lat=HOME[0], lon=HOME[1], **extra):
    r = client.post(f"{API}/safety/location-update", json={"lat": lat, "lon": lon, **extra}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def test_small_jitter_is_not_movement(client):
    _, h = new_rider(client)
    start_session(client, h)
    out = loc(client, h, lat=HOME[0] + 0.0002)  # ~22 m
    assert out["accepted"] and out["moved"] is False and out["concern"] == "none"
    assert loc(client, h, lat=HOME[0] + 0.002)["moved"] is True  # ~220 m
    assert loc(client, h, speed_kmh=25)["moved"] is True
    assert loc(client, h, moving=True)["moved"] is True


def test_inaccurate_fix_is_not_used_for_movement(client):
    _, h = new_rider(client)
    start_session(client, h)
    out = loc(client, h, lat=HOME[0] + 0.01, accuracy_m=500)
    assert out["accepted"] and out["moved"] is False and "inaccurate" in out["note"]


def test_stale_and_future_updates_are_ignored(client):
    _, h = new_rider(client)
    s = start_session(client, h)
    old = (datetime.fromisoformat(s["started_at"]) - timedelta(minutes=5)).isoformat()
    assert loc(client, h, recorded_at=old)["accepted"] is False
    future = (datetime.fromisoformat(s["started_at"]) + timedelta(hours=1)).isoformat()
    assert loc(client, h, recorded_at=future)["accepted"] is False


def test_location_update_needs_an_open_session(client):
    _, h = new_rider(client)
    r = client.post(f"{API}/safety/location-update", json={"lat": 28.6, "lon": 77.3}, headers=h)
    assert r.status_code == 404


def test_long_stillness_starts_a_checkin_not_an_alert(client, use_settings, sns):
    settings = use_settings(fast_settings(checkin_interval_min=60, inactivity_threshold_min=20))
    _, h = new_rider(client)
    add_contact(client, h)
    s = start_session(client, h)
    t0 = datetime.fromisoformat(s["started_at"])
    sweeper = get_sessionmaker()
    assert (
        checkin_service.sweep(sweeper, sns, settings, now=t0 + timedelta(minutes=19)).inactivity_checks == 0
    )
    out = checkin_service.sweep(sweeper, sns, settings, now=t0 + timedelta(minutes=21))
    assert out.inactivity_checks == 1 and sns.published == []
    (c,) = client.get(f"{API}/safety/checkins/pending", headers=h).json()
    assert c["kind"] == "inactivity" and c["status"] == "prompted"
    # No duplicate check-in while one is open.
    again = checkin_service.sweep(sweeper, sns, settings, now=t0 + timedelta(minutes=21, seconds=30))
    assert again.inactivity_checks == 0
    client.post(f"{API}/safety/checkins/{c['id']}/confirm", headers=h)
    assert client.get(f"{API}/safety/checkins/pending", headers=h).json() == []


def test_location_update_itself_flags_inactivity(client, use_settings):
    use_settings(fast_settings(checkin_interval_min=60, inactivity_threshold_min=0))
    _, h = new_rider(client)
    start_session(client, h)
    out = loc(client, h)
    assert out["concern"] == "possible_inactivity"
    assert out["open_checkin"]["kind"] == "inactivity" and out["open_checkin"]["status"] == "prompted"


def test_paused_session_is_not_evaluated(client, use_settings):
    use_settings(fast_settings(checkin_interval_min=60, inactivity_threshold_min=0))
    _, h = new_rider(client)
    s = start_session(client, h)
    client.post(f"{API}/safety/sessions/{s['id']}/break", json={"minutes": 15}, headers=h)
    out = loc(client, h)
    assert out["concern"] == "none" and "on_break" in out["note"]
