import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Info,
  Loader2,
  Navigation,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { hazardApi } from '../api/services/hazardApi';
import { routeApi } from '../api/services/routeApi';
import type {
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
import {
  formatDurationMin,
  localDateTimeInputToIsoWithOffset,
  nowAsDateTimeLocalInput,
} from '../utils/format';

export function RoutePlannerPage() {
  const { rider, language } = useRider();
  const [pickupQuery, setPickupQuery] = useState('');
  const [dropQuery, setDropQuery] = useState('');
  const [pickup, setPickup] = useState<Coordinates | null>(null);
  const [drop, setDrop] = useState<Coordinates | null>(null);
  const [pinTarget, setPinTarget] = useState<'pickup' | 'drop'>('pickup');

  const [departureLocal, setDepartureLocal] = useState(nowAsDateTimeLocalInput);
  const [hillMode, setHillMode] = useState<HillModeOption>('auto');
  const [ridingSpeed, setRidingSpeed] = useState<number>(rider?.riding_speed_kmh ?? 30);

  const [analysis, setAnalysis] = useState<RouteAnalysisOut | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [selectedSegment, setSelectedSegment] = useState<RouteSegmentOut | null>(null);

  const nearbyHazardsQuery = useQuery({
    queryKey: ['hazards', 'nearby', pickup?.lat, pickup?.lon],
    queryFn: () => hazardApi.getNearby(pickup!.lat, pickup!.lon, 15000),
    enabled: Boolean(pickup),
    staleTime: 60_000,
  });

  const analyseMutation = useMutation({
    mutationFn: () => {
      if (!pickup || !drop) {
        throw new Error('Select both pickup and drop locations.');
      }
      return routeApi.getAlternatives({
        pickup,
        drop,
        departure_time: localDateTimeInputToIsoWithOffset(departureLocal),
        alternatives: true,
        hill_mode: hillMode,
        riding_speed_kmh: ridingSpeed,
      });
    },
    onSuccess: (data) => {
      setAnalysis(data);
      const initialRoute = data.recommended_route_id ?? data.routes[0]?.route_id ?? null;
      setSelectedRouteId(initialRoute);
      setSelectedSegment(null);
      toast.success(`Analyzed ${data.routes.length} road route(s).`);
    },
    onError: (err) => {
      setAnalysis(null);
      setSelectedRouteId(null);
      setSelectedSegment(null);
      toast.error(getErrorMessage(err));
    },
  });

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
    if (pinTarget === 'pickup') {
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
        if (pinTarget === 'pickup') {
          setPickupQuery(rev.place.display_name);
        } else {
          setDropQuery(rev.place.display_name);
        }
      }
    } catch {
      // Keep raw coordinates if reverse geocoding is rate-limited/unavailable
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
      () => {
        toast.error('Location permission denied. Search or click the map instead.');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleDemoShimla = () => {
    const p = { lat: 31.1048, lon: 77.1734 };
    const d = { lat: 31.098, lon: 77.267 };
    setPickup(p);
    setDrop(d);
    setPickupQuery('Mall Road, Shimla (31.1048, 77.1734)');
    setDropQuery('Kufri, Shimla (31.0980, 77.2670)');
    setHillMode('auto');
  };

  const selectedRoute = analysis?.routes.find((r) => r.route_id === selectedRouteId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Risk-Aware Route Planner</h1>
          <p className="mt-1 text-sm text-slate-400">
            Real OSRM road routes scored in ~1 km segments via{' '}
            <code className="text-cyan-300">POST /api/v1/route/alternatives</code>.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={handleDemoShimla}>
          Fill Shimla → Kufri coordinates
        </Button>
      </div>

      {/* Controls */}
      <Card>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <PlaceSearchInput
              id="pickup-search"
              label="Pickup Location"
              value={pickupQuery}
              onChangeText={setPickupQuery}
              onSelectPlace={(p) => handleSelectPlace('pickup', p)}
              placeholder="Search pickup (e.g. Mall Road Shimla)"
            />
          </div>
          <div className="lg:col-span-4">
            <PlaceSearchInput
              id="drop-search"
              label="Drop Location"
              value={dropQuery}
              onChangeText={setDropQuery}
              onSelectPlace={(p) => handleSelectPlace('drop', p)}
              placeholder="Search drop (e.g. Kufri)"
            />
          </div>
          <div className="lg:col-span-4 flex flex-wrap items-end gap-2">
            <Button variant="secondary" size="md" onClick={handleUseCurrentLocation}>
              <Crosshair className="h-4 w-4 text-cyan-400" />
              Use Location
            </Button>
            <div className="flex rounded-xl border border-slate-700 bg-[#07111f] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPinTarget('pickup')}
                className={`rounded-lg px-2.5 py-2 font-medium cursor-pointer ${
                  pinTarget === 'pickup' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
                }`}
              >
                Click: P
              </button>
              <button
                type="button"
                onClick={() => setPinTarget('drop')}
                className={`rounded-lg px-2.5 py-2 font-medium cursor-pointer ${
                  pinTarget === 'drop' ? 'bg-rose-500 text-white' : 'text-slate-300'
                }`}
              >
                Click: D
              </button>
            </div>
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="departure-time" className="mb-1 block text-xs font-medium text-slate-300">
              Departure Time (local + tz offset sent)
            </label>
            <input
              id="departure-time"
              type="datetime-local"
              value={departureLocal}
              onChange={(e) => setDepartureLocal(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
            />
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="hill-mode" className="mb-1 block text-xs font-medium text-slate-300">
              Hill Mode
            </label>
            <select
              id="hill-mode"
              value={hillMode}
              onChange={(e) => setHillMode(e.target.value as HillModeOption)}
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
            >
              <option value="auto">Auto (&gt;1000 m or slope &gt;6%)</option>
              <option value="on">Force On</option>
              <option value="off">Force Off</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="route-speed" className="mb-1 block text-xs font-medium text-slate-300">
              Speed (km/h)
            </label>
            <input
              id="route-speed"
              type="number"
              min={5}
              max={80}
              value={ridingSpeed}
              onChange={(e) => setRidingSpeed(Number(e.target.value))}
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
            />
          </div>

          <div className="lg:col-span-4 flex items-end">
            <Button
              size="md"
              className="w-full"
              onClick={() => analyseMutation.mutate()}
              disabled={!pickup || !drop || analyseMutation.isPending}
            >
              {analyseMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Analysing road routes…
                </>
              ) : (
                <>
                  <Navigation className="h-4 w-4" />
                  Find Safer Routes
                </>
              )}
            </Button>
          </div>
        </div>
        <p className="mt-2.5 text-[11px] text-slate-400">
          Tip: Click on the map to place <strong>{pinTarget === 'pickup' ? 'Pickup (P)' : 'Drop (D)'}</strong>.
          No straight-line fallback is ever drawn if road routing fails.
        </p>
      </Card>

      {analyseMutation.isError && (
        <ErrorBanner
          error={analyseMutation.error}
          onRetry={() => analyseMutation.mutate()}
          title="Could not analyze road routes"
        />
      )}

      {/* Map + Results Split */}
      <div className="grid gap-5 xl:grid-cols-12">
        <div className="xl:col-span-7 space-y-4">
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

        <div className="xl:col-span-5 space-y-4">
          {!analysis ? (
            <Card>
              <CardHeader
                title="Route Alternatives"
                subtitle="Choose pickup & drop and click 'Find Safer Routes'"
              />
              <p className="text-xs text-slate-400 leading-relaxed">
                Segments are coloured directly from the backend&apos;s <code className="text-cyan-300">segment.risk.color</code>.
                Click any segment on the map to inspect fog, chill, ice, snow, air, weather, elevation, slope,
                hill mode, and nearby hazard reports.
              </p>
            </Card>
          ) : (
            <>
              {/* Recommendation box */}
              <Card className="border-cyan-500/30 bg-cyan-950/15">
                <div className="flex items-start gap-2.5">
                  {analysis.recommended_route_id ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                  ) : (
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                  )}
                  <div className="space-y-1.5">
                    <p className="text-sm font-bold text-white">
                      {analysis.recommended_route_id
                        ? `Recommended: ${analysis.recommended_route_id}`
                        : 'No recommendation available'}
                    </p>
                    {analysis.recommendation.explanation.map((line, i) => (
                      <p key={i} className="text-xs text-slate-200">
                        {line}
                      </p>
                    ))}
                  </div>
                </div>
              </Card>

              {/* Route cards */}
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
                      className={`w-full rounded-2xl border p-4 text-left transition cursor-pointer ${
                        isSelected
                          ? 'border-cyan-400 bg-[#0f243f]'
                          : 'border-slate-800 bg-[#0c1c31] hover:border-slate-600'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-white">
                              Rank #{route.rank} • {route.route_id}
                            </span>
                            {route.recommended && (
                              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                                Recommended
                              </span>
                            )}
                            {route.excluded && (
                              <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-red-300">
                                Excluded
                              </span>
                            )}
                          </div>
                          {route.summary && (
                            <p className="mt-0.5 text-[11px] text-slate-400">{route.summary}</p>
                          )}
                        </div>
                        <RiskBadge level={s.level} score={s.overall_risk} lang={language} />
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                        <div className="rounded-lg bg-[#07111f] px-2.5 py-1.5">
                          <span className="text-[10px] text-slate-400">Distance</span>
                          <p className="font-semibold text-white">{route.distance_km.toFixed(2)} km</p>
                        </div>
                        <div className="rounded-lg bg-[#07111f] px-2.5 py-1.5">
                          <span className="text-[10px] text-slate-400">Duration</span>
                          <p className="font-semibold text-white">{formatDurationMin(route.duration_min)}</p>
                        </div>
                        <div className="rounded-lg bg-[#07111f] px-2.5 py-1.5">
                          <span className="text-[10px] text-slate-400">Main Hazard</span>
                          <p className="font-semibold uppercase text-cyan-300">
                            {s.main_hazard ?? '—'}
                          </p>
                        </div>
                      </div>

                      <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-slate-300">
                        <span className="text-emerald-300">{s.green_segments} low</span>•
                        <span className="text-amber-300">{s.moderate_segments} mod</span>•
                        <span className="text-red-300">{s.high_segments} high</span>
                        {s.unassessed_segments > 0 && (
                          <>
                            • <span className="text-slate-400">{s.unassessed_segments} unassessed</span>
                          </>
                        )}
                        {s.closure_conflicts > 0 && (
                          <span className="inline-flex items-center gap-1 text-red-400 font-semibold">
                            <AlertTriangle className="h-3 w-3" /> {s.closure_conflicts} closure(s)
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-xs text-slate-400">{s.text}</p>
                      {route.exclusion_reason && (
                        <p className="mt-1.5 text-xs font-medium text-red-300">
                          Exclusion: {route.exclusion_reason}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Segment list quick selector */}
              {selectedRoute && (
                <Card className="p-4">
                  <p className="mb-2 text-xs font-semibold text-slate-300">
                    Segments on {selectedRoute.route_id} (tap to inspect)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedRoute.segments.map((seg) => (
                      <button
                        key={seg.segment_id}
                        type="button"
                        onClick={() => setSelectedSegment(seg)}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-semibold tabular-nums cursor-pointer ${
                          selectedSegment?.segment_id === seg.segment_id
                            ? 'border-cyan-400 text-white'
                            : 'border-slate-700 text-slate-200'
                        }`}
                        style={{ backgroundColor: `${seg.risk.color ?? '#9ca3af'}33` }}
                      >
                        #{seg.index + 1}: {seg.risk.overall_risk ?? '—'}
                      </button>
                    ))}
                  </div>
                </Card>
              )}

              {/* Data Quality & Disclaimer */}
              <div className="rounded-xl border border-slate-800 bg-[#081526] p-3 text-[11px] text-slate-400 space-y-1.5">
                <p className="flex items-center gap-1.5 font-semibold text-slate-300">
                  <Info className="h-3.5 w-3.5 text-cyan-400" />
                  Data Quality: {analysis.data_quality.status.toUpperCase()} (Weather:{' '}
                  {analysis.data_quality.weather}, Elevation: {analysis.data_quality.elevation})
                </p>
                {analysis.data_quality.notes.map((n, i) => (
                  <p key={i}>• {n}</p>
                ))}
                <p className="pt-1 text-amber-200/80">{analysis.disclaimer}</p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
