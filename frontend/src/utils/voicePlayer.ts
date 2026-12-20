import { resolveBackendAssetUrl } from '../api/client';
import type { Language, SpokenText } from '../api/types';
import { isSpeechSynthesisSupported, speakWithBrowser } from './speech';

type Spoken = Pick<SpokenText, 'text' | 'language' | 'audio'>;

const MAX_CLIP_MS = 30_000;
const MAX_WAITING = 3;

let chain: Promise<void> = Promise.resolve();
let waiting = 0;

export function hasRecordedAudio(item: Pick<SpokenText, 'audio'>): boolean {
  return Boolean(item.audio?.url && item.audio.provider !== 'mock');
}

function playClip(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const audio = new Audio(resolveBackendAssetUrl(url));
    const timer = window.setTimeout(() => {
      audio.pause();
      resolve();
    }, MAX_CLIP_MS);
    const finish = (action: () => void) => {
      window.clearTimeout(timer);
      action();
    };
    audio.onended = () => finish(resolve);
    audio.onerror = () => finish(() => reject(new Error('Audio could not be played.')));
    audio.play().catch((err: unknown) => finish(() => reject(err)));
  });
}

async function play(item: Spoken): Promise<void> {
  if (hasRecordedAudio(item) && item.audio) {
    try {
      await playClip(item.audio.url);
      return;
    } catch {
      // expired link, no connection or blocked playback: use the phone's own voice
    }
  }
  if (isSpeechSynthesisSupported()) await speakWithBrowser(item.text, item.language);
}

/** Speak one message after another, so that two warnings never talk over each other. */
export function speakInTurn(item: Spoken): void {
  if (waiting >= MAX_WAITING) return; // an old warning is worth less than the next one
  waiting += 1;
  chain = chain
    .then(() => play(item))
    .catch(() => undefined)
    .finally(() => {
      waiting -= 1;
    });
}

export function speakTextInTurn(text: string, language: Language): void {
  speakInTurn({ text, language, audio: null });
}
