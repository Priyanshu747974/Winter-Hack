"""Fixed spoken phrases (Hindi in Devanagari, as Polly needs, plus English).

Fixed phrases can be pre-generated (python -m app.scripts.pregenerate_voice) so
the common warnings never wait for Polly. Keep them short: riders hear them
while riding.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Phrase:
    key: str
    hi: str
    en: str

    def text(self, language: str) -> str:
        return self.hi if language == "hi" else self.en


PHRASES: dict[str, Phrase] = {
    p.key: p
    for p in (
        Phrase(
            "warn_fog",
            "सावधान! आगे घना कोहरा है। कृपया अपनी गाड़ी धीमी चलाएं।",
            "Caution! Dense fog ahead. Please ride slowly.",
        ),
        Phrase(
            "warn_chill",
            "तापमान बहुत कम है। कृपया गर्म कपड़े पहनें।",
            "It is very cold. Please wear warm clothes.",
        ),
        Phrase(
            "warn_ice",
            "सावधान! सड़क पर फिसलन हो सकती है। धीरे चलें और ब्रेक धीरे लगाएं।",
            "Caution! The road may be icy. Ride slowly and brake gently.",
        ),
        Phrase(
            "warn_snow",
            "सावधान! बर्फबारी हो रही है। रास्ता फिसलन भरा हो सकता है।",
            "Caution! Snowfall. The road may be slippery.",
        ),
        Phrase(
            "warn_air",
            "हवा की गुणवत्ता बहुत खराब है। कृपया मास्क पहनें।",
            "Air quality is very poor. Please wear a mask.",
        ),
        Phrase(
            "warn_route",
            "सावधान! आपके चुने हुए रास्ते पर जोखिम अधिक है।",
            "Caution! Your chosen route has high risk.",
        ),
        Phrase(
            "checkin_prompt",
            "क्या आप सुरक्षित हैं? कृपया पुष्टि करें।",
            "Are you safe? Please confirm.",
        ),
        Phrase(
            "checkin_reminder",
            "कृपया जल्दी पुष्टि करें कि आप सुरक्षित हैं, नहीं तो आपके भरोसेमंद संपर्क को सूचना भेजी जाएगी।",
            "Please confirm you are safe soon, or your trusted contact will be notified.",
        ),
        Phrase(
            "checkin_thanks",
            "धन्यवाद। सुरक्षित रहें।",
            "Thank you. Stay safe.",
        ),
        Phrase(
            "hazard_saved",
            "धन्यवाद। आपकी रिपोर्ट दर्ज हो गई है।",
            "Thank you. Your report has been saved.",
        ),
    )
}

HAZARD_WARNING_KEY = {
    "fog": "warn_fog",
    "chill": "warn_chill",
    "ice": "warn_ice",
    "snow": "warn_snow",
    "air": "warn_air",
}

# Spoken labels for hazard report categories (HazardType values).
CATEGORY_LABELS: dict[str, tuple[str, str]] = {
    "pothole": ("गड्ढा", "pothole"),
    "waterlogging": ("जलभराव", "waterlogging"),
    "snow": ("बर्फ से ढकी सड़क", "snow on the road"),
    "fog": ("कम दृश्यता", "poor visibility"),
    "fallen_object": ("सड़क पर गिरी चीज़", "fallen object"),
    "animal": ("सड़क पर जानवर", "animals on the road"),
    "obstruction": ("रास्ते में रुकावट", "road obstruction"),
    "closure": ("रास्ता बंद", "road closed"),
    "ice": ("सड़क पर फिसलन", "ice on the road"),
    "vehicle": ("खड़ी गाड़ी", "parked vehicle"),
    "accident": ("दुर्घटना", "accident"),
    "other": ("अन्य खतरा", "other hazard"),
}


def confirmation_text(category: str, language: str) -> str:
    hi, en = CATEGORY_LABELS.get(category, CATEGORY_LABELS["other"])
    if language == "hi":
        return f"क्या आप {hi} की रिपोर्ट करना चाहते हैं? कृपया पुष्टि करें।"
    return f"Do you want to report: {en}? Please confirm."
