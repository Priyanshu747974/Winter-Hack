"""Turn a rider's spoken report (already transcribed) into a hazard category.

Speech-to-text runs on the device (browser Web Speech API, hi-IN), so no audio
reaches the backend. `TranscriptionProvider` is the seam for a later cloud
option (Amazon Transcribe); nothing implements it yet on purpose.

The matcher is a transparent keyword list for Hindi (Devanagari), Hinglish and
English. It only *suggests*; the rider always confirms or corrects.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Protocol

# category -> keywords (lower-case; Devanagari kept as is). Order matters for ties.
KEYWORDS: dict[str, tuple[str, ...]] = {
    "pothole": ("गड्ढा", "गड्ढे", "गढ्ढा", "खड्डा", "gaddha", "gadda", "gaddhe", "khadda", "pothole", "pot hole"),
    "waterlogging": (
        "जलभराव",
        "पानी भरा",
        "पानी भर",
        "पानी जमा",
        "बाढ़",
        "paani bhara",
        "pani bhara",
        "jalbharav",
        "waterlogging",
        "water logging",
        "flooded",
        "flood",
    ),
    "snow": ("बर्फ", "बर्फबारी", "हिमपात", "barf", "baraf", "snow"),
    "ice": ("फिसलन", "पाला", "fislan", "black ice", "icy", "ice"),
    "fog": ("कोहरा", "धुंध", "दिखाई नहीं", "kohra", "dhund", "fog", "visibility", "smog"),
    "fallen_object": (
        "पेड़ गिरा",
        "पेड़ गिर",
        "गिरा हुआ",
        "गिरी हुई",
        "पत्थर",
        "मलबा",
        "ped gira",
        "patthar",
        "malba",
        "fallen tree",
        "fallen",
        "debris",
        "landslide",
    ),
    "animal": (
        "गाय",
        "भैंस",
        "बैल",
        "सांड",
        "साँड",
        "जानवर",
        "कुत्ते",
        "पशु",
        "gaay",
        "gai",
        "bhains",
        "saand",
        "janwar",
        "jaanwar",
        "cattle",
        "cow",
        "buffalo",
        "animal",
        "animals",
        "herd",
    ),
    "closure": ("रास्ता बंद", "सड़क बंद", "रोड बंद", "rasta band", "road band", "road closed", "closed"),
    "obstruction": (
        "रुकावट",
        "बैरिकेड",
        "जाम",
        "रुका हुआ",
        "rukawat",
        "barricade",
        "blocked",
        "obstruction",
        "jam",
    ),
    "accident": ("दुर्घटना", "एक्सीडेंट", "टक्कर", "accident", "takkar", "crash"),
    "vehicle": ("ट्रक खड़ा", "गाड़ी खड़ी", "truck khada", "gaadi khadi", "parked truck", "broken down"),
}

STRONG = 0.9
AMBIGUOUS = 0.6
NONE = 0.2


@dataclass(frozen=True)
class Classification:
    category: str
    confidence: float
    matched: list[str]
    alternatives: list[tuple[str, list[str]]]  # other categories that also matched


class TranscriptionProvider(Protocol):
    """Seam for cloud speech-to-text (e.g. Amazon Transcribe) if on-device STT is not enough."""

    def transcribe(self, audio: bytes, language_code: str) -> str: ...


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFC", text).lower()
    text = re.sub(r"[^\w\s\u0900-\u097f]", " ", text)
    return " ".join(text.split())


def _contains(text: str, keyword: str) -> bool:
    if keyword.isascii():
        return re.search(rf"(?<![a-z]){re.escape(keyword)}(?![a-z])", text) is not None
    return keyword in text


def classify(transcript: str) -> Classification:
    text = normalize(transcript)
    hits: dict[str, list[str]] = {}
    for category, words in KEYWORDS.items():
        found = [w for w in words if _contains(text, w)]
        if found:
            hits[category] = found
    if not hits:
        return Classification("other", NONE, [], [])
    order = list(KEYWORDS)
    ranked = sorted(hits.items(), key=lambda kv: (-len(kv[1]), order.index(kv[0])))
    best, matched = ranked[0]
    confidence = STRONG if len(ranked) == 1 else AMBIGUOUS
    return Classification(best, confidence, matched, [(c, m) for c, m in ranked[1:]])
