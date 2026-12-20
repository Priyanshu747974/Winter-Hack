import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  EyeOff,
  Info,
  Loader2,
  Navigation,
  ShieldAlert,
  Volume2,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { detectionApi } from '../api/services/detectionApi';
import { hazardApi } from '../api/services/hazardApi';
import { routeApi } from '../api/services/routeApi';
import type {
  AnalysedRoute,
  Coordinates,
  HillModeOption,
  Place,
  RouteAnalysisOut,
  RouteSegmentOut,
} from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { RiskBadge } from '../components/common/RiskBadge';
import { ErrorBanner } from '../components/common/StateBanner';
import { PlaceSearchInput } from '../components/maps/PlaceSearchInput';
import { RouteMap } from '../components/maps/RouteMap';
import { SegmentDetailDrawer } from '../components/maps/SegmentDetailDrawer';
import { useRider } from '../context/RiderContext';
import { saveActiveRoute } from '../utils/activeRoute';
import {
  formatDurationMin,
  localDateTimeInputToIsoWithOffset,
  nowAsDateTimeLocalInput,
} from '../utils/format';
import { routeLabel, withRouteLabels } from '../utils/routeGuidance';
import { isSpeechSynthesisSupported, speakWithBrowser } from '../utils/speech';

function computeRouteSafeSpeed(route: AnalysedRoute): { limit: number; advice: string; fogCount: number } {
  let limit = 40;
  let minVis: number | null = null;
  let fogCount = 0;
  let hasIce = false;
  let hasIceRed = false;
  let hasSnow = false;
  let hasSnowRed = false;
  let hasChillRed = false;
  let hasClosure = false;
  let hasHill = false;
  for (const seg of route.segments) {
    if (seg.closure) hasClosure = true;
    if (seg.hill_mode.active) hasHill = true;
    if (seg.weather.visibility_m !== null) {
      minVis = minVis === null ? seg.weather.visibility_m : Math.min(minVis, seg.weather.visibility_m);
      if (seg.weather.visibility_m < 500) fogCount += 1;
    }
    if (seg.risk.ice !== null) {
      if (seg.risk.ice >= 70) hasIceRed = true;
      else if (seg.risk.ice >= 35) hasIce = true;
    }
    if (seg.risk.snow !== null) {
      if (seg.risk.snow >= 70) hasSnowRed = true;
      else if (seg.risk.snow >= 35) hasSnow = true;
    }
    if (seg.risk.chill !== null && seg.risk.chill >= 70) hasChillRed = true;
  }
  if (hasClosure) {
    return { limit: 0, advice: 'Road closure reported on this route — pick an alternative.', fogCount };
  }
  const reasons: string[] = [];
  if (minVis !== null) {
    if (minVis < 50) {
      limit = Math.min(limit, 10);
      reasons.push(`very dense fog (${Math.round(minVis)} m)`);
    } else if (minVis < 200) {
      limit = Math.min(limit, 15);
      reasons.push(`dense fog (${Math.round(minVis)} m)`);
    } else if (minVis < 500) {
      limit = Math.min(limit, 25);
      reasons.push(`moderate fog (${Math.round(minVis)} m)`);
    } else if (minVis < 1000) {
      limit = Math.min(limit, 30);
      reasons.push(`mist (${Math.round(minVis)} m)`);
    }
  }
  if (hasIceRed) {
    limit = Math.min(limit, 15);
    reasons.push('high black-ice risk');
  } else if (hasIce) {
    limit = Math.min(limit, 25);
    reasons.push('possible black ice');
  }
  if (hasSnowRed) {
    limit = Math.min(limit, 15);
    reasons.push('heavy snowfall');
  } else if (hasSnow) {
    limit = Math.min(limit, 25);
    reasons.push('snowfall');
  }
  if (hasHill) {
    limit = Math.min(limit, 25);
    reasons.push('hill terrain');
  }
  if (hasChillRed) {
    limit = Math.min(limit, 25);
    reasons.push('severe wind chill');
  }
  if (reasons.length === 0) {
    return { limit, advice: 'Clear conditions — maintain safe night distance.', fogCount };
  }
  return { limit, advice: `Recommended max speed ${limit} km/h (${reasons.join(', ')}).`, fogCount };
}

/** Sent here by live guidance when the rider has left the route. */
interface ReplanState {
  pickup: Coordinates | null;
  drop: Coordinates;
  dropName: string;
}

export function RoutePlannerPage() {
  const { rider, language } = useRider();
  const navigate = useNavigate();
  const replan = useLocation().state as ReplanState | null;
  const [pickupQuery, setPickupQuery] = useState(replan?.pickup ? 'Current location' : '');
  const [dropQuery, setDropQuery] = useState(replan?.dropName ?? '');
  const [pickup, setPickup] = useState<Coordinates | null>(replan?.pickup ?? null);
  const [drop, setDrop] = useState<Coordinates | null>(replan?.drop ?? null);
  const [pinTarget, setPinTarget] = useState<'pickup' | 'drop'>('pickup');

  const [departureLocal, setDepartureLocal] = useState(nowAsDateTimeLocalInput);
  const [hillMode, setHillMode] = useState<HillModeOption>('auto');
  const [analysis, setAnalysis] = useState<RouteAnalysisOut | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [selectedSegment, setSelectedSegment] = useState<RouteSegmentOut | null>(null);

  const nearbyHazardsQuery = useQuery({
    queryKey: ['hazards', 'nearby', pickup?.lat, pickup?.lon],
    queryFn: () => hazardApi.getNearby(pickup!.lat, pickup!.lon, 15000),
    enabled: Boolean(pickup),
    staleTime: 15_000,
    refetchInterval: 15_000,
  });

  const nearbyObstaclesQuery = useQuery({
    queryKey: ['detections', 'nearby', pickup?.lat, pickup?.lon],
    queryFn: () =>
      detectionApi.getNearby({ lat: pickup!.lat, lon: pickup!.lon, radius_m: 5000, max_age_min: 30 }),
    enabled: Boolean(pickup),
    staleTime: 15_000,
    refetchInterval: 15_000,
  });

  const analyseMutation = useMutation({
    mutationFn: () => {
      if (!pickup || !drop) throw new Error('Select both pickup and drop locations.');
      const chosenDate = departureLocal ? new Date(departureLocal) : null;
      const isTooOld =
        !chosenDate ||
        Number.isNaN(chosenDate.getTime()) ||
        Date.now() - chosenDate.getTime() > 45 * 60_000;
      const departureIso = isTooOld
        ? localDateTimeInputToIsoWithOffset(nowAsDateTimeLocalInput())
        : localDateTimeInputToIsoWithOffset(departureLocal);
      return routeApi.getAlternatives({
        pickup,
        drop,
        departure_time: departureIso,
        alternatives: true,
        hill_mode: hillMode,
        riding_speed_kmh: rider?.riding_speed_kmh ?? 30,
      });
    },
    onSuccess: (data) => {
      setAnalysis(data);
      setSelectedRouteId((prev) =>
        prev && data.routes.some((r) => r.route_id === prev)
          ? prev
          : (data.recommended_route_id ?? data.routes[0]?.route_id ?? null),
      );
      setSelectedSegment(null);
    },
    onError: (err) => {
      setAnalysis(null);
      setSelectedRouteId(null);
      setSelectedSegment(null);
      toast.error(getErrorMessage(err));
    },
  });

  useEffect(() => {
    if (replan?.pickup) analyseMutation.mutate();
    // once, on arrival from live guidance
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRideRoute = (route: AnalysedRoute) => {
    if (!pickup || !drop) return;
    const saved = saveActiveRoute({
      route,
      pickup,
      destination: drop,
      destinationName: dropQuery.split(',')[0].trim() || 'your destination',
      savedAt: new Date().toISOString(),
    });
    if (saved) navigate('/safety');
    else toast.error('This route could not be saved on your device.');
  };

  // Real-time refresh of route conditions every 60s once a route is loaded
  useEffect(() => {
    if (!analysis || !pickup || !drop) return;
    const id = window.setInterval(() => {
      if (!analyseMutation.isPending) {
        analyseMutation.mutate();
      }
    }, 60_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(analysis), pickup?.lat, pickup?.lon, drop?.lat, drop?.lon, hillMode]);

  const handleSelectPlace = (target: 'pickup' | 'drop', place: Place) => {
    if (target === 'pickup') {
      setPickup(place.location);
      setPickupQuery(place.display_name);
      setPinTarget('drop');
    } else {
      setDrop(place.location);
      setDropQuery(place.display_name);
    }
  };

  const handleMapClick = async (coords: Coordinates) => {
    const target = pinTarget;
    if (target === 'pickup') {
      setPickup(coords);
      setPickupQuery(`${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`);
      setPinTarget('drop');
    } else {
      setDrop(coords);
      setDropQuery(`${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`);
    }
    try {
      const rev = await routeApi.reverseGeocode(coords.lat, coords.lon);
      if (rev.place?.display_name) {
        if (target === 'pickup') setPickupQuery(rev.place.display_name);
        else setDropQuery(rev.place.display_name);
      }
    } catch {
      // keep raw coordinates if reverse lookup unavailable
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by your browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const coords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lon: Number(pos.coords.longitude.toFixed(6)),
        };
        setPickup(coords);
        setPickupQuery(`${coords.lat}, ${coords.lon}`);
        setPinTarget('drop');
        toast.success('Pickup set to your current location.');
        try {
          const rev = await routeApi.reverseGeocode(coords.lat, coords.lon);
          if (rev.place?.display_name) setPickupQuery(rev.place.display_name);
        } catch {
          // ignore
        }
      },
      () => toast.error('Location permission denied. Search or click the map instead.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const selectedRoute = analysis?.routes.find((r) => r.route_id === selectedRouteId) ?? null;
  const routeSpeedGuide = useMemo(
    () => (selectedRoute ? computeRouteSafeSpeed(selectedRoute) : null),
    [selectedRoute],
  );
  const nearbyObsCount = nearbyObstaclesQuery.data?.count ?? 0;

  const speakRouteGuidance = useCallback(async () => {
    if (!selectedRoute || !routeSpeedGuide) return;
    if (!isSpeechSynthesisSupported()) {
      toast.info('Voice guidance is unavailable in this browser.');
      return;
    }
    const text =
      language === 'hi'
        ? routeSpeedGuide.limit === 0
          ? 'सावधान! इस रास्ते पर सड़क बंद है। कृपया दूसरा रास्ता चुनें।'
          : routeSpeedGuide.fogCount > 0
            ? `ध्यान दें! आगे ${routeSpeedGuide.fogCount} हिस्सों में कोहरा है। गति ${routeSpeedGuide.limit} किलोमीटर प्रति घंटा से कम रखें, लो बीम जलाएं और नक्शे पर दिखाए रास्ते का पालन करें।${nearbyObsCount > 0 ? ` पास में ${nearbyObsCount} संभावित रुकावट दर्ज है।` : ''}`
            : `रास्ता सामान्य है। सुरक्षित गति ${routeSpeedGuide.limit} किलोमीटर प्रति घंटा तक रखें।${nearbyObsCount > 0 ? ` पास में ${nearbyObsCount} संभावित रुकावट दर्ज है।` : ''}`
        : routeSpeedGuide.limit === 0
          ? 'Warning! A road closure is reported on this route. Please choose an alternate route.'
          : routeSpeedGuide.fogCount > 0
            ? `Caution! Fog detected on ${routeSpeedGuide.fogCount} segment${routeSpeedGuide.fogCount > 1 ? 's' : ''}. Keep speed below ${routeSpeedGuide.limit} kilometers per hour, turn on low beam, and follow the highlighted route on the map.${nearbyObsCount > 0 ? ` ${nearbyObsCount} nearby obstacle alert reported.` : ''}`
            : `Conditions look clear. Maintain a safe speed up to ${routeSpeedGuide.limit} kilometers per hour.${nearbyObsCount > 0 ? ` ${nearbyObsCount} nearby obstacle alert reported.` : ''}`;
    try {
      await speakWithBrowser(text, language);
    } catch {
      toast.error('Could not play voice guidance.');
    }
  }, [selectedRoute, routeSpeedGuide, nearbyObsCount, language]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Route Planner</h1>
        <p className="mt-1 text-sm text-[#5A5E5B]">
          Compare real road routes anywhere in India, scored by winter and road hazard exposure.
        </p>
      </div>

      <Card>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <PlaceSearchInput
              id="pickup-search"
              label="Pickup Location"
              value={pickupQuery}
              onChangeText={(v) => {
                setPickupQuery(v);
                if (!v.trim()) setPickup(null);
              }}
              onSelectPlace={(p) => handleSelectPlace('pickup', p)}
              placeholder="Search pickup anywhere in India"
            />
          </div>
          <div className="lg:col-span-4">
            <PlaceSearchInput
              id="drop-search"
              label="Drop Location"
              value={dropQuery}
              onChangeText={(v) => {
                setDropQuery(v);
                if (!v.trim()) setDrop(null);
              }}
              onSelectPlace={(p) => handleSelectPlace('drop', p)}
              placeholder="Search destination anywhere in India"
            />
          </div>
          <div className="flex flex-wrap items-end gap-2 lg:col-span-4">
            <Button variant="secondary" size="md" onClick={handleUseCurrentLocation}>
              <Crosshair className="h-4 w-4 text-[#0E5A4E]" /> Use GPS
            </Button>
            <div className="inline-flex rounded-lg border border-[#D6D3C9] bg-[#ECEAE3] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPinTarget('pickup')}
                className={`rounded-md px-2.5 py-1.5 font-medium cursor-pointer ${
                  pinTarget === 'pickup' ? 'bg-white text-[#171918] shadow-xs' : 'text-[#5A5E5B]'
                }`}
              >
                Pin: P
              </button>
              <button
                type="button"
                onClick={() => setPinTarget('drop')}
                className={`rounded-md px-2.5 py-1.5 font-medium cursor-pointer ${
                  pinTarget === 'drop' ? 'bg-white text-[#171918] shadow-xs' : 'text-[#5A5E5B]'
                }`}
              >
                Pin: D
              </button>
            </div>
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="departure-time" className="mb-1 block text-xs font-medium text-[#3F4441]">
              Departure Time
            </label>
            <input
              id="departure-time"
              type="datetime-local"
              value={departureLocal}
              onChange={(e) => setDepartureLocal(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
            />
          </div>

          <div className="lg:col-span-4">
            <label htmlFor="hill-mode" className="mb-1 block text-xs font-medium text-[#3F4441]">
              Terrain Mode
            </label>
            <select
              id="hill-mode"
              value={hillMode}
              onChange={(e) => setHillMode(e.target.value as HillModeOption)}
              className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
            >
              <option value="auto">Auto (detects hills &amp; slope)</option>
              <option value="on">Force Hill Mode</option>
              <option value="off">Plains Mode</option>
            </select>
          </div>

          <div className="flex items-end lg:col-span-5">
            <Button
              size="md"
              className="w-full"
              onClick={() => analyseMutation.mutate()}
              disabled={!pickup || !drop || analyseMutation.isPending}
            >
              {analyseMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Analyzing routes…
                </>
              ) : (
                <>
                  <Navigation className="h-4 w-4" /> Find Safer Routes
                </>
              )}
            </Button>
          </div>
        </div>
        <p className="mt-2.5 text-[11px] text-[#5A5E5B]">
          Tip: Click anywhere on the map to set{' '}
          <strong>{pinTarget === 'pickup' ? 'Pickup (P)' : 'Drop (D)'}</strong>.
        </p>
      </Card>

      {analyseMutation.isError && (
        <ErrorBanner
          error={analyseMutation.error}
          onRetry={() => analyseMutation.mutate()}
          title="Could not analyze routes"
        />
      )}

      <div className="grid gap-5 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-7">
          <RouteMap
            pickup={pickup}
            drop={drop}
            routes={analysis?.routes ?? []}
            selectedRouteId={selectedRouteId}
            selectedSegmentId={selectedSegment?.segment_id ?? null}
            hazards={nearbyHazardsQuery.data?.hazards ?? []}
            onMapClick={handleMapClick}
            onSelectRoute={(id) => {
              setSelectedRouteId(id);
              setSelectedSegment(null);
            }}
            onSelectSegment={(seg) => setSelectedSegment(seg)}
          />
          {selectedSegment && (
            <SegmentDetailDrawer
              segment={selectedSegment}
              lang={language}
              onClose={() => setSelectedSegment(null)}
            />
          )}
        </div>

        <div className="space-y-4 xl:col-span-5">
          {!analysis ? (
            <Card>
              <CardHeader
                title="Route Alternatives"
                subtitle="Select pickup and drop to compare safety scores"
              />
              <p className="text-xs leading-relaxed text-[#5A5E5B]">
                Each road segment is color-coded by risk. Tap any segment on the map to inspect visibility,
                wind chill, ice, snow, air quality, slope, and nearby hazard reports.
              </p>
            </Card>
          ) : (
            <>
              {selectedRoute && routeSpeedGuide && (
                <Card
                  className={
                    routeSpeedGuide.limit === 0 || routeSpeedGuide.fogCount > 0
                      ? 'border-[#F4B4AE] bg-[#FEECEB]'
                      : 'border-[#B2DFC5] bg-[#E7F5ED]'
                  }
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      {routeSpeedGuide.fogCount > 0 ? (
                        <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-[#B42318]" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#157347]" />
                      )}
                      <div className="space-y-0.5 text-xs">
                        <p className="text-sm font-bold text-[#171918]">
                          {routeSpeedGuide.limit === 0
                            ? 'Do Not Enter — Route Closed'
                            : `Suggested Max Speed: ≤ ${routeSpeedGuide.limit} km/h`}
                        </p>
                        <p className="text-[#3F4441]">{routeSpeedGuide.advice}</p>
                        {nearbyObsCount > 0 && (
                          <p className="font-medium text-[#B42318]">
                            {nearbyObsCount} nearby obstacle alert(s) active along this area.
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={speakRouteGuidance}>
                        <Volume2 className="h-3.5 w-3.5 text-[#0E5A4E]" />
                        Speak Guidance
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => handleRideRoute(selectedRoute)}
                        disabled={selectedRoute.excluded}
                      >
                        <Navigation className="h-3.5 w-3.5" />
                        Ride This Route
                      </Button>
                    </div>
                  </div>
                </Card>
              )}

              <Card className="border-[#C6DDD8] bg-[#EFF6F4]">
                <div className="flex items-start gap-2.5">
                  {analysis.recommended_route_id ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#157347]" />
                  ) : (
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#B46900]" />
                  )}
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#171918]">
                      {analysis.recommended_route_id
                        ? `Recommended: ${routeLabel(analysis.recommended_route_id)}`
                        : 'No recommendation available'}
                    </p>
                    {analysis.recommendation.explanation.map((line, i) => (
                      <p key={i} className="text-xs text-[#3F4441]">
                        {withRouteLabels(line)}
                      </p>
                    ))}
                  </div>
                </div>
              </Card>

              <div className="space-y-3">
                {analysis.routes.map((route) => {
                  const isSelected = route.route_id === selectedRouteId;
                  const s = route.risk_summary;
                  return (
                    <button
                      key={route.route_id}
                      type="button"
                      onClick={() => {
                        setSelectedRouteId(route.route_id);
                        setSelectedSegment(null);
                      }}
                      className={`w-full rounded-xl border p-4 text-left transition cursor-pointer ${
                        isSelected
                          ? 'border-[#0E5A4E] bg-[#EFF6F4]'
                          : 'border-[#DDDAD0] bg-white hover:border-[#0E5A4E]/50'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#171918]">
                              #{route.rank} • {routeLabel(route.route_id)}
                            </span>
                            {route.recommended && (
                              <span className="rounded-full bg-[#E7F5ED] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#14653A]">
                                Recommended
                              </span>
                            )}
                            {route.excluded && (
                              <span className="rounded-full bg-[#FEECEB] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#A61B11]">
                                Excluded
                              </span>
                            )}
                          </div>
                          {route.summary && (
                            <p className="mt-0.5 text-[11px] text-[#5A5E5B]">{route.summary}</p>
                          )}
                        </div>
                        <RiskBadge level={s.level} score={s.overall_risk} lang={language} />
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                        <div className="rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5">
                          <span className="text-[10px] text-[#5A5E5B]">Distance</span>
                          <p className="font-semibold text-[#171918]">{route.distance_km.toFixed(2)} km</p>
                        </div>
                        <div className="rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5">
                          <span className="text-[10px] text-[#5A5E5B]">Duration</span>
                          <p className="font-semibold text-[#171918]">
                            {formatDurationMin(route.duration_min)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5">
                          <span className="text-[10px] text-[#5A5E5B]">Main Hazard</span>
                          <p className="font-semibold uppercase text-[#0E5A4E]">{s.main_hazard ?? '—'}</p>
                        </div>
                      </div>

                      <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-[#5A5E5B]">
                        <span className="text-[#14653A]">{s.green_segments} low</span>•
                        <span className="text-[#925400]">{s.moderate_segments} mod</span>•
                        <span className="text-[#A61B11]">{s.high_segments} high</span>
                        {s.closure_conflicts > 0 && (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#A61B11]">
                            <AlertTriangle className="h-3 w-3" /> {s.closure_conflicts} closure(s)
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs text-[#5A5E5B]">{s.text}</p>
                      {route.exclusion_reason && (
                        <p className="mt-1 text-xs font-medium text-[#A61B11]">{withRouteLabels(route.exclusion_reason)}</p>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedRoute && (
                <Card className="p-4">
                  <p className="mb-2 text-xs font-semibold text-[#171918]">
                    Segments on {routeLabel(selectedRoute.route_id)}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedRoute.segments.map((seg) => (
                      <button
                        key={seg.segment_id}
                        type="button"
                        onClick={() => setSelectedSegment(seg)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-semibold tabular-nums cursor-pointer ${
                          selectedSegment?.segment_id === seg.segment_id
                            ? 'border-[#0E5A4E] text-[#171918]'
                            : 'border-[#DDDAD0] text-[#171918]'
                        }`}
                        style={{ backgroundColor: `${seg.risk.color ?? '#78716C'}26` }}
                      >
                        #{seg.index + 1}: {seg.risk.overall_risk ?? '—'}
                      </button>
                    ))}
                  </div>
                </Card>
              )}

              <div className="space-y-1 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3 text-[11px] text-[#5A5E5B]">
                <p className="flex items-center gap-1.5 font-semibold text-[#171918]">
                  <Info className="h-3.5 w-3.5 text-[#0E5A4E]" />
                  Data Quality: {analysis.data_quality.status.toUpperCase()}
                </p>
                {analysis.data_quality.notes.map((n, i) => (
                  <p key={i}>• {n}</p>
                ))}
                <p className="pt-1 text-[#704000]">{analysis.disclaimer}</p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
