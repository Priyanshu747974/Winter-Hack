"""Production refuses unsafe settings; logs never carry personal data."""

import json
import logging

import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.core.logging import JsonFormatter
from app.core.production import UnsafeConfigurationError, check_production
from tests.safety_helpers import API, new_rider

SAFE = dict(
    _env_file=None,
    app_env="prod",
    database_url="postgresql+psycopg://nightrider:a-long-random-one@db1.example.com:5432/nightrider?sslmode=require",
    cors_origins=["https://main.example.amplifyapp.com"],
    public_base_url="https://api.example.com",
    aws_mode="real",
    audio_storage="s3",
    audio_s3_bucket="night-rider-audio",
    alert_notifier="sns",
    sns_topic_arn="arn:aws:sns:ap-south-1:000000000000:night-rider-safety-alerts",
    routing_provider="osrm",
    internal_api_key=SecretStr("k" * 40),
    legacy_token_claim=False,
    safety={"scheduler": "apscheduler"},
)


def test_safe_production_settings_are_accepted():
    check_production(Settings(**SAFE))


@pytest.mark.parametrize(
    ("change", "variable"),
    [
        ({"cors_origins": ["*"]}, "CORS_ORIGINS"),
        ({"cors_origins": ["https://*.amplifyapp.com"]}, "CORS_ORIGINS"),
        ({"cors_origins": ["http://localhost:5173"]}, "CORS_ORIGINS"),
        ({"cors_origins": []}, "CORS_ORIGINS"),
        ({"public_base_url": "http://127.0.0.1:8000"}, "PUBLIC_BASE_URL"),
        ({"sns_topic_arn": None}, "SNS_TOPIC_ARN"),
        ({"alert_notifier": "log"}, "ALERT_NOTIFIER"),
        ({"audio_s3_bucket": None}, "AUDIO_S3_BUCKET"),
        ({"audio_storage": "local"}, "AUDIO_STORAGE"),
        ({"aws_mode": "mock"}, "AWS_MODE"),
        ({"polly_mode": "mock"}, "AWS_MODE"),
        ({"internal_api_key": None}, "INTERNAL_API_KEY"),
        ({"internal_api_key": SecretStr("short")}, "INTERNAL_API_KEY"),
        ({"safety": {"scheduler": "off"}}, "SAFETY__SCHEDULER"),
        ({"routing_provider": "straight"}, "ROUTING_PROVIDER"),
        ({"legacy_token_claim": True}, "LEGACY_TOKEN_CLAIM"),
        ({"notify": {"sms_enabled": True}}, "NOTIFY__SMS_ENABLED"),
        (
            {"database_url": "postgresql+psycopg://nightrider:nightrider@db1.example.com/n?sslmode=require"},
            "DATABASE",
        ),
        ({"database_url": "postgresql+psycopg://nightrider:hunter22@db1.example.com/n"}, "sslmode"),
    ],
)
def test_unsafe_production_settings_stop_the_app(change, variable):
    with pytest.raises(UnsafeConfigurationError, match=variable) as err:
        check_production(Settings(**{**SAFE, **change}))
    assert "hunter22" not in str(err.value)  # names the variable, not the value


def test_other_environments_are_not_checked():
    check_production(Settings(**{**SAFE, "app_env": "local", "aws_mode": "mock"}))


def test_request_log_has_the_route_but_no_ids_or_position(client, caplog):
    rider_id, h = new_rider(client)
    with caplog.at_level(logging.INFO):
        client.get(f"{API}/riders/{rider_id}", headers=h)
        client.get(f"{API}/hazards/nearby", params={"lat": 28.6271, "lon": 77.3727})
        client.post(f"{API}/alerts", json={"lat": 28.6271, "lon": 77.3727}, headers=h)
    lines = [JsonFormatter().format(r) for r in caplog.records if r.name.startswith("app")]
    text = "\n".join(lines)
    assert "/riders/{rider_id}" in text and "/hazards/nearby" in text
    for secret in (rider_id, "28.6271", h["Authorization"].split()[1], "+91"):
        assert secret not in text
    entry = next(json.loads(x) for x in lines if "/riders/{rider_id}" in x)
    assert entry["status"] == 200 and entry["method"] == "GET" and entry["duration_ms"] >= 0
