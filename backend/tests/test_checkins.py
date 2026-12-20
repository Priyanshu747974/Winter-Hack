"""60-minute check-ins with a shortened interval and a fake clock, no-response escalation,
SNS (mock) notification, failure handling and duplicate prevention."""

import threading
from datetime import datetime, timedelta

from app.database.connection import get_sessionmaker
from app.services import checkin_service
from tests.safety_helpers import API, add_contact, fast_settings, new_rider, start_session

M = timedelta(minutes=1, seconds=1)


def setup(client, use_settings, *, contact=True, notify=True, **safety):
    settings = use_settings(fast_settings(**safety))
    rider_id, h = new_rider(client)
    if contact:
        add_contact(client, h)
    s = start_session(client, h, notify=notify)
    t0 = datetime.fromisoformat(s["started_at"])
    return settings, rider_id, h, s, t0


def sweep(client, settings, at):
    return checkin_service.sweep(get_sessionmaker(), client.app.state.sns, settings, now=at)


def test_checkin_prompt_and_confirmation(client, use_settings):
    settings, _, h, s, t0 = setup(client, use_settings)
    assert sweep(client, settings, t0 + timedelta(seconds=30)).prompted == 0  # not due yet
    assert sweep(client, settings, t0 + M).prompted == 1
    pending = client.get(f"{API}/safety/checkins/pending", headers=h).json()
    assert len(pending) == 1 and pending[0]["status"] == "prompted"
    assert pending[0]["message"] == "क्या आप सुरक्षित हैं? कृपया पुष्टि करें।"
    assert pending[0]["prompt_audio"]["url"].endswith(".mp3")
    r = client.post(f"{API}/safety/checkins/{pending[0]['id']}/confirm", headers=h)
    assert r.status_code == 200 and r.json()["status"] == "confirmed" and r.json()["responded_at"]
    assert client.post(f"{API}/safety/checkins/{pending[0]['id']}/confirm", headers=h).status_code == 200
    session = client.get(f"{API}/safety/sessions/{s['id']}", headers=h).json()
    assert session["open_checkin"]["status"] == "scheduled"  # next one scheduled
    assert client.get(f"{API}/safety/checkins/pending", headers=h).json() == []


def test_no_response_reminds_then_escalates_once(client, use_settings, sns):
    settings, rider_id, h, s, t0 = setup(client, use_settings)
    assert sweep(client, settings, t0 + M).prompted == 1
    assert sweep(client, settings, t0 + 2 * M).reminded == 1
    pending = client.get(f"{API}/safety/checkins/pending", headers=h).json()
    assert pending[0]["status"] == "reminded" and "भरोसेमंद" in pending[0]["message"]
    out = sweep(client, settings, t0 + 3 * M)
    assert out.escalated == 1 and out.notifications_sent == 1
    assert len(sns.published) == 1
    msg = sns.published[0]
    assert msg["subject"].startswith("NIGHT RIDER SAFETY ALERT")
    assert "has not responded to repeated safety confirmation requests" in msg["message"]
    assert "https://maps.google.com/?q=28.627000,77.372700" in msg["message"]
    assert "not an emergency service" in msg["message"]

    # Running the sweep again never sends a second alert.
    for k in range(4, 8):
        assert sweep(client, settings, t0 + k * M).escalated == 0
    assert len(sns.published) == 1

    session = client.get(f"{API}/safety/sessions/{s['id']}", headers=h).json()
    assert session["status"] == "escalated"
    notes = client.get(f"{API}/notifications", headers=h).json()
    assert len(notes) == 1 and notes[0]["status"] == "accepted" and notes[0]["delivery_confirmed"] is False
    assert notes[0]["provider"] == "mock" and notes[0]["destination_masked"] == "f***@example.com"
    alerts = client.get(f"{API}/riders/{rider_id}/alerts", headers=h).json()
    assert alerts[0]["trigger"] == "missed_checkin" and alerts[0]["status"] == "notified"


def test_confirm_after_escalation_sends_one_all_clear(client, use_settings, sns):
    settings, _, h, s, t0 = setup(client, use_settings)
    for k in (1, 2, 3):
        sweep(client, settings, t0 + k * M)
    (pending,) = client.get(f"{API}/safety/checkins/pending", headers=h).json()
    assert pending["status"] == "escalated"
    client.post(f"{API}/safety/checkins/{pending['id']}/confirm", headers=h)
    client.post(f"{API}/safety/checkins/{pending['id']}/confirm", headers=h)
    assert [m["subject"].split(":")[0] for m in sns.published] == ["NIGHT RIDER SAFETY ALERT", "Night Rider"]
    assert "confirmed that they are safe" in sns.published[1]["message"]
    assert client.get(f"{API}/safety/sessions/{s['id']}", headers=h).json()["status"] == "active"


def test_concurrent_sweeps_escalate_once(client, use_settings, sns):
    settings, _, h, s, t0 = setup(client, use_settings)
    sweep(client, settings, t0 + M)
    sweep(client, settings, t0 + 2 * M)
    barrier = threading.Barrier(4)

    def run():
        barrier.wait()
        sweep(client, settings, t0 + 3 * M)

    threads = [threading.Thread(target=run) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(sns.published) == 1
    assert len(client.get(f"{API}/notifications", headers=h).json()) == 1


def test_no_contact_consent_means_no_notification(client, use_settings, sns):
    settings, _, h, s, t0 = setup(client, use_settings, notify=False)
    for k in (1, 2, 3):
        sweep(client, settings, t0 + k * M)
    assert sns.published == []
    events = client.get(f"{API}/safety/sessions/{s['id']}/events", headers=h).json()
    esc = next(e for e in events if e["event_type"] == "checkin_escalated")
    assert "did not allow" in esc["data"]["no_notification_reason"]


def test_unverified_contact_is_not_notified(client, use_settings, sns):
    sns.auto_confirm = False
    settings, _, h, s, t0 = setup(client, use_settings)
    for k in (1, 2, 3):
        sweep(client, settings, t0 + k * M)
    assert sns.published == []


def test_contact_must_opt_in_to_the_event(client, use_settings, sns):
    settings = use_settings(fast_settings())
    _, h = new_rider(client)
    add_contact(client, h, notify_on=["manual_sos"])
    s = start_session(client, h)
    t0 = datetime.fromisoformat(s["started_at"])
    for k in (1, 2, 3):
        sweep(client, settings, t0 + k * M)
    assert sns.published == []


def test_failed_publish_is_retried_then_accepted(client, use_settings, sns):
    settings, _, h, s, t0 = setup(client, use_settings)
    sns.fail_publish = 1
    sweep(client, settings, t0 + M)
    sweep(client, settings, t0 + 2 * M)
    out = sweep(client, settings, t0 + 3 * M)
    assert out.notifications_failed == 1 and sns.published == []
    (n,) = client.get(f"{API}/notifications", headers=h).json()
    assert n["status"] == "retrying" and n["attempts"] == 1 and "simulated" in n["last_error"]
    assert sweep(client, settings, t0 + 3 * M + timedelta(seconds=5)).notifications_sent == 0  # backoff
    assert sweep(client, settings, t0 + 5 * M).notifications_sent == 1
    (n,) = client.get(f"{API}/notifications", headers=h).json()
    assert n["status"] == "accepted" and n["attempts"] == 2 and len(sns.published) == 1


def test_publish_gives_up_after_max_attempts(client, use_settings, sns):
    settings, _, h, s, t0 = setup(client, use_settings)
    sns.fail_publish = 10
    for k in range(1, 4):
        sweep(client, settings, t0 + k * M)
    for k in range(1, 6):
        sweep(client, settings, t0 + 3 * M + timedelta(hours=k))
    (n,) = client.get(f"{API}/notifications", headers=h).json()
    assert n["status"] == "failed" and n["attempts"] == 3 and n["next_attempt_at"] is None


def test_paused_session_is_not_prompted_and_auto_resumes(client, use_settings):
    settings, _, h, s, t0 = setup(client, use_settings)
    client.post(f"{API}/safety/sessions/{s['id']}/pause", json={"minutes": 5}, headers=h)
    assert sweep(client, settings, t0 + 2 * M).prompted == 0
    out = sweep(client, settings, t0 + 6 * M)
    assert out.resumed == 1
    pending = client.get(f"{API}/safety/checkins/pending", headers=h).json()
    assert len(pending) == 1 and pending[0]["status"] == "prompted"


def test_pausing_answers_an_open_prompt(client, use_settings, sns):
    settings, _, h, s, t0 = setup(client, use_settings)
    sweep(client, settings, t0 + M)
    client.post(f"{API}/safety/sessions/{s['id']}/break", json={"minutes": 10}, headers=h)
    assert client.get(f"{API}/safety/checkins/pending", headers=h).json() == []
    for k in (2, 3, 4):
        assert sweep(client, settings, t0 + k * M).escalated == 0
    assert sns.published == []


def test_ended_session_never_escalates(client, use_settings, sns):
    settings, _, h, s, t0 = setup(client, use_settings)
    sweep(client, settings, t0 + M)
    client.post(f"{API}/safety/sessions/{s['id']}/end", headers=h)
    for k in (2, 3, 4):
        sweep(client, settings, t0 + k * M)
    assert sns.published == []


def test_internal_sweep_endpoint_is_protected(client, use_settings):
    from pydantic import SecretStr

    assert client.post(f"{API}/internal/safety/sweep").status_code == 404  # off without a key
    base = fast_settings()
    use_settings(base.model_copy(update={"internal_api_key": SecretStr("s3cret")}))
    assert client.post(f"{API}/internal/safety/sweep", headers={"X-Internal-Key": "nope"}).status_code == 403
    r = client.post(f"{API}/internal/safety/sweep", headers={"X-Internal-Key": "s3cret"})
    assert r.status_code == 200 and "escalated" in r.json()
