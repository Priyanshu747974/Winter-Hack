import { useEffect, useState } from 'react';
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

  useEffect(() => {
    if (rider?.riding_speed_kmh) {
      setRidingSpeed(rider.riding_speed_kmh);
    }
  }, [rider?.riding_speed_kmh]);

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
      if (!pickup || !drop) throw new Error('Select both pickup and drop locations.');
      if (!Number.isFinite(ridingSpeed) || ridingSpeed < 5 || ridingSpeed > 80) {
        throw new Error('Riding speed must be between 5 and 80 km/h.');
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
      setSelectedRouteId(data.recommended_route_id ?? data.routes[0]?.route_id ?? null);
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
              onChangeText={setPickupQuery}
              onSelectPlace={(p) => handleSelectPlace('pickup', p)}
              placeholder="Search pickup anywhere in India"
            />
          </div>
          <div className="lg:col-span-4">
            <PlaceSearchInput
              id="drop-search"
              label="Drop Location"
              value={dropQuery}
              onChangeText={setDropQuery}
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

          <div className="lg:col-span-3">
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

          <div className="lg:col-span-2">
            <label htmlFor="route-speed" className="mb-1 block text-xs font-medium text-[#3F4441]">
              Speed (km/h)
            </label>
            <input
              id="route-speed"
              type="number"
              min={5}
              max={80}
              value={ridingSpeed}
              onChange={(e) => setRidingSpeed(Number(e.target.value))}
              className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
            />
          </div>

          <div className="flex items-end lg:col-span-4">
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
                        ? `Recommended: ${analysis.recommended_route_id}`
                        : 'No recommendation available'}
                    </p>
                    {analysis.recommendation.explanation.map((line, i) => (
                      <p key={i} className="text-xs text-[#3F4441]">
                        {line}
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
                              #{route.rank} • {route.route_id}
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
                        <p className="mt-1 text-xs font-medium text-[#A61B11]">{route.exclusion_reason}</p>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedRoute && (
                <Card className="p-4">
                  <p className="mb-2 text-xs font-semibold text-[#171918]">
                    Segments on {selectedRoute.route_id}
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
