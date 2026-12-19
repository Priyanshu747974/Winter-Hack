"""Where synthesized audio is kept.

LocalAudioStore: files on disk, served by GET /api/v1/voice/audio/{id}.mp3 (development).
S3AudioStore: a private bucket, served with presigned URLs (deployment; container disks
are temporary). The voice service only sees the AudioStore protocol.
"""

from __future__ import annotations

import logging
import re
from pathlib import Path
from typing import Any, Protocol

from app.core.config import Settings
from app.integrations.aws.session import check_mode, make_client, safe_error

logger = logging.getLogger(__name__)

AUDIO_ID_RE = re.compile(r"^[0-9a-f]{32}$")


class AudioStorageError(RuntimeError):
    pass


def valid_audio_id(audio_id: str) -> bool:
    return bool(AUDIO_ID_RE.match(audio_id))


class AudioStore(Protocol):
    kind: str

    def exists(self, audio_id: str) -> bool: ...

    def put(self, audio_id: str, data: bytes, content_type: str) -> None: ...

    def url(self, audio_id: str) -> str: ...


class LocalAudioStore:
    kind = "local"

    def __init__(self, base_dir: str | Path, url_prefix: str) -> None:
        self.base_dir = Path(base_dir)
        self.url_prefix = url_prefix.rstrip("/")

    def path(self, audio_id: str) -> Path:
        if not valid_audio_id(audio_id):
            raise AudioStorageError("invalid audio id")
        return self.base_dir / f"{audio_id}.mp3"

    def exists(self, audio_id: str) -> bool:
        return self.path(audio_id).is_file()

    def put(self, audio_id: str, data: bytes, content_type: str) -> None:
        self.base_dir.mkdir(parents=True, exist_ok=True)
        target = self.path(audio_id)
        tmp = target.with_suffix(".tmp")
        tmp.write_bytes(data)
        tmp.replace(target)  # atomic on the same filesystem

    def url(self, audio_id: str) -> str:
        return f"{self.url_prefix}/{audio_id}.mp3"


class S3AudioStore:
    kind = "s3"

    def __init__(self, client: Any, bucket: str, prefix: str, url_ttl_s: int) -> None:
        self.client = client
        self.bucket = bucket
        self.prefix = prefix
        self.url_ttl_s = url_ttl_s

    def key(self, audio_id: str) -> str:
        if not valid_audio_id(audio_id):
            raise AudioStorageError("invalid audio id")
        return f"{self.prefix}{audio_id}.mp3"

    def exists(self, audio_id: str) -> bool:
        try:
            self.client.head_object(Bucket=self.bucket, Key=self.key(audio_id))
            return True
        except Exception as exc:  # noqa: BLE001
            code = getattr(exc, "response", {}).get("Error", {}).get("Code")
            if code in ("404", "NoSuchKey", "NotFound"):
                return False
            raise AudioStorageError(safe_error(exc)) from exc

    def put(self, audio_id: str, data: bytes, content_type: str) -> None:
        try:
            self.client.put_object(
                Bucket=self.bucket, Key=self.key(audio_id), Body=data, ContentType=content_type
            )
        except Exception as exc:  # noqa: BLE001
            raise AudioStorageError(safe_error(exc)) from exc

    def url(self, audio_id: str) -> str:
        return self.client.generate_presigned_url(
            "get_object",
            Params={"Bucket": self.bucket, "Key": self.key(audio_id)},
            ExpiresIn=self.url_ttl_s,
        )


def make_audio_store(settings: Settings, api_prefix: str = "/api/v1") -> AudioStore:
    kind = settings.audio_storage.lower()
    if kind == "s3":
        check_mode("S3 audio storage", "real", settings)
        if not settings.audio_s3_bucket:
            raise AudioStorageError("AUDIO_STORAGE=s3 needs AUDIO_S3_BUCKET")
        return S3AudioStore(
            make_client(settings, "s3"),
            settings.audio_s3_bucket,
            settings.audio_s3_prefix,
            settings.audio_url_ttl_s,
        )
    if kind != "local":
        raise AudioStorageError("AUDIO_STORAGE must be 'local' or 's3'")
    return LocalAudioStore(
        settings.audio_local_dir, f"{settings.public_base_url.rstrip('/')}{api_prefix}/voice/audio"
    )
