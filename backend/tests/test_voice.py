"""Hindi voice warnings, Polly (mock) and the audio cache."""

from app.core.config import get_settings
from app.services.voice_service import select_warnings
from tests.safety_helpers import API, new_rider


def keys(ws):
    return [w.key for w in ws]


# ----------------------------- pure selection ------------------------------ #
def test_select_high_fog_only():
    s = get_settings()
    assert keys(select_warnings({"fog": 85, "chill": 10, "ice": 0, "snow": 0, "air": 20}, None, s)) == [
        "warn_fog"
    ]


def test_select_below_thresholds_gives_nothing():
    s = get_settings()
    assert select_warnings({"fog": 69, "chill": 34, "ice": 69, "snow": 69, "air": 34}, "amber", s) == []


def test_select_chill_from_amber_and_order_by_score():
    s = get_settings()
    ws = select_warnings({"fog": 75, "chill": 90, "ice": 0, "snow": 0, "air": 0}, None, s)
    assert keys(ws) == ["warn_chill", "warn_fog"]


def test_route_warning_comes_first():
    s = get_settings()
    ws = select_warnings({"fog": 80}, "red", s)
    assert keys(ws) == ["warn_route", "warn_fog"]


def test_thresholds_are_configurable():
    s = get_settings()
    custom = s.model_copy(update={"voice": s.voice.model_copy(update={"fog_min": 50})})
    assert keys(select_warnings({"fog": 55}, None, custom)) == ["warn_fog"]
    assert select_warnings({"fog": 55}, None, s) == []


# ----------------------------------- API ----------------------------------- #
def test_warnings_need_a_token(client):
    assert client.post(f"{API}/voice/warnings", json={"scores": {"fog": 90}}).status_code == 401
    r = client.post(
        f"{API}/voice/warnings", json={"scores": {"fog": 90}}, headers={"Authorization": "Bearer nope"}
    )
    assert r.status_code == 401 and r.json()["code"] == "unauthorized"


def test_hindi_fog_warning_with_mock_audio(client, polly):
    _, h = new_rider(client)
    r = client.post(f"{API}/voice/warnings", json={"scores": {"fog": 90}}, headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["risk_source"] == "client" and body["ride_risk"] == 90
    (w,) = body["warnings"]
    assert w["text"] == "सावधान! आगे घना कोहरा है। कृपया अपनी गाड़ी धीमी चलाएं।"
    assert w["language"] == "hi" and w["hazard"] == "fog"
    assert w["audio"]["provider"] == "mock" and w["fallback"] is None
    assert polly.calls[-1]["voice_id"] == "Kajal" and polly.calls[-1]["language"] == "hi-IN"
    audio = client.get(w["audio"]["url"])
    assert audio.status_code == 200 and audio.headers["content-type"] == "audio/mpeg"
    assert audio.content[:2] == b"\xff\xfb"


def test_dangerous_route_and_chill(client):
    _, h = new_rider(client)
    r = client.post(f"{API}/voice/warnings", json={"scores": {"chill": 80}, "route_level": "red"}, headers=h)
    texts = [w["text"] for w in r.json()["warnings"]]
    assert texts == ["सावधान! आपके चुने हुए रास्ते पर जोखिम अधिक है।", "तापमान बहुत कम है। कृपया गर्म कपड़े पहनें।"]


def test_repeat_cooldown_and_shared_cache(client, polly):
    _, h = new_rider(client)
    first = client.post(f"{API}/voice/warnings", json={"scores": {"fog": 90}}, headers=h).json()
    again = client.post(f"{API}/voice/warnings", json={"scores": {"fog": 90}}, headers=h).json()
    assert first["warnings"] and again["warnings"] == [] and again["suppressed"] == ["warn_fog"]
    calls = len(polly.calls)
    _, h2 = new_rider(client, "Ajay")
    other = client.post(f"{API}/voice/warnings", json={"scores": {"fog": 90}}, headers=h2).json()
    assert other["warnings"][0]["audio"]["cached"] is True  # same sentence, no second Polly call
    assert len(polly.calls) == calls


def test_warnings_from_computed_risk(client):
    _, h = new_rider(client)
    r = client.post(f"{API}/voice/warnings", json={"zone": "noida"}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["risk_source"] == "computed" and r.json()["level"] in ("green", "amber", "red")


def test_needs_some_risk_input(client):
    _, h = new_rider(client)
    assert client.post(f"{API}/voice/warnings", json={}, headers=h).status_code == 422


def test_polly_failure_falls_back_to_browser_speech(client, polly):
    _, h = new_rider(client)
    polly.fail = True
    w = client.post(f"{API}/voice/warnings", json={"scores": {"snow": 95}}, headers=h).json()["warnings"][0]
    assert w["audio"] is None and w["fallback"] == "speech_synthesis" and w["text"]


def test_english_rider(client, polly):
    _, h = new_rider(client, language="en")
    w = client.post(f"{API}/voice/warnings", json={"scores": {"air": 60}}, headers=h).json()["warnings"][0]
    assert w["language"] == "en" and "mask" in w["text"]
    assert polly.calls[-1]["language"] == "en-IN"


def test_phrases_never_call_polly(client, polly):
    r = client.get(f"{API}/voice/phrases")
    assert r.status_code == 200 and {p["key"] for p in r.json()} >= {"warn_fog", "checkin_prompt"}
    assert polly.calls == []


def test_audio_endpoint_rejects_bad_ids(client):
    assert client.get(f"{API}/voice/audio/..%2F..%2Fetc.mp3").status_code == 404
    assert client.get(f"{API}/voice/audio/{'0' * 32}.mp3").status_code == 404


def test_voice_rate_limit(client, use_settings):
    s = get_settings()
    use_settings(s.model_copy(update={"rate_limits": s.rate_limits.model_copy(update={"voice_per_min": 2})}))
    _, h = new_rider(client)
    codes = [
        client.post(f"{API}/voice/warnings", json={"scores": {"fog": 0}}, headers=h).status_code
        for _ in range(3)
    ]
    assert codes == [200, 200, 429]
