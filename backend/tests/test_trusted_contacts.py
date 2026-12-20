"""Trusted contacts: consent, verification through SNS (mock), masking, ownership."""

from app.core.config import get_settings
from tests.safety_helpers import API, add_contact, new_rider


def test_consent_is_required(client):
    _, h = new_rider(client)
    r = client.post(
        f"{API}/trusted-contacts",
        json={"name": "Sunita", "email": "s@example.com", "phone": "+919876543210", "consent": False},
        headers=h,
    )
    assert r.status_code == 422


def test_phone_is_required_and_validated(client):
    _, h = new_rider(client)
    missing = client.post(
        f"{API}/trusted-contacts",
        json={"name": "Sunita", "email": "s@example.com", "consent": True},
        headers=h,
    )
    assert missing.status_code == 422
    too_long = client.post(
        f"{API}/trusted-contacts",
        json={"name": "Sunita", "email": "s@example.com", "phone": "999999999999999999", "consent": True},
        headers=h,
    )
    assert too_long.status_code == 422


def test_create_list_mask_update_delete(client, sns):
    _, h = new_rider(client)
    c = add_contact(client, h, email="Sunita.Devi@Example.com")
    assert c["verification_status"] == "verified"  # MOCK auto-confirm
    assert c["destination_masked"] == "s***@example.com" and "Sunita.Devi" not in str(c)
    assert set(c["notify_on"]) == {"missed_checkin", "inactivity", "manual_sos"}
    listed = client.get(f"{API}/trusted-contacts", headers=h).json()
    assert [x["id"] for x in listed] == [c["id"]]
    r = client.patch(f"{API}/trusted-contacts/{c['id']}", json={"notify_on": ["manual_sos"]}, headers=h)
    assert r.json()["notify_on"] == ["manual_sos"]
    assert client.delete(f"{API}/trusted-contacts/{c['id']}", headers=h).status_code == 204
    assert client.get(f"{API}/trusted-contacts", headers=h).json() == []
    assert sns.subscriptions == {}  # unsubscribed


def test_removing_a_shared_contact_keeps_the_other_riders_alerts(client, sns, monkeypatch):
    removed = []
    monkeypatch.setattr(sns, "unsubscribe", removed.append)
    _, h1 = new_rider(client)
    _, h2 = new_rider(client)
    c1 = add_contact(client, h1, email="shared@example.com")
    c2 = add_contact(client, h2, email="Shared@Example.com")
    assert client.delete(f"{API}/trusted-contacts/{c1['id']}", headers=h1).status_code == 204
    assert removed == []
    assert client.delete(f"{API}/trusted-contacts/{c2['id']}", headers=h2).status_code == 204
    assert len(removed) == 1


def test_sms_is_disabled_by_default(client, use_settings):
    base = get_settings()
    assert base.model_fields["notify"].default_factory().sms_enabled is False
    use_settings(base.model_copy(update={"notify": base.notify.model_copy(update={"sms_enabled": False})}))
    _, h = new_rider(client)
    r = client.post(
        f"{API}/trusted-contacts",
        json={"name": "Raju", "channel": "sms", "phone": "+919876543210", "consent": True},
        headers=h,
    )
    assert r.status_code == 422 and "DLT" in r.json()["detail"]


def test_limits_and_duplicates(client):
    _, h = new_rider(client)
    add_contact(client, h, email="a@example.com")
    dup = client.post(
        f"{API}/trusted-contacts",
        json={"name": "A", "email": "a@example.com", "phone": "+919876501234", "consent": True},
        headers=h,
    )
    assert dup.status_code == 409
    add_contact(client, h, email="b@example.com")
    add_contact(client, h, email="c@example.com")
    r = client.post(
        f"{API}/trusted-contacts",
        json={"name": "D", "email": "d@example.com", "phone": "+919876501234", "consent": True},
        headers=h,
    )
    assert r.status_code == 409


def test_email_verification_flow(client, sns):
    sns.auto_confirm = False
    _, h = new_rider(client)
    c = add_contact(client, h)
    assert c["verification_status"] == "pending_confirmation" and "confirmation link" in c["note"]
    assert client.post(f"{API}/trusted-contacts/{c['id']}/test", headers=h).status_code == 409
    arn = next(iter(sns.subscriptions))
    sns.confirm(arn)  # the contact clicks the link in the AWS email
    r = client.post(f"{API}/trusted-contacts/{c['id']}/refresh-verification", headers=h)
    assert r.json()["verification_status"] == "verified"
    assert client.post(f"{API}/trusted-contacts/{c['id']}/resend-verification", headers=h).status_code == 409


def test_test_notification(client, sns):
    _, h = new_rider(client)
    c = add_contact(client, h)
    r = client.post(f"{API}/trusted-contacts/{c['id']}/test", headers=h)
    assert r.status_code == 200
    n = r.json()["notification"]
    assert n["type"] == "test" and n["status"] == "accepted" and n["delivery_confirmed"] is False
    assert "Amazon SNS does not report delivery" in n["status_note"]
    assert "only a test" in sns.published[-1]["message"]


def test_contacts_are_private_to_the_rider(client):
    _, h = new_rider(client)
    c = add_contact(client, h)
    _, other = new_rider(client, "Ajay")
    assert client.get(f"{API}/trusted-contacts", headers=other).json() == []
    assert client.delete(f"{API}/trusted-contacts/{c['id']}", headers=other).status_code == 404
    assert client.get(f"{API}/notifications", headers=other).json() == []


def test_legacy_trusted_contact_endpoints_unchanged(client):
    rider_id, h = new_rider(client)
    r = client.put(
        f"{API}/riders/{rider_id}/trusted-contact",
        json={"name": "Bhai", "phone": "+919876543210", "email": "bhai@example.com"},
        headers=h,
    )
    assert r.status_code == 200 and r.json()["trusted_contact"]["name"] == "Bhai"


def test_manual_sos_uses_sns_when_enabled(client, use_settings, sns):
    _, h = new_rider(client)
    add_contact(client, h, notify_on=["manual_sos"])
    use_settings(get_settings().model_copy(update={"alert_notifier": "sns"}))
    r = client.post(f"{API}/alerts", json={"lat": 31.1, "lon": 77.17}, headers=h)
    assert r.status_code == 201 and r.json()["status"] == "notified"
    assert "pressed the SOS button" in sns.published[-1]["message"]


def test_manual_sos_default_behaviour_unchanged(client, sns):
    _, h = new_rider(client)
    add_contact(client, h)
    r = client.post(f"{API}/alerts", json={"lat": 31.1, "lon": 77.17}, headers=h)
    assert r.status_code == 201 and r.json()["status"] == "pending"  # v0.2: no legacy contact -> pending
    assert sns.published == []
