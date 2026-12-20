import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CornerUpRight, Flag, Navigation, Square, Volume2, VolumeX } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { detectionApi } from '../../api/services/detectionApi';
import { hazardApi } from '../../api/services/hazardApi';
import { voiceApi } from '../../api/services/voiceApi';
import type { Language } from '../../api/types';
import { DETECTION_CATEGORIES, HAZARD_REPORT_TYPES } from '../../constants/hazards';
import type { LivePosition } from '../../hooks/useLivePosition';
import type { ActiveRoute } from '../../utils/activeRoute';
import {
  aheadOnRoute,
  announcementKey,
  buildRouteLine,
  isOffRoute,
  nextStep,
  placeSteps,
  roundDistance,
  stepAnnouncement,
  stepText,
  trackOnRoute,
} from '../../utils/routeGuidance';
import { speakInTurn, speakTextInTurn } from '../../utils/voicePlayer';
import { Button, Card, CardHeader } from '../common/Card';
import { RouteMap } from './RouteMap';

const SEARCH_RADIUS_M = 5000;
const WARN_AHEAD_M = 1000;
const ARRIVED_M = 40;
/** GPS jumps; only several fixes in a row away from the route mean the rider left it. */
const OFF_ROUTE_FIXES = 3;

function formatMetres(m: number): string {
  const r = roundDistance(m);
  return r >= 1000 ? `${(r / 1000).toFixed(1)} km` : `${r} m`;
}

export function LiveGuidance({
  active,
  running,
  onRunningChange,
  onClear,
  position,
  positionError,
  language,
  lowVisibility,
}: {
  active: ActiveRoute;
  running: boolean;
  onRunningChange: (running: boolean) => void;
  onClear: () => void;
  position: LivePosition | null;
  positionError: string | null;
  language: Language;
  lowVisibility: boolean;
}) {
  const navigate = useNavigate();
  const { route } = active;
  const line = useMemo(() => buildRouteLine(route.geometry), [route]);
  const steps = useMemo(() => placeSteps(line, route.steps), [line, route]);

  const [voiceOn, setVoiceOn] = useState(true);
  const [alongM, setAlongM] = useState<number | null>(null);
  const [offRoute, setOffRoute] = useState(false);
  const [arrived, setArrived] = useState(false);
  const alongRef = useRef<number | null>(null);
  const awayFixesRef = useRef(0);
  const spokenRef = useRef<Set<string>>(new Set());

  const sayOnce = (key: string, say: () => void) => {
    if (spokenRef.current.has(key)) return;
    spokenRef.current.add(key);
    if (voiceOn) say();
  };

  useEffect(() => {
    alongRef.current = null;
    awayFixesRef.current = 0;
    spokenRef.current.clear();
    setAlongM(null);
    setOffRoute(false);
    setArrived(false);
  }, [running, route]);

  // ---- follow the rider along the route ----
  useEffect(() => {
    if (!running || !position || arrived) return;
    const at = trackOnRoute(line, position, alongRef.current);
    if (!at) return;

    if (isOffRoute(at, position.accuracyM)) {
      awayFixesRef.current += 1;
      if (awayFixesRef.current >= OFF_ROUTE_FIXES) {
        setOffRoute(true);
        sayOnce('off-route', () =>
          speakTextInTurn(
            language === 'hi'
              ? 'आप रास्ते से हट गए हैं। सुरक्षित जगह रुककर नया रास्ता देखें।'
              : 'You have left the route. Stop somewhere safe to find a new one.',
            language,
          ),
        );
      }
      return;
    }
    awayFixesRef.current = 0;
    setOffRoute(false);
    spokenRef.current.delete('off-route');
    alongRef.current = at.alongM;
    setAlongM(at.alongM);

    if (line.lengthM - at.alongM <= ARRIVED_M) {
      setArrived(true);
      sayOnce('arrived', () =>
        speakTextInTurn(
          language === 'hi' ? 'आप अपनी मंज़िल पर पहुंच गए हैं।' : 'You have reached your destination.',
          language,
        ),
      );
      return;
    }
    const step = nextStep(steps, at.alongM);
    const key = step && announcementKey(step);
    if (step && key) sayOnce(`step:${key}`, () => speakTextInTurn(stepAnnouncement(step, language), language));
    // `sayOnce` only reads refs and the voice switch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position, running, arrived, line, steps, language]);

  // ---- hazards and obstacles, only those still ahead on this route ----
  // About 1 km steps, so that moving does not start a new request at every GPS fix.
  const around = position
    ? { lat: Number(position.lat.toFixed(2)), lon: Number(position.lon.toFixed(2)) }
    : null;
  const enabled = running && around !== null && !arrived;
  const hazards = useQuery({
    queryKey: ['hazards', 'guidance', around?.lat, around?.lon],
    queryFn: () => hazardApi.getNearby(around!.lat, around!.lon, SEARCH_RADIUS_M),
    enabled,
    refetchInterval: 30_000,
  });
  const obstacles = useQuery({
    queryKey: ['detections', 'guidance', around?.lat, around?.lon, lowVisibility],
    queryFn: () =>
      detectionApi.getNearby({
        lat: around!.lat,
        lon: around!.lon,
        radius_m: SEARCH_RADIUS_M,
        max_age_min: 30,
        low_visibility: lowVisibility,
      }),
    enabled,
    refetchInterval: 15_000,
  });

  const ahead = useMemo(() => {
    if (alongM === null || offRoute) return [];
    const reports = (hazards.data?.hazards ?? []).map((h) => ({
      id: h.id,
      category: h.type as string,
      lat: h.lat,
      lon: h.lon,
    }));
    const seen = (obstacles.data?.detections ?? []).map((d) => ({
      id: d.id,
      category: d.category as string,
      lat: d.lat,
      lon: d.lon,
    }));
    return aheadOnRoute(line, alongM, [...reports, ...seen], SEARCH_RADIUS_M);
  }, [line, alongM, offRoute, hazards.data, obstacles.data]);

  const nearest = ahead.find((a) => a.aheadM <= WARN_AHEAD_M);
  useEffect(() => {
    if (!running || !nearest) return;
    sayOnce(`hazard:${nearest.item.id}`, () => {
      voiceApi
        .getObstacleAlert({
          category: nearest.item.category,
          distance_m: Math.round(nearest.aheadM),
          low_visibility: lowVisibility,
          language,
        })
        .then(speakInTurn)
        .catch(() =>
          speakTextInTurn(
            language === 'hi' ? 'सावधान! आगे खतरा है। धीरे चलें।' : 'Caution! Hazard ahead. Please slow down.',
            language,
          ),
        );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearest?.item.id, running]);

  const categoryLabel = (category: string): string => {
    const found = [...HAZARD_REPORT_TYPES, ...DETECTION_CATEGORIES].find((c) => c.value === category);
    if (!found) return category.replace('_', ' ');
    return language === 'hi' ? found.labelHi : found.labelEn;
  };

  const step = alongM === null ? null : nextStep(steps, alongM);
  const remainingM = alongM === null ? line.lengthM : line.lengthM - alongM;
  const remainingMin = line.lengthM > 0 ? (route.duration_min * remainingM) / line.lengthM : 0;

  return (
    <Card>
      <CardHeader
        title={`To ${active.destinationName}`}
        subtitle={`${formatMetres(remainingM)} left • about ${Math.max(1, Math.round(remainingMin))} min`}
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={running ? 'secondary' : 'primary'} onClick={() => onRunningChange(!running)}>
              {running ? <Square className="h-3.5 w-3.5" /> : <Navigation className="h-3.5 w-3.5" />}
              {running ? 'Stop Guidance' : 'Start Guidance'}
            </Button>
            {running ? (
              <Button size="sm" variant="secondary" onClick={() => setVoiceOn((v) => !v)}>
                {voiceOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                Voice: {voiceOn ? 'ON' : 'OFF'}
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={onClear}>
                Remove Route
              </Button>
            )}
          </div>
        }
      />

      {running && (
        <div className="mb-3 space-y-2 text-sm" aria-live="polite">
          {arrived ? (
            <p className="flex items-center gap-2 rounded-lg border border-[#B2DFC5] bg-[#E7F5ED] p-3 font-semibold text-[#14653A]">
              <Flag className="h-5 w-5 shrink-0" /> You have arrived.
            </p>
          ) : offRoute ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F3CE85] bg-[#FEF3DD] p-3 text-[#704000]">
              <span className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-5 w-5 shrink-0" /> You have left the route.
              </span>
              <Button
                size="sm"
                onClick={() =>
                  navigate('/routes', {
                    state: {
                      pickup: position && { lat: position.lat, lon: position.lon },
                      drop: active.destination,
                      dropName: active.destinationName,
                    },
                  })
                }
              >
                Find a New Route
              </Button>
            </div>
          ) : step ? (
            <p className="flex items-center gap-3 rounded-lg border border-[#C6DDD8] bg-[#EFF6F4] p-3 text-[#171918]">
              <CornerUpRight className="h-6 w-6 shrink-0 text-[#0E5A4E]" />
              <span>
                <strong className="text-lg">{formatMetres(step.distanceM)}</strong>{' '}
                {stepText(step.step, language)}
              </span>
            </p>
          ) : (
            <p className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3 text-[#5A5E5B]">
              {positionError ?? 'Waiting for a GPS signal…'}
            </p>
          )}
          {positionError && step && <p className="text-xs text-[#925400]">{positionError}</p>}

          {ahead.length > 0 && !arrived && (
            <ul className="space-y-1 rounded-lg border border-[#F3CE85] bg-[#FEF3DD] p-3 text-xs text-[#704000]">
              {ahead.slice(0, 3).map(({ item, aheadM }) => (
                <li key={item.id} className="flex items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {categoryLabel(item.category)} in {formatMetres(aheadM)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <RouteMap
        pickup={active.pickup}
        drop={active.destination}
        routes={[route]}
        selectedRouteId={route.route_id}
        selectedSegmentId={null}
        hazards={hazards.data?.hazards ?? []}
        rider={running ? position : null}
        heightClass="h-[320px] lg:h-[420px]"
      />
    </Card>
  );
}
