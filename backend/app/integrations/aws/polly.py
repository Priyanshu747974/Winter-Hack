"""Text-to-speech gateway: MockPolly (offline) and BotoPolly (Amazon Polly)."""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Any, Protocol

from app.core.config import Settings
from app.integrations.aws.session import check_mode, make_client, safe_error

logger = logging.getLogger(__name__)

# A short, valid, silent MP3 (MPEG-1 Layer III, 128 kbit/s, 44.1 kHz, 10 frames ~ 0.26 s).
# MOCK mode stores this so the frontend's playback code can be exercised offline.
_FRAME = b"\xff\xfb\x90\x64" + b"\x00" * 413
SILENT_MP3 = _FRAME * 10


class SpeechSynthesisError(RuntimeError):
    pass


@dataclass(frozen=True)
class SynthesisResult:
    audio: bytes
    content_type: str
    provider: str  # "mock" | "polly"


class SpeechSynthesizer(Protocol):
    provider: str

    def synthesize(self, text: str, *, voice_id: str, engine: str, language_code: str) -> SynthesisResult: ...


class MockPolly:
    provider = "mock"

    def __init__(self) -> None:
        self.calls: list[dict[str, str]] = []
        self.fail = False  # tests flip this to exercise the fallback

    def synthesize(self, text: str, *, voice_id: str, engine: str, language_code: str) -> SynthesisResult:
        self.calls.append({"text": text, "voice_id": voice_id, "engine": engine, "language": language_code})
        if self.fail:
            raise SpeechSynthesisError("mock failure")
        logger.info("MOCK Polly: %d chars (%s, %s) -> silent mp3", len(text), voice_id, language_code)
        return SynthesisResult(SILENT_MP3, "audio/mpeg", self.provider)


class BotoPolly:
    provider = "polly"

    def __init__(self, client: Any) -> None:
        self.client = client

    def synthesize(self, text: str, *, voice_id: str, engine: str, language_code: str) -> SynthesisResult:
        started = time.perf_counter()
        try:
            resp = self.client.synthesize_speech(
                Text=text,
                TextType="text",
                VoiceId=voice_id,
                Engine=engine,
                LanguageCode=language_code,
                OutputFormat="mp3",
            )
            stream = resp["AudioStream"]
            try:
                audio = stream.read()
            finally:
                close = getattr(stream, "close", None)
                if close:
                    close()
        except Exception as exc:  # noqa: BLE001 - every failure becomes a fallback, never a crash
            logger.warning("Polly synthesize_speech failed: %s", safe_error(exc))
            raise SpeechSynthesisError(safe_error(exc)) from exc
        logger.info(
            "Polly synthesize_speech %d chars voice=%s in %.0f ms",
            len(text),
            voice_id,
            (time.perf_counter() - started) * 1000,
        )
        return SynthesisResult(audio, resp.get("ContentType", "audio/mpeg"), self.provider)


def make_polly(settings: Settings) -> SpeechSynthesizer:
    if check_mode("Polly", settings.polly_effective_mode, settings) == "real":
        return BotoPolly(make_client(settings, "polly"))
    return MockPolly()
