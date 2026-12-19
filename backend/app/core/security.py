"""Rider access tokens (v0.3).

A token is 32 random bytes (URL-safe). Only its SHA-256 hash is stored, so a
database leak does not reveal usable tokens. SHA-256 (not a slow password hash)
is fine here because the token is high-entropy random data, not a password.
Cognito can replace this later inside `api.deps.get_current_rider` only.
"""

import hashlib
import secrets

TOKEN_PREFIX = "nrt_"


def new_token() -> str:
    return TOKEN_PREFIX + secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def mask_email(value: str) -> str:
    local, _, domain = value.partition("@")
    return f"{local[:1]}***@{domain}" if domain else "***"


def mask_phone(value: str) -> str:
    digits = value.replace(" ", "")
    return f"{digits[:3]}******{digits[-2:]}" if len(digits) > 5 else "***"


def mask_destination(channel: str, value: str) -> str:
    return mask_email(value) if channel == "email" else mask_phone(value)
