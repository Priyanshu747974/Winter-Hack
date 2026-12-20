"""Hindi voice warnings (v0.3).

Uses the risk output the existing backend already produces; it never recomputes
risk itself. Audio comes from a SpeechSynthesizer (MockPolly or Amazon Polly)
and is cached in an AudioStore by a hash of (voice, engine, language, text), so
the same sentence is synthesized once. If audio cannot be produced the response
still carries the text and `fallback: "speech_synthesis"`.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.integrations.aws.audio_storage import AudioStorageError, AudioStore
from app.integrations.aws.polly import SpeechSynthesisError, SpeechSynthesizer
from app.models import VoiceWarningEvent
from app.schemas.voice import AudioRef, Language, SpokenText, VoiceWarning
from app.services.risk_engine import DOMINANT_TIE_ORDER
from app.services.voice_phrases import HAZARD_WARNING_KEY, PHRASES

logger = logging.getLogger(__name__)

LEVEL_RANK = {"green": 0, "amber": 1, "red": 2}


@dataclass(frozen=True)
class SelectedWarning:
    key: str
    hazard: str
    score: int | None


def select_warnings(
    scores: dict[str, int], route_level: str | None, settings: Settings
) -> list[SelectedWarning]:
    """Pure: which warnings apply, most important first (route summary, then by score)."""
    v = settings.voice
    thresholds = {
        "fog": v.fog_min,
        "chill": v.chill_min,
        "ice": v.ice_min,
        "snow": v.snow_min,
        "air": v.air_min,
    }
    out: list[SelectedWarning] = []
    if route_level is not None and LEVEL_RANK.get(route_level, 0) >= LEVEL_RANK.get(v.route_warn_level, 2):
        out.append(SelectedWarning("warn_route", "route", None))
    hazards = [h for h, thr in thresholds.items() if scores.get(h, 0) >= thr]
    hazards.sort(key=lambda h: (-scores.get(h, 0), DOMINANT_TIE_ORDER.index(h)))
    out.extend(SelectedWarning(HAZARD_WARNING_KEY[h], h, scores.get(h, 0)) for h in hazards)
    return out


class VoiceService:
    def __init__(self, settings: Settings, polly: SpeechSynthesizer, store: AudioStore) -> None:
        self.settings = settings
        self.polly = polly
        self.store = store

    # ------------------------------------------------------------------ audio
    def language_code(self, language: str) -> str:
        s = self.settings
        return s.polly_language_code if language == "hi" else s.polly_english_language_code

    def audio_id(self, text: str, language: str) -> str:
        s = self.settings
        raw = f"{s.polly_voice_id}|{s.polly_engine}|{self.language_code(language)}|{text}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]

    def audio_for(self, text: str, language: str, *, generate: bool = True) -> AudioRef | None:
        """Cached audio for `text`, synthesizing it if needed. None if it cannot be made."""
        audio_id = self.audio_id(text, language)
        try:
            if self.store.exists(audio_id):
                return AudioRef(
                    audio_id=audio_id,
                    url=self.store.url(audio_id),
                    provider="mock" if self.polly.provider == "mock" else "cache",
                    cached=True,
                )
            if not generate:
                return None
            result = self.polly.synthesize(
                text,
                voice_id=self.settings.polly_voice_id,
                engine=self.settings.polly_engine,
                language_code=self.language_code(language),
            )
            self.store.put(audio_id, result.audio, result.content_type)
            return AudioRef(
                audio_id=audio_id,
                url=self.store.url(audio_id),
                content_type=result.content_type,
                provider=result.provider,
                cached=False,
            )
        except (SpeechSynthesisError, AudioStorageError) as exc:
            logger.warning("Voice audio unavailable, frontend will use speechSynthesis: %s", exc)
            return None

    def speak(self, key: str, text: str, language: str, *, with_audio: bool = True) -> SpokenText:
        audio = self.audio_for(text, language) if with_audio else None
        return SpokenText(
            key=key,
            text=text,
            language=Language(language),
            audio=audio,
            fallback=None if audio else "speech_synthesis",
        )

    def phrase(self, key: str, language: str, *, with_audio: bool = True) -> SpokenText:
        return self.speak(key, PHRASES[key].text(language), language, with_audio=with_audio)

    # --------------------------------------------------------------- warnings
    def recently_given(self, db: Session, rider_id, keys: list[str], now: datetime) -> set[str]:
        if not keys or self.settings.voice.cooldown_min <= 0:
            return set()
        since = now - timedelta(minutes=self.settings.voice.cooldown_min)
        stmt = select(VoiceWarningEvent.warning_key).where(
            VoiceWarningEvent.rider_id == rider_id,
            VoiceWarningEvent.warning_key.in_(keys),
            VoiceWarningEvent.created_at >= since,
        )
        return set(db.scalars(stmt))

    def build_warnings(
        self,
        db: Session,
        rider_id,
        scores: dict[str, int],
        route_level: str | None,
        language: str,
        include_audio: bool,
        now: datetime,
        lat: float | None = None,
        lon: float | None = None,
    ) -> tuple[list[VoiceWarning], list[str]]:
        selected = select_warnings(scores, route_level, self.settings)
        recent = self.recently_given(db, rider_id, [w.key for w in selected], now)
        suppressed = [w.key for w in selected if w.key in recent]
        chosen = [w for w in selected if w.key not in recent][: self.settings.voice.max_warnings]

        out: list[VoiceWarning] = []
        for w in chosen:
            spoken = self.phrase(w.key, language, with_audio=include_audio)
            out.append(VoiceWarning(**spoken.model_dump(), hazard=w.hazard, score=w.score))
            db.add(
                VoiceWarningEvent(
                    rider_id=rider_id,
                    warning_key=w.key,
                    audio_id=spoken.audio.audio_id if spoken.audio else None,
                    lat=lat,
                    lon=lon,
                    created_at=now,
                )
            )
        db.commit()
        return out, suppressed

    def pregenerate(self, language: str = "hi") -> dict[str, bool]:
        """Synthesize every fixed phrase into the cache. Returns key -> audio available."""
        return {key: self.audio_for(p.text(language), language) is not None for key, p in PHRASES.items()}
