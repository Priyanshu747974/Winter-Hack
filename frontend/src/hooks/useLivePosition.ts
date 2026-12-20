import { useEffect, useState } from 'react';
import type { Coordinates } from '../api/types';

export interface LivePosition extends Coordinates {
  accuracyM: number | null;
  speedKmh: number | null;
  at: number;
}

/** GPS fixes while `enabled`. Browsers stop sending them when the screen is off. */
export function useLivePosition(enabled: boolean): { position: LivePosition | null; error: string | null } {
  const [position, setPosition] = useState<LivePosition | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setPosition(null);
      return;
    }
    if (!navigator.geolocation) {
      setError('Location is not available in this browser.');
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setError(null);
        setPosition({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracyM: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          speedKmh: pos.coords.speed !== null && pos.coords.speed >= 0 ? pos.coords.speed * 3.6 : null,
          at: pos.timestamp,
        });
      },
      (err) =>
        setError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission is off. Allow it in your browser settings.'
            : 'Waiting for a GPS signal…',
        ),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [enabled]);

  return { position, error };
}
