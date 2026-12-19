import { useRef, useState } from 'react';
import { Loader2, Play, Volume2, VolumeX } from 'lucide-react';
import { toast } from 'sonner';
import { resolveBackendAssetUrl } from '../../api/client';
import type { SpokenText } from '../../api/types';
import { isSpeechSynthesisSupported, speakWithBrowser } from '../../utils/speech';
import { Button } from '../common/Card';

export function AudioPlayButton({ item, compact = false }: { item: SpokenText; compact?: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');

  const handlePlay = async () => {
    if (status === 'playing') {
      audioRef.current?.pause();
      if (isSpeechSynthesisSupported()) window.speechSynthesis.cancel();
      setStatus('idle');
      return;
    }

    if (item.audio?.url) {
      try {
        setStatus('loading');
        const resolved = resolveBackendAssetUrl(item.audio.url);
        const audio = new Audio(resolved);
        audioRef.current = audio;
        audio.onended = () => setStatus('idle');
        audio.onerror = () => {
          setStatus('error');
          toast.error('Audio playback failed. You can use browser speech fallback.');
        };
        await audio.play();
        setStatus('playing');
        return;
      } catch {
        setStatus('error');
        toast.error('Could not play backend audio file (mock audio may be silent or blocked).');
        return;
      }
    }

    if (isSpeechSynthesisSupported()) {
      try {
        setStatus('playing');
        await speakWithBrowser(item.text, item.language);
        setStatus('idle');
      } catch {
        setStatus('error');
        toast.error('Browser speech synthesis failed.');
      }
    } else {
      toast.info('Speech synthesis is unavailable on this browser.');
    }
  };

  const handleBrowserFallback = async () => {
    if (!isSpeechSynthesisSupported()) {
      toast.error('Browser speech synthesis is not supported.');
      return;
    }
    try {
      setStatus('playing');
      await speakWithBrowser(item.text, item.language);
      setStatus('idle');
    } catch {
      setStatus('error');
      toast.error('Browser speech playback failed.');
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="secondary" onClick={handlePlay} disabled={status === 'loading'}>
        {status === 'loading' ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : status === 'playing' ? (
          <VolumeX className="h-3.5 w-3.5 text-cyan-400" />
        ) : item.audio ? (
          <Play className="h-3.5 w-3.5 text-cyan-400" />
        ) : (
          <Volume2 className="h-3.5 w-3.5 text-amber-400" />
        )}
        {status === 'playing'
          ? 'Stop'
          : item.audio
            ? `Play (${item.audio.provider})`
            : 'Speak (Browser)'}
      </Button>
      {!compact && item.audio && isSpeechSynthesisSupported() && (
        <Button size="sm" variant="ghost" onClick={handleBrowserFallback} title="Use browser speech synthesis">
          <Volume2 className="h-3.5 w-3.5" />
          Browser Speech
        </Button>
      )}
    </div>
  );
}
