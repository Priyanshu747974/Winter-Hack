"""Object detection events: metadata only, validated, never called 'danger'."""

from datetime import timedelta

from tests.safety_helpers import API, new_rider, start_session, utcnow


def event(**over):
    base = {
        "category": "cattle",
        "confidence": 0.94,
        "lat": 28.627,
        "lon": 77.3727,
        "detected_at": utcnow().isoformat(),
        "model_name": "yolov8n",
    }
    base.update(over)
    return base


def test_record_and_list(client):
    _, h = new_rider(client)
    s = start_session(client, h)
    r = client.post(f"{API}/detection-events", json=event(session_id=s["id"]), headers=h)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["assessment"] == "possible_obstacle" and "false positive" in body["note"]
    listed = client.get(f"{API}/detection-events", params={"session_id": s["id"]}, headers=h).json()
    assert [e["id"] for e in listed] == [body["id"]]


def test_images_are_rejected(client):
    _, h = new_rider(client)
    r = client.post(f"{API}/detection-events", json=event(image="data:image/jpeg;base64,AAAA"), headers=h)
    assert r.status_code == 422


def test_validation(client):
    _, h = new_rider(client)
    assert client.post(f"{API}/detection-events", json=event(confidence=0.2), headers=h).status_code == 422
    assert client.post(f"{API}/detection-events", json=event(confidence=1.5), headers=h).status_code == 422
    assert client.post(f"{API}/detection-events", json=event(category="ufo"), headers=h).status_code == 422
    future = (utcnow() + timedelta(hours=2)).isoformat()
    assert (
        client.post(f"{API}/detection-events", json=event(detected_at=future), headers=h).status_code == 422
    )
    assert (
        client.post(f"{API}/detection-events", json=event(lat=51.5, lon=-0.1), headers=h).status_code == 422
    )
    assert client.post(f"{API}/detection-events", json=event()).status_code == 401


def test_cannot_attach_to_another_riders_session(client):
    _, h = new_rider(client)
    s = start_session(client, h)
    _, other = new_rider(client, "Ajay")
    r = client.post(f"{API}/detection-events", json=event(session_id=s["id"]), headers=other)
    assert r.status_code == 404


def test_retention_cleanup_removes_old_detections(client):
    from sqlalchemy import update

    from app.core.config import get_settings
    from app.database.connection import get_sessionmaker
    from app.models import DetectionEvent
    from app.services.safety_scheduler import cleanup

    _, h = new_rider(client)
    old = client.post(f"{API}/detection-events", json=event(), headers=h).json()
    new = client.post(f"{API}/detection-events", json=event(category="truck"), headers=h).json()
    with get_sessionmaker()() as db:
        db.execute(
            update(DetectionEvent)
            .where(DetectionEvent.id == old["id"])
            .values(created_at=utcnow() - timedelta(days=31))
        )
        db.commit()
    assert cleanup(get_settings())["detection_events"] == 1
    assert [e["id"] for e in client.get(f"{API}/detection-events", headers=h).json()] == [new["id"]]
