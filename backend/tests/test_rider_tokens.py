"""Rider access tokens (v0.3) and backward compatibility of the riders API."""

from sqlalchemy import delete

from app.database.connection import get_sessionmaker
from app.models import RiderCredential
from tests.safety_helpers import API, new_rider


def test_create_rider_returns_token_once(client):
    r = client.post(f"{API}/riders", json={"display_name": "Ravi", "phone": "+919876543210"})
    body = r.json()
    assert r.status_code == 201 and body["access_token"].startswith("nrt_")
    assert body["display_name"] == "Ravi" and "trusted_contact" in body  # v0.2 fields unchanged
    got = client.get(f"{API}/riders/{body['id']}").json()
    assert "access_token" not in got


def test_token_is_stored_hashed(client):
    rider_id, h = new_rider(client)
    token = h["Authorization"].split()[1]
    with get_sessionmaker()() as db:
        cred = db.get(RiderCredential, rider_id)
        assert cred.token_hash != token and len(cred.token_hash) == 64


def test_old_rider_can_claim_once_then_rotate(client):
    rider_id, h = new_rider(client)
    with get_sessionmaker()() as db:  # simulate a rider created by v0.2
        db.execute(delete(RiderCredential).where(RiderCredential.rider_id == rider_id))
        db.commit()
    assert client.get(f"{API}/trusted-contacts", headers=h).status_code == 401
    r = client.post(f"{API}/riders/{rider_id}/access-token")
    assert r.status_code == 201
    token = r.json()["access_token"]
    assert client.post(f"{API}/riders/{rider_id}/access-token").status_code == 409  # only once
    new_h = {"Authorization": f"Bearer {token}"}
    rotated = client.post(f"{API}/riders/{rider_id}/access-token", headers=new_h)
    assert rotated.status_code == 201
    assert client.get(f"{API}/trusted-contacts", headers=new_h).status_code == 401  # old token is dead
    fresh = {"Authorization": f"Bearer {rotated.json()['access_token']}"}
    assert client.get(f"{API}/trusted-contacts", headers=fresh).status_code == 200


def test_unknown_rider_token_claim(client):
    assert client.post(f"{API}/riders/00000000-0000-0000-0000-000000000000/access-token").status_code == 404
