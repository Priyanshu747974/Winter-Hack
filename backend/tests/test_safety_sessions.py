"""Safety session lifecycle, consent and rider-specific access."""

from datetime import datetime, timedelta

from tests.safety_helpers import API, new_rider, start_session, utcnow


def test_session_needs_token_and_location_consent(client):
    assert client.post(f"{API}/safety/sessions", json={"consent_location": True}).status_code == 401
    _, h = new_rider(client)
    r = client.post(f"{API}/safety/sessions", json={"consent_location": False}, headers=h)
    assert r.status_code == 422


def test_start_schedules_first_checkin_after_60_minutes(client):
    _, h = new_rider(client)
    before = utcnow()
    s = start_session(client, h)
    assert s["status"] == "active" and s["checkin_interval_min"] == 60
    due = datetime.fromisoformat(s["next_checkin_at"])
    assert timedelta(minutes=59) < due - before < timedelta(minutes=61)
    assert s["open_checkin"]["status"] == "scheduled"
    assert "not an emergency service" in s["disclaimer"]
    assert s["warnings"]  # no verified contact yet: the rider is told nobody will be alerted


def test_one_open_session_per_rider(client):
    _, h = new_rider(client)
    start_session(client, h)
    r = client.post(f"{API}/safety/sessions", json={"consent_location": True}, headers=h)
    assert r.status_code == 409


def test_other_riders_cannot_see_a_session(client):
    _, h = new_rider(client)
    s = start_session(client, h)
    _, other = new_rider(client, "Ajay")
    assert client.get(f"{API}/safety/sessions/{s['id']}", headers=other).status_code == 404
    assert client.post(f"{API}/safety/sessions/{s['id']}/end", headers=other).status_code == 404
    assert client.get(f"{API}/safety/sessions/{s['id']}", headers=h).status_code == 200


def test_pause_break_resume_end(client):
    _, h = new_rider(client)
    s = start_session(client, h)
    sid = s["id"]
    r = client.post(f"{API}/safety/sessions/{sid}/pause", json={"minutes": 30}, headers=h)
    assert r.status_code == 200 and r.json()["status"] == "paused" and r.json()["open_checkin"] is None
    r = client.post(f"{API}/safety/sessions/{sid}/resume", headers=h)
    assert r.json()["status"] == "active" and r.json()["open_checkin"]["status"] == "scheduled"
    r = client.post(f"{API}/safety/sessions/{sid}/break", json={"minutes": 90}, headers=h)
    assert r.status_code == 422  # breaks are limited to 60 minutes by default
    r = client.post(f"{API}/safety/sessions/{sid}/break", json={"minutes": 20}, headers=h)
    assert r.json()["status"] == "on_break"
    r = client.post(f"{API}/safety/sessions/{sid}/end", headers=h)
    assert r.json()["status"] == "ended" and r.json()["ended_at"]
    assert client.post(f"{API}/safety/sessions/{sid}/end", headers=h).status_code == 200  # idempotent
    assert client.post(f"{API}/safety/sessions/{sid}/resume", headers=h).status_code == 409
    assert client.get(f"{API}/safety/sessions/active", headers=h).status_code == 404
    events = [e["event_type"] for e in client.get(f"{API}/safety/sessions/{sid}/events", headers=h).json()]
    assert events[0] == "session_started" and events[-1] == "session_ended"
    assert {"session_paused", "session_resumed", "session_break"} <= set(events)
    start_session(client, h)  # a new session can start after the old one ended


def test_session_can_link_to_existing_shift_log(client):
    rider_id, h = new_rider(client)
    log = client.post(
        f"{API}/shift/logs", json={"rider_id": rider_id, "zone_id": "noida-sec-62"}, headers=h
    ).json()
    r = client.post(
        f"{API}/safety/sessions", json={"consent_location": True, "shift_log_id": log["id"]}, headers=h
    )
    assert r.status_code == 201 and r.json()["shift_log_id"] == log["id"]
