"""API integration tests: real FastAPI app + real PostgreSQL (test DB),
fake weather provider (no network)."""

import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
API = "/api/v1"


def tomorrow_2am() -> str:
    return (
        (datetime.now(IST) + timedelta(days=1)).replace(hour=2, minute=0, second=0, microsecond=0).isoformat()
    )


# ------------------------------ basics ------------------------------------- #
def test_health(client):
    r = client.get(f"{API}/health")
    assert r.status_code == 200
    assert r.json()["db"] == "ok"


def test_docs_available(client):
    assert client.get("/docs").status_code == 200
    assert "/api/v1/shift/plan" in client.get("/openapi.json").json()["paths"]


def test_zones(client):
    from app.core.zones import ZONES

    r = client.get(f"{API}/zones")
    assert r.status_code == 200 and len(r.json()) == len(ZONES)
    assert client.get(f"{API}/zones/shimla").json()["id"] == "shimla-mall-road"
    assert client.get(f"{API}/zones/atlantis").status_code == 404


# ------------------------------ weather & risk ----------------------------- #
def test_current_weather(client):
    r = client.get(f"{API}/weather/current", params={"zone": "noida"})
    assert r.status_code == 200
    body = r.json()
    assert body["location"]["zone_id"] == "noida-sec-62"
    assert body["weather"]["temp_c"] is not None


def test_location_validation(client):
    assert client.get(f"{API}/weather/current").status_code == 422
    assert client.get(f"{API}/risk/current", params={"zone": "nowhere"}).status_code == 404
    assert client.get(f"{API}/risk/current", params={"lat": 100, "lon": 0}).status_code == 422


def test_current_risk_by_coordinates(client):
    r = client.get(f"{API}/risk/current", params={"lat": 28.6, "lon": 77.4})
    assert r.status_code == 200
    risk = r.json()["risk"]
    assert risk["ride_risk"] == max(risk["scores"].values())
    assert risk["level"] in ("green", "amber", "red")


def test_hourly_risk_is_stored(client):
    r = client.get(f"{API}/risk/hourly", params={"zone": "shimla", "hours": 6})
    assert r.status_code == 200 and len(r.json()["hours"]) == 6
    from app.database.connection import get_sessionmaker
    from app.models import RiskGrid

    with get_sessionmaker()() as s:
        assert s.query(RiskGrid).filter_by(zone_id="shimla-mall-road").count() >= 6


def test_explain(client):
    r = client.get(f"{API}/risk/explain", params={"zone": "noida", "at": tomorrow_2am()})
    assert r.status_code == 200
    body = r.json()
    assert body["dominant"] == "fog" and body["level"] == "red"
    assert {h["hazard"] for h in body["hazards"]} == {"fog", "chill", "ice", "snow", "air"}
    fog = next(h for h in body["hazards"] if h["hazard"] == "fog")
    assert fog["reason"].startswith("Visibility 80 m")
    assert "not scientifically validated" in body["disclaimer"]


def test_explain_outside_forecast(client):
    far = (datetime.now(IST) + timedelta(days=10)).isoformat()
    assert client.get(f"{API}/risk/explain", params={"zone": "noida", "at": far}).status_code == 422


def test_compare(client):
    r = client.get(f"{API}/risk/compare")
    assert r.status_code == 200
    names = [e["location"]["zone_id"] for e in r.json()["entries"]]
    assert names == ["noida-sec-62", "shimla-mall-road"]


def test_methodology(client):
    body = client.get(f"{API}/risk/methodology").json()
    assert body["formula"].startswith("RideRisk = max")
    assert body["thresholds"]["fog"]["red_below_m"] == 200


# ------------------------------ shift planner ------------------------------ #
def test_shift_plan_noida(client):
    r = client.get(f"{API}/shift/plan", params={"zone": "noida"})
    assert r.status_code == 200
    plan = r.json()
    assert len(plan["hours"]) == 15
    first = datetime.fromisoformat(plan["hours"][0]["valid_hour"])
    assert first.hour == 18
    assert plan["best_window"]["start"].endswith("18:00:00+05:30")
    assert plan["avoid"] and plan["avoid"][0]["dominant"] == "fog"
    assert all(h["dominant"] == "fog" for h in plan["dangerous_hours"])
    assert plan["summary"].startswith("Ride 6 PM")


def test_shift_plan_bad_date(client):
    r = client.get(f"{API}/shift/plan", params={"zone": "noida", "date": "2020-01-01"})
    assert r.status_code == 422


# ------------------------------ riders ------------------------------------- #
def _auth(rider: dict) -> dict[str, str]:
    return {"Authorization": f"Bearer {rider['access_token']}"}


def _rider(client, **extra) -> dict:
    payload = {"display_name": "Ravi", "phone": "+919876543210", "home_zone_id": "noida"} | extra
    r = client.post(f"{API}/riders", json=payload)
    assert r.status_code == 201, r.text
    return r.json()


def test_compare_risk_coords(client):
    r = client.get(
        f"{API}/risk/compare",
        params={
            "a_lat": 19.0596,
            "a_lon": 72.8295,
            "a_name": "Mumbai",
            "b_lat": 12.9756,
            "b_lon": 77.6066,
            "b_name": "Bengaluru",
        },
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert [e["location"]["name"] for e in body["entries"]] == ["Mumbai", "Bengaluru"]


def test_rider_crud_and_trusted_contact(client):
    rider = _rider(client)
    assert rider["home_zone_id"] == "noida-sec-62" and rider["trusted_contact"] is None
    assert rider["phone"] == "+919876543210"
    rid, h = rider["id"], _auth(rider)
    r = client.put(
        f"{API}/riders/{rid}/trusted-contact",
        json={"name": "Asha", "phone": "+91 98765 43210"},
        headers=h,
    )
    assert r.status_code == 200 and r.json()["trusted_contact"]["name"] == "Asha"
    assert r.json()["trusted_contact"]["phone"] == "+919876543210"
    r = client.patch(f"{API}/riders/{rid}", json={"riding_speed_kmh": 25}, headers=h)
    assert r.json()["riding_speed_kmh"] == 25
    assert client.get(f"{API}/riders/{uuid.uuid4()}", headers=h).status_code == 404
    assert client.post(f"{API}/riders", json={"display_name": ""}).status_code == 422
    # Phone is required and strictly validated
    assert client.post(f"{API}/riders", json={"display_name": "Ravi"}).status_code == 422
    assert (
        client.post(f"{API}/riders", json={"display_name": "Ravi", "phone": "999999999999999999"}).status_code
        == 422
    )
    assert client.post(f"{API}/riders", json={"display_name": "Ravi", "phone": "       "}).status_code == 422
    # 10-digit Indian mobile normalizes to E.164
    norm = client.post(f"{API}/riders", json={"display_name": "Ravi", "phone": "9876543219"})
    assert norm.status_code == 201 and norm.json()["phone"] == "+919876543219"


# ------------------------------ hazards ------------------------------------ #
def test_hazard_report_and_nearby(client):
    rider = _rider(client)
    r = client.post(
        f"{API}/hazards",
        json={
            "rider_id": rider["id"],
            "type": "vehicle",
            "severity": 3,
            "lat": 28.50,
            "lon": 77.41,
            "note": "aage truck khada hai",
            "source": "voice",
        },
        headers=_auth(rider),
    )
    assert r.status_code == 201
    hid = r.json()["id"]
    near = client.get(f"{API}/hazards/nearby", params={"lat": 28.501, "lon": 77.41, "radius_m": 3000}).json()
    assert hid in [h["id"] for h in near["hazards"]]
    far = client.get(f"{API}/hazards/nearby", params={"lat": 31.1, "lon": 77.17}).json()
    assert hid not in [h["id"] for h in far["hazards"]]
    assert client.get(f"{API}/hazards/{hid}").status_code == 200
    bad = client.post(f"{API}/hazards", json={"type": "dragon", "lat": 1, "lon": 1}, headers=_auth(rider))
    assert bad.status_code == 422


# ------------------------------ route -------------------------------------- #
def test_route_risk_hill_mode_with_closure(client):
    # closure report roughly in the middle of Shimla Mall Road -> Kufri
    closure = {"type": "closure", "severity": 3, "lat": 31.1014, "lon": 77.2202}
    assert client.post(f"{API}/hazards", json=closure, headers=_auth(_rider(client))).status_code == 201
    r = client.post(
        f"{API}/route/risk",
        json={
            "pickup": {"lat": 31.1048, "lon": 77.1734},
            "drop": {"lat": 31.0980, "lon": 77.2670},
            "depart_at": tomorrow_2am(),
        },
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["provider"] == "straight-line"
    assert 8 < body["distance_km"] < 10
    assert len(body["segments"]) == 9
    assert body["hill_mode"] is True
    flagged = [s for s in body["segments"] if s["hazard_ids"]]
    assert flagged and all(s["risk"]["scores"]["snow"] == 100 for s in flagged)
    assert body["summary"]["red_km"] > 0
    # ETAs increase along the route
    etas = [datetime.fromisoformat(s["eta"]) for s in body["segments"]]
    assert etas == sorted(etas)


def test_route_with_client_path_and_forced_plains(client):
    r = client.post(
        f"{API}/route/risk",
        json={
            "pickup": {"lat": 28.60, "lon": 77.30},
            "drop": {"lat": 28.60, "lon": 77.35},
            "path": [
                {"lat": 28.60, "lon": 77.30},
                {"lat": 28.62, "lon": 77.32},
                {"lat": 28.60, "lon": 77.35},
            ],
            "depart_at": tomorrow_2am(),
            "hill_mode": False,
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["provider"] == "client-path" and body["hill_mode"] is False
    assert body["segments"][0]["risk"]["dominant"] == "fog"


def test_route_same_point_rejected(client):
    p = {"lat": 28.6, "lon": 77.3}
    assert client.post(f"{API}/route/risk", json={"pickup": p, "drop": p}).status_code == 422


# ------------------------------ safety alerts ------------------------------ #
def test_alert_flow_with_contact(client):
    rider = _rider(
        client, trusted_contact={"name": "Asha", "phone": "+919876543211", "email": "asha@example.com"}
    )
    h = _auth(rider)
    r = client.post(
        f"{API}/alerts",
        json={"rider_id": rider["id"], "lat": 28.5, "lon": 77.4, "trigger": "stillness"},
        headers=h,
    )
    assert r.status_code == 201
    alert = r.json()
    assert alert["status"] == "notified" and alert["notified_channel"] == "log"
    assert alert["maps_url"].startswith("https://maps.google.com/?q=28.5")

    aid = alert["id"]
    r = client.post(f"{API}/alerts/{aid}/location", json={"lat": 28.51, "lon": 77.41}, headers=h)
    assert r.json()["last_lat"] == 28.51
    r = client.patch(f"{API}/alerts/{aid}/status", json={"status": "acknowledged"}, headers=h)
    assert r.status_code == 200
    r = client.patch(f"{API}/alerts/{aid}/status", json={"status": "resolved"}, headers=h)
    assert r.json()["resolved_at"] is not None
    # resolved is final
    r = client.patch(f"{API}/alerts/{aid}/status", json={"status": "notified"}, headers=h)
    assert r.status_code == 409
    r = client.post(f"{API}/alerts/{aid}/location", json={"lat": 1, "lon": 1}, headers=h)
    assert r.status_code == 409
    assert len(client.get(f"{API}/riders/{rider['id']}/alerts", headers=h).json()) == 1


def test_alert_without_contact_stays_pending(client):
    rider = _rider(client)
    r = client.post(f"{API}/alerts", json={"lat": 31.1, "lon": 77.17}, headers=_auth(rider))
    assert r.json()["status"] == "pending"
    someone_else = {"rider_id": str(uuid.uuid4()), "lat": 1, "lon": 1}
    assert client.post(f"{API}/alerts", json=someone_else, headers=_auth(rider)).status_code == 404


# ------------------------------ shift logs --------------------------------- #
def test_shift_log_proof_of_conditions(client):
    rider = _rider(client)
    h = _auth(rider)
    client.get(f"{API}/shift/plan", params={"zone": "noida"})  # stores risk_grid rows
    plan_start = client.get(f"{API}/shift/plan", params={"zone": "noida"}).json()["hours"][0]["valid_hour"]
    start = datetime.fromisoformat(plan_start)
    r = client.post(
        f"{API}/shift/logs",
        json={"rider_id": rider["id"], "zone_id": "noida", "started_at": start.isoformat()},
        headers=h,
    )
    assert r.status_code == 201
    lid = r.json()["id"]
    end = (start + timedelta(hours=12)).isoformat()
    r = client.post(f"{API}/shift/logs/{lid}/end", json={"ended_at": end}, headers=h)
    assert r.status_code == 200, r.text
    log = r.json()
    assert log["worst_level"] == "red"
    assert log["conditions"]["min_visibility_m"] == 80
    assert client.post(f"{API}/shift/logs/{lid}/end", json={}, headers=h).status_code == 422
    assert len(client.get(f"{API}/riders/{rider['id']}/shift-logs", headers=h).json()) == 1


# ------------------------------ upstream failure --------------------------- #
def test_weather_outage_returns_503(client):
    from app.api.deps import get_weather_provider
    from app.core.errors import ExternalServiceError

    class Down:
        async def get_hourly(self, points):
            raise ExternalServiceError("Open-Meteo forecast request timed out")

        async def get_elevations(self, points):
            raise ExternalServiceError("down")

    client.app.dependency_overrides[get_weather_provider] = lambda: Down()
    r = client.get(f"{API}/risk/current", params={"zone": "noida"})
    assert r.status_code == 503 and "timed out" in r.json()["detail"]
