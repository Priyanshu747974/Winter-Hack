import type { Language } from '../api/types';

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function pickBestVoice(language: Language): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const wanted = language === 'hi' ? ['hi-in', 'hi'] : ['en-in', 'en-gb', 'en-us', 'en'];
  for (const tag of wanted) {
    const found = voices.find((v) => v.lang.toLowerCase().startsWith(tag));
    if (found) return found;
  }
  return null;
}

export function speakWithBrowser(text: string, language: Language = 'hi'): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!isSpeechSynthesisSupported()) {
      reject(new Error('Browser speech synthesis is not supported on this device.'));
      return;
    }

    const startSpeaking = () => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
      const voice = pickBestVoice(language);
      if (voice) utterance.voice = voice;
      utterance.rate = 0.95;

      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        if (err) reject(err);
        else resolve();
      };

      // Prevent button from ever getting stuck on "Stop" if a browser drops onend
      const maxMs = Math.max(6000, Math.min(25_000, text.length * 160));
      const safetyTimer = window.setTimeout(() => done(), maxMs);

      utterance.onend = () => done();
      utterance.onerror = (ev) => {
        if (ev.error === 'canceled' || ev.error === 'interrupted') {
          done();
          return;
        }
        done(new Error('Browser speech playback failed.'));
      };
      window.speechSynthesis.speak(utterance);
    };

    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      window.setTimeout(startSpeaking, 50);
    } else {
      startSpeaking();
    }
  });
}

interface SpeechRecognitionResultLike {
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getRecognitionCtor() !== null;
}

export function createSpeechRecognition(language: Language): SpeechRecognitionLike | null {
  const Ctor = getRecognitionCtor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  return rec;
}
