"""Pre-generate audio for every fixed phrase (warnings, check-in prompts).

    python -m app.scripts.pregenerate_voice            # Hindi
    python -m app.scripts.pregenerate_voice en         # English

In MOCK mode this writes silent placeholder MP3s; in REAL mode it calls Amazon
Polly once per phrase (about 10 short sentences: a fraction of a cent).
"""

import logging
import sys

from app.core.config import get_settings
from app.integrations.aws.audio_storage import make_audio_store
from app.integrations.aws.polly import make_polly
from app.services.voice_service import VoiceService


def main() -> None:
    logging.basicConfig(level="INFO")
    language = sys.argv[1] if len(sys.argv) > 1 else "hi"
    settings = get_settings()
    service = VoiceService(settings, make_polly(settings), make_audio_store(settings))
    result = service.pregenerate(language)
    for key, ok in result.items():
        print(f"{'ok ' if ok else 'ERR'} {key}")
    print(f"{sum(result.values())}/{len(result)} phrases ready ({settings.polly_effective_mode} mode)")


if __name__ == "__main__":
    main()
