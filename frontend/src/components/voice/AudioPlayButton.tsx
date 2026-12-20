import { useRef, useState } from 'react';
import { Loader2, Play, Volume2, VolumeX } from 'lucide-react';
import { toast } from 'sonner';
import { resolveBackendAssetUrl } from '../../api/client';
import type { SpokenText } from '../../api/types';
import { isSpeechSynthesisSupported, speakWithBrowser } from '../../utils/speech';
import { hasRecordedAudio } from '../../utils/voicePlayer';
import { Button } from '../common/Card';

/**
 * Plays real synthesized voice clips when available (e.g. Amazon Polly),
 * and seamlessly falls back to browser speech synthesis whenever audio is
 * unavailable or running with silent local placeholder clips.
 */
export function AudioPlayButton({ item, compact = false }: { item: SpokenText; compact?: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');

  const hasRealAudio = hasRecordedAudio(item);

  const speakFallback = async () => {
    if (!isSpeechSynthesisSupported()) {
      toast.info('Voice playback is not supported in this browser.');
      return;
    }
    try {
      setStatus('playing');
      await speakWithBrowser(item.text, item.language);
      setStatus('idle');
    } catch {
      setStatus('error');
      toast.error('Could not play spoken alert.');
    }
  };

  const handlePlay = async () => {
    if (status === 'playing') {
      audioRef.current?.pause();
      if (isSpeechSynthesisSupported()) window.speechSynthesis.cancel();
      setStatus('idle');
      return;
    }

    if (hasRealAudio && item.audio?.url) {
      try {
        setStatus('loading');
        const resolved = resolveBackendAssetUrl(item.audio.url);
        const audio = new Audio(resolved);
        audioRef.current = audio;
        audio.onended = () => setStatus('idle');
        audio.onerror = () => {
          void speakFallback();
        };
        await audio.play();
        setStatus('playing');
        return;
      } catch {
        await speakFallback();
        return;
      }
    }

    await speakFallback();
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="secondary" onClick={handlePlay} disabled={status === 'loading'}>
        {status === 'loading' ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0E5A4E]" />
        ) : status === 'playing' ? (
          <VolumeX className="h-3.5 w-3.5 text-[#0E5A4E]" />
        ) : hasRealAudio ? (
          <Play className="h-3.5 w-3.5 text-[#0E5A4E]" />
        ) : (
          <Volume2 className="h-3.5 w-3.5 text-[#0E5A4E]" />
        )}
        {status === 'playing' ? 'Stop' : compact ? 'Play' : 'Listen'}
      </Button>
    </div>
  );
}
