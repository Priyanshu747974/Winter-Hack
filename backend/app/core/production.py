"""Checks that stop the app from starting with an unsafe production configuration.

They run only when APP_ENV=prod. Messages name the variable to fix, never its value.
"""

from __future__ import annotations

from urllib.parse import urlsplit

from sqlalchemy.engine import make_url

from app.core.config import Settings

MIN_KEY_LENGTH = 32
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "0.0.0.0", "host.docker.internal", "db", "postgres"}
TLS_MODES = {"require", "verify-ca", "verify-full"}


class UnsafeConfigurationError(RuntimeError):
    pass


def _public_https(url: str) -> bool:
    parts = urlsplit(url)
    return parts.scheme == "https" and bool(parts.hostname) and parts.hostname not in LOCAL_HOSTS


def production_problems(s: Settings) -> list[str]:
    problems: list[str] = []

    url = make_url(s.database_url)
    if not url.password or url.password == url.username or (url.host or "localhost") in LOCAL_HOSTS:
        problems.append("DATABASE_URL must point to the production database with its own strong password")
    if url.query.get("sslmode") not in TLS_MODES:
        problems.append("DATABASE_URL must use TLS (sslmode=require, verify-ca or verify-full)")

    if not s.cors_origins or any(not _public_https(o) or "*" in o for o in s.cors_origins):
        problems.append("CORS_ORIGINS must list the exact https:// addresses of the frontend")
    if not _public_https(s.public_base_url):
        problems.append("PUBLIC_BASE_URL must be the public https:// address of this API")

    if s.polly_effective_mode != "real" or s.sns_effective_mode != "real":
        problems.append("AWS_MODE must be real (and POLLY_MODE / SNS_MODE unset or real)")
    if s.audio_storage.lower() != "s3" or not s.audio_s3_bucket:
        problems.append("AUDIO_STORAGE must be s3 with AUDIO_S3_BUCKET set")
    if s.alert_notifier.lower() != "sns" or not s.sns_topic_arn:
        problems.append("ALERT_NOTIFIER must be sns with SNS_TOPIC_ARN set")
    if s.notify.sms_enabled and not s.notify.sms_dlt_registered:
        problems.append("NOTIFY__SMS_ENABLED needs DLT registration (NOTIFY__SMS_DLT_REGISTERED=true)")

    key = s.internal_api_key.get_secret_value() if s.internal_api_key else ""
    if len(key) < MIN_KEY_LENGTH:
        problems.append(f"INTERNAL_API_KEY must be a random value of at least {MIN_KEY_LENGTH} characters")
    if s.safety.scheduler.lower() not in ("apscheduler", "external"):
        problems.append("SAFETY__SCHEDULER must be apscheduler or external")
    if s.routing_provider.lower() != "osrm":
        problems.append("ROUTING_PROVIDER must be osrm")
    if s.legacy_token_claim:
        problems.append("LEGACY_TOKEN_CLAIM must be false")
    return problems


def check_production(s: Settings) -> None:
    if s.app_env.lower() not in ("prod", "production"):
        return
    problems = production_problems(s)
    if problems:
        raise UnsafeConfigurationError(
            "Refusing to start with an unsafe production configuration:\n- " + "\n- ".join(problems)
        )
