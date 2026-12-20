import { useEffect, useState } from 'react';

export type WakeLockState = 'off' | 'on' | 'unavailable';

/**
 * Keep the screen on while `wanted`. The system drops the lock when the page is hidden, so it
 * is taken again when the rider comes back. Where it is not supported the ride goes on without.
 */
export function useWakeLock(wanted: boolean): WakeLockState {
  const [state, setState] = useState<WakeLockState>('off');

  useEffect(() => {
    if (!wanted) return;
    if (!('wakeLock' in navigator)) {
      setState('unavailable');
      return;
    }
    let lock: WakeLockSentinel | null = null;
    let stopped = false;

    const acquire = async () => {
      if (stopped || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (stopped) {
          void next.release();
          return;
        }
        lock = next;
        setState('on');
        next.addEventListener('release', () => {
          if (!stopped) setState('off');
        });
      } catch {
        setState('unavailable'); // for example in battery saver mode
      }
    };

    const onVisible = () => void acquire();
    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => undefined);
      setState('off');
    };
  }, [wanted]);

  return state;
}
