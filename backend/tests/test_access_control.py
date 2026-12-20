"""Only the rider themself can read or change their data; public reads name nobody."""

import pytest

from app.core.config import get_settings
from tests.safety_helpers import API, new_rider

NOIDA = {"lat": 28.627, "lon": 77.3727}


def _private_calls(rider_id: str, alert_id: str, log_id: str) -> list[tuple[str, str, dict | None]]:
    contact = {"name": "Asha", "phone": "+919876500000"}
    return [
        ("GET", f"/riders/{rider_id}", None),
        ("PATCH", f"/riders/{rider_id}", {"pin": "0000"}),
        ("PUT", f"/riders/{rider_id}/trusted-contact", contact),
        ("DELETE", f"/riders/{rider_id}/trusted-contact", None),
        ("GET", f"/riders/{rider_id}/alerts", None),
        ("GET", f"/riders/{rider_id}/shift-logs", None),
        ("GET", f"/alerts/{alert_id}", None),
        ("POST", f"/alerts/{alert_id}/location", NOIDA),
        ("PATCH", f"/alerts/{alert_id}/status", {"status": "cancelled"}),
        ("GET", f"/shift/logs/{log_id}", None),
        ("POST", f"/shift/logs/{log_id}/end", {}),
        ("POST", "/alerts", {"rider_id": rider_id, **NOIDA}),
        ("POST", "/shift/logs", {"rider_id": rider_id, **NOIDA}),
        ("POST", "/hazards", {"rider_id": rider_id, "type": "ice", **NOIDA}),
    ]


@pytest.fixture()
def victim(client):
    rider_id, h = new_rider(client, "Victim")
    alert = client.post(f"{API}/alerts", json=NOIDA, headers=h).json()
    log = client.post(f"{API}/shift/logs", json=NOIDA, headers=h).json()
    assert alert["rider_id"] == log["rider_id"] == rider_id
    return rider_id, h, _private_calls(rider_id, alert["id"], log["id"])


def test_anonymous_callers_are_rejected(client, victim):
    for method, path, body in victim[2]:
        assert client.request(method, API + path, json=body).status_code == 401, (method, path)


def test_other_riders_get_not_found(client, victim):
    rider_id, h, calls = victim
    before = client.get(f"{API}/riders/{rider_id}", headers=h).json()
    _, other = new_rider(client, "Other")
    for method, path, body in calls:
        r = client.request(method, API + path, json=body, headers=other)
        assert r.status_code == 404, (method, path, r.status_code)
    assert client.get(f"{API}/riders/{rider_id}", headers=h).json() == before
    assert len(client.get(f"{API}/riders/{rider_id}/alerts", headers=h).json()) == 1


def test_owner_can_use_every_endpoint(client, victim):
    _, h, calls = victim
    for method, path, body in calls:
        r = client.request(method, API + path, json=body, headers=h)
        assert r.status_code in (200, 201), (method, path, r.text)


def test_public_hazards_do_not_name_the_reporter(client):
    rider_id, h = new_rider(client)
    made = client.post(f"{API}/hazards", json={"type": "ice", **NOIDA}, headers=h).json()
    assert made["rider_id"] == rider_id  # the reporter sees their own id
    nearby = client.get(f"{API}/hazards/nearby", params=NOIDA)
    one = client.get(f"{API}/hazards/{made['id']}")
    assert nearby.json()["count"] == 1 and one.status_code == 200
    assert rider_id not in nearby.text and rider_id not in one.text


def test_public_reads_need_no_sign_in(client):
    for path, params in (
        ("/health", {}),
        ("/zones", {}),
        ("/risk/current", {"zone": "noida"}),
        ("/risk/hourly", {"zone": "noida", "hours": 2}),
        ("/shift/plan", {"zone": "noida"}),
        ("/hazards/nearby", NOIDA),
    ):
        assert client.get(API + path, params=params).status_code == 200, path


# ------------------------------------------------------------ tokens
def test_logout_revokes_the_token(client, use_settings):
    use_settings(get_settings().model_copy(update={"legacy_token_claim": False}))
    r = client.post(f"{API}/riders", json={"display_name": "Ravi", "phone": "9876500011", "pin": "4821"})
    rider_id, h = r.json()["id"], {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.post(f"{API}/riders/logout", headers=h).status_code == 204
    assert client.get(f"{API}/riders/{rider_id}", headers=h).status_code == 401
    assert client.post(f"{API}/riders/{rider_id}/access-token").status_code == 401  # cannot be claimed
    again = client.post(f"{API}/riders/login", json={"phone": "9876500011", "pin": "4821"}).json()
    h = {"Authorization": f"Bearer {again['access_token']}"}
    assert client.get(f"{API}/riders/{rider_id}", headers=h).status_code == 200


def test_unused_token_expires_and_use_keeps_it_alive(client):
    from datetime import timedelta

    from app.database.connection import get_sessionmaker
    from app.models import RiderCredential
    from tests.safety_helpers import utcnow

    rider_id, h = new_rider(client)

    def last_used(days: int) -> None:
        with get_sessionmaker()() as db:
            db.get(RiderCredential, rider_id).last_used_at = utcnow() - timedelta(days=days)
            db.commit()

    last_used(29)
    assert client.get(f"{API}/riders/{rider_id}", headers=h).status_code == 200
    with get_sessionmaker()() as db:
        assert utcnow() - db.get(RiderCredential, rider_id).last_used_at < timedelta(minutes=1)
    last_used(31)
    assert client.get(f"{API}/riders/{rider_id}", headers=h).status_code == 401
    assert client.post(f"{API}/riders/{rider_id}/access-token", headers=h).status_code == 401


def test_legacy_claim_can_be_switched_off(client, use_settings):
    from sqlalchemy import delete

    from app.database.connection import get_sessionmaker
    from app.models import RiderCredential

    rider_id, h = new_rider(client)
    with get_sessionmaker()() as db:
        db.execute(delete(RiderCredential).where(RiderCredential.rider_id == rider_id))
        db.commit()
    use_settings(get_settings().model_copy(update={"legacy_token_claim": False}))
    assert client.post(f"{API}/riders/{rider_id}/access-token").status_code == 401
    assert client.post(f"{API}/riders/{rider_id}/access-token", headers=h).status_code == 401


# ------------------------------------------------------------ phone numbers
def test_phone_number_is_unique(client):
    first = {"display_name": "Ravi", "phone": "98765 00022", "pin": "4821"}
    assert client.post(f"{API}/riders", json=first).status_code == 201
    r = client.post(f"{API}/riders", json={"display_name": "Copy", "phone": "+919876500022"})
    assert r.status_code == 409 and "sign in" in r.json()["detail"]
    other_id, h = new_rider(client)
    r = client.patch(f"{API}/riders/{other_id}", json={"phone": "9876500022"}, headers=h)
    assert r.status_code == 409
    own = client.get(f"{API}/riders/{other_id}", headers=h).json()["phone"]
    assert client.patch(f"{API}/riders/{other_id}", json={"phone": own}, headers=h).status_code == 200


def test_simultaneous_sign_ups_create_one_rider(client, monkeypatch):
    from app.repositories import rider_repo

    body = {"display_name": "Ravi", "phone": "9876500033"}
    assert client.post(f"{API}/riders", json=body).status_code == 201
    monkeypatch.setattr(rider_repo, "get_by_phone", lambda db, phone: None)  # both passed the check
    assert client.post(f"{API}/riders", json=body).status_code == 409


# ------------------------------------------------------------ sign-in limits
def _limits(**values):
    base = get_settings()
    return base.model_copy(update={"rate_limits": base.rate_limits.model_copy(update=values)})


def test_pin_guessing_is_limited_per_phone_across_addresses(client, use_settings):
    use_settings(_limits(login_per_phone_per_hour=3).model_copy(update={"client_ip_header": "X-Real-Client"}))
    client.post(f"{API}/riders", json={"display_name": "Ravi", "phone": "9876500044", "pin": "4821"})

    def login(pin: str, ip: str, phone: str = "9876500044") -> int:
        return client.post(
            f"{API}/riders/login", json={"phone": phone, "pin": pin}, headers={"X-Real-Client": ip}
        ).status_code

    assert [login("0000", f"10.0.0.{i}") for i in range(4)] == [401, 401, 401, 429]
    assert login("0000", "10.0.0.9", phone="9876500045") == 401  # others are not locked out


def test_riders_behind_a_proxy_have_separate_limits(client, use_settings):
    use_settings(_limits(login_per_ip_per_hour=2).model_copy(update={"client_ip_header": "X-Real-Client"}))

    def login(n: int, ip: str) -> int:
        return client.post(
            f"{API}/riders/login",
            json={"phone": f"98765001{n:02d}", "pin": "0000"},
            headers={"X-Real-Client": ip},
        ).status_code

    assert [login(n, "1.1.1.1") for n in range(3)] == [401, 401, 429]
    assert login(3, "2.2.2.2") == 401


def test_forwarded_address_is_ignored_unless_configured(client, use_settings):
    use_settings(_limits(login_per_ip_per_hour=2))
    codes = [
        client.post(
            f"{API}/riders/login",
            json={"phone": f"98765002{n:02d}", "pin": "0000"},
            headers={"X-Real-Client": f"3.3.3.{n}", "X-Forwarded-For": f"3.3.3.{n}"},
        ).status_code
        for n in range(3)
    ]
    assert codes == [401, 401, 429]


# ------------------------------------------------------------ shared data
def test_custom_speed_is_answered_but_not_stored_for_everybody(client):
    from sqlalchemy import text

    from app.database.connection import get_engine

    def run(sql: str):
        with get_engine().begin() as conn:
            return conn.execute(text(sql))

    def stored() -> list[float]:
        return [r[0] for r in run("SELECT feels_like_riding_c FROM risk_grid")]

    q = {"zone": "noida"}
    run("DELETE FROM risk_grid")
    client.get(f"{API}/risk/current", params=q)
    run("UPDATE risk_grid SET feels_like_riding_c = 99")  # a marker that any new score replaces
    for extra in ({"riding_speed_kmh": 60}, {"hill_mode": True}):
        assert client.get(f"{API}/risk/current", params={**q, **extra}).status_code == 200
        client.get(f"{API}/risk/hourly", params={**q, "hours": 1, **extra})
        assert stored() == [99]
    client.get(f"{API}/risk/current", params={**q, "riding_speed_kmh": 30})  # the documented default
    assert len(stored()) == 1 and stored() != [99]


def test_nearby_detections_are_not_hidden_by_distant_ones(client):
    from datetime import timedelta

    from app.database.connection import get_sessionmaker
    from app.models import DetectionEvent
    from app.services import detection_service
    from tests.safety_helpers import utcnow

    rider_id, _ = new_rider(client)
    now = utcnow()

    def event(lat: float, lon: float, age_min: int) -> DetectionEvent:
        return DetectionEvent(
            rider_id=rider_id,
            category="truck",
            confidence=0.9,
            lat=lat,
            lon=lon,
            detected_at=now - timedelta(minutes=age_min),
            model_name="m",
            model_version="1",
        )

    with get_sessionmaker()() as db:
        db.add(event(28.627, 77.3727, 10))
        db.add_all(event(12.97, 77.59, 1) for _ in range(210))
        db.commit()
        found = detection_service.nearby(db, lat=28.627, lon=77.3727, radius_m=500, max_age_min=30, now=now)
    assert len(found) == 1
