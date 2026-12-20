"""boto3 session and client factory.

Credentials are never read, stored or logged by this application. boto3 finds
them itself through its standard provider chain, in this order (simplified):
environment variables, the shared credentials/config files (optionally a named
profile via AWS_PROFILE), SSO, and finally the ECS task role or EC2 instance role.
"""

from __future__ import annotations

import logging
from typing import Any

from app.core.config import Settings

logger = logging.getLogger(__name__)

VALID_MODES = ("mock", "real")


class AwsConfigurationError(RuntimeError):
    """REAL mode was requested but the configuration is unusable (or unsafe, e.g. in tests)."""


def check_mode(name: str, mode: str, settings: Settings) -> str:
    mode = mode.lower()
    if mode not in VALID_MODES:
        raise AwsConfigurationError(f"{name} mode must be 'mock' or 'real', got '{mode}'")
    if mode == "real" and settings.app_env == "test":
        # Belt and braces: automated tests must never reach AWS or incur charges.
        raise AwsConfigurationError(f"{name} REAL mode is refused when APP_ENV=test")
    return mode


def make_session(settings: Settings) -> Any:
    import boto3  # imported lazily: MOCK mode never touches boto3

    kwargs: dict[str, Any] = {"region_name": settings.aws_region}
    if settings.aws_profile:
        kwargs["profile_name"] = settings.aws_profile
    return boto3.Session(**kwargs)


def client_config(settings: Settings) -> Any:
    from botocore.config import Config

    return Config(
        connect_timeout=settings.aws_connect_timeout_s,
        read_timeout=settings.aws_read_timeout_s,
        retries={"max_attempts": settings.aws_max_attempts, "mode": "standard"},
        user_agent_extra="night-rider",
        s3={"addressing_style": "virtual"},
    )


def make_client(settings: Settings, service: str) -> Any:
    extra: dict[str, Any] = {}
    if service == "s3":
        # Signed links must use the regional address: the global one refuses them while a new
        # bucket is still unknown outside its own region.
        extra["endpoint_url"] = f"https://s3.{settings.aws_region}.amazonaws.com"
    client = make_session(settings).client(service, config=client_config(settings), **extra)
    logger.info("AWS %s client ready (region %s, REAL mode)", service, settings.aws_region)
    return client


def safe_error(exc: Exception) -> str:
    """A short error description that is safe to store and return (no request data)."""
    try:
        from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError

        if isinstance(exc, NoCredentialsError):
            return "NoCredentials: AWS credentials were not found by the provider chain"
        if isinstance(exc, ClientError):
            err = exc.response.get("Error", {})
            return f"{err.get('Code', 'ClientError')}: {str(err.get('Message', ''))[:200]}"
        if isinstance(exc, BotoCoreError):
            return f"{type(exc).__name__}: {str(exc)[:200]}"
    except ImportError:  # pragma: no cover
        pass
    return f"{type(exc).__name__}: {str(exc)[:200]}"
