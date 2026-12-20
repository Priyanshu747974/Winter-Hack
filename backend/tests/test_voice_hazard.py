"""Voice-based hazard reporting: suggest, confirm or correct, then the existing hazard storage."""

from tests.safety_helpers import API, new_rider

NOIDA = {"lat": 28.627, "lon": 77.3727}


def test_parse_suggests_and_saves_nothing(client):
    _, h = new_rider(client)
    r = client.post(
        f"{API}/voice/hazard-report/parse", json={"transcript": "आगे सड़क पर बड़ा गड्ढा है", **NOIDA}, headers=h
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["suggested_category"] == "pothole" and body["needs_confirmation"] is True
    assert "गड्ढा" in body["confirmation"]["text"]
    nearby = client.get(f"{API}/hazards/nearby", params={**NOIDA, "radius_m": 50}).json()
    assert nearby["count"] == 0


def test_confirmed_report_uses_existing_hazard_storage(client):
    rider_id, h = new_rider(client)
    r = client.post(
        f"{API}/voice/hazard-report",
        json={"transcript": "आगे सड़क पर बड़ा गड्ढा है", "category": "pothole", "confirmed": True, **NOIDA},
        headers=h,
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["hazard"]["source"] == "voice" and body["hazard"]["type"] == "pothole"
    assert body["hazard"]["rider_id"] == rider_id and body["corrected"] is False
    assert body["confirmation"]["text"] == "धन्यवाद। आपकी रिपोर्ट दर्ज हो गई है।"
    nearby = client.get(f"{API}/hazards/nearby", params={**NOIDA, "radius_m": 50}).json()
    assert nearby["count"] == 1 and nearby["hazards"][0]["note"].startswith("आगे सड़क")


def test_rider_can_correct_the_category(client):
    _, h = new_rider(client)
    r = client.post(
        f"{API}/voice/hazard-report",
        json={"transcript": "गड्ढे में पानी भरा है", "category": "waterlogging", "confirmed": True, **NOIDA},
        headers=h,
    )
    assert r.status_code == 201
    assert r.json()["hazard"]["type"] == "waterlogging"


def test_unconfirmed_or_invalid_reports_are_rejected(client):
    _, h = new_rider(client)
    base = {"transcript": "गाय बैठी है", "category": "animal", **NOIDA}
    assert (
        client.post(f"{API}/voice/hazard-report", json={**base, "confirmed": False}, headers=h).status_code
        == 422
    )
    assert client.post(f"{API}/voice/hazard-report", json=base, headers=h).status_code == 422
    blank = {**base, "confirmed": True, "transcript": " ... "}
    assert client.post(f"{API}/voice/hazard-report", json=blank, headers=h).status_code == 422
    bad_cat = {**base, "confirmed": True, "category": "dragon"}
    assert client.post(f"{API}/voice/hazard-report", json=bad_cat, headers=h).status_code == 422
    london = {**base, "confirmed": True, "lat": 51.5, "lon": -0.12}
    assert client.post(f"{API}/voice/hazard-report", json=london, headers=h).status_code == 422
    assert client.post(f"{API}/voice/hazard-report", json={**base, "confirmed": True}).status_code == 401


def test_existing_tap_reports_still_work_and_accept_new_types(client):
    _, h = new_rider(client)
    r = client.post(f"{API}/hazards", json={"type": "pothole", **NOIDA}, headers=h)
    assert r.status_code == 201 and r.json()["source"] == "tap"
    r = client.post(f"{API}/hazards", json={"type": "animal", **NOIDA}, headers=h)
    assert r.status_code == 201
