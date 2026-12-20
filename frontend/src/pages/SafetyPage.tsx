import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Coffee,
  Crosshair,
  History,
  Map as MapIcon,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { detectionApi } from '../api/services/detectionApi';
import { alertApi } from '../api/services/hazardApi';
import { riskApi } from '../api/services/riskApi';
import { riderApi } from '../api/services/riderApi';
import { safetyApi } from '../api/services/safetyApi';
import type { AlertStatus } from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { AuthRequiredCard, LoadingState } from '../components/common/StateBanner';
import { AudioPlayButton } from '../components/voice/AudioPlayButton';
import { EMERGENCY_DISCLAIMER } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { useLivePosition } from '../hooks/useLivePosition';
import { useWakeLock } from '../hooks/useWakeLock';
import { clearActiveRoute, loadActiveRoute } from '../utils/activeRoute';
import { formatDateTimeIST, formatTimeIST } from '../utils/format';
import { speakTextInTurn } from '../utils/voicePlayer';

// The map library is only downloaded when there is a route to show
const LiveGuidance = lazy(() =>
  import('../components/maps/LiveGuidance').then((m) => ({ default: m.LiveGuidance })),
);

export function SafetyPage() {
  const queryClient = useQueryClient();
  const { rider, riderId, hasToken, language, activeLocation, t } = useRider();

  const [activeRoute, setActiveRoute] = useState(loadActiveRoute);
  const [guiding, setGuiding] = useState(false);
  const { position, error: positionError } = useLivePosition(guiding);

  const [consentLocation, setConsentLocation] = useState(false);
  const [consentNotify, setConsentNotify] = useState(false);
  const [pauseMinutes, setPauseMinutes] = useState(15);

  const [trackingEnabled, setTrackingEnabled] = useState(true);
  const [autoVoiceEnabled, setAutoVoiceEnabled] = useState(true);
  const [lastGpsNote, setLastGpsNote] = useState<string | null>(null);
  const [lastSpokenNote, setLastSpokenNote] = useState<string | null>(null);
  const gpsTimerRef = useRef<number | null>(null);
  const spokenHazardAtRef = useRef<Record<string, number>>({});
  const spokenObstacleIdsRef = useRef<Set<string>>(new Set());

  const [sosBusy, setSosBusy] = useState(false);
  const [sosLiveLocationAt, setSosLiveLocationAt] = useState<string | null>(null);

  const sessionQuery = useQuery({
    queryKey: ['safety', 'active'],
    queryFn: safetyApi.getActiveSession,
    enabled: hasToken,
    refetchInterval: 30_000,
    retry: 1,
  });

  const activeSession = sessionQuery.data ?? null;
  const monitoring = activeSession?.status === 'active';
  const wakeLock = useWakeLock(monitoring || guiding);

  // Use the rider's actual live session coordinates first, falling back to selected location
  const liveLat = activeSession?.last_lat ?? activeLocation?.lat ?? null;
  const liveLon = activeSession?.last_lon ?? activeLocation?.lon ?? null;
  const hasLiveCoords = liveLat !== null && liveLon !== null;

  const checkinsQuery = useQuery({
    queryKey: ['safety', 'checkins', 'pending'],
    queryFn: safetyApi.getPendingCheckins,
    enabled: hasToken,
    refetchInterval: 30_000,
    retry: false,
  });

  const eventsQuery = useQuery({
    queryKey: ['safety', 'events', activeSession?.id],
    queryFn: () => safetyApi.getSessionEvents(activeSession!.id),
    enabled: hasToken && Boolean(activeSession?.id),
    refetchInterval: 30_000,
  });

  const alertsQuery = useQuery({
    queryKey: ['rider', 'alerts', riderId],
    queryFn: () => riderApi.getRiderAlerts(riderId!),
    enabled: Boolean(riderId),
    refetchInterval: 30_000,
  });

  // Real-time risk + nearby obstacles tracking the rider's moving coordinates
  const liveRiskQuery = useQuery({
    queryKey: ['risk', 'live-safety', liveLat, liveLon, rider?.riding_speed_kmh],
    queryFn: () =>
      riskApi.getCurrent({
        lat: liveLat!,
        lon: liveLon!,
        riding_speed_kmh: rider?.riding_speed_kmh ?? 30,
      }),
    enabled: Boolean(activeSession?.status === 'active' && hasLiveCoords),
    refetchInterval: 30_000,
  });

  const liveVisibilityM = liveRiskQuery.data?.risk.inputs.visibility_m ?? null;
  const isLowVisibility = liveVisibilityM !== null && liveVisibilityM < 500;

  const liveObstaclesQuery = useQuery({
    queryKey: ['detections', 'nearby-safety', liveLat, liveLon, isLowVisibility],
    queryFn: () =>
      detectionApi.getNearby({
        lat: liveLat!,
        lon: liveLon!,
        radius_m: 1500,
        max_age_min: 30,
        low_visibility: isLowVisibility,
      }),
    enabled: Boolean(activeSession?.status === 'active' && hasLiveCoords),
    refetchInterval: 15_000,
  });

  // Automatically speak live hazard warnings & safe speed guidance during active safety session
  useEffect(() => {
    if (!activeSession || activeSession.status !== 'active' || !autoVoiceEnabled) return;
    const risk = liveRiskQuery.data?.risk;
    if (!risk || risk.ride_risk < 35) return;
    const key = `${risk.dominant}_${risk.level}`;
    const now = Date.now();
    if (now - (spokenHazardAtRef.current[key] ?? 0) < 120_000) return;
    spokenHazardAtRef.current[key] = now;

    const speed = risk.recommended_speed_kmh ?? 30;
    const hazardHi =
      risk.dominant === 'fog'
        ? 'कोहरा'
        : risk.dominant === 'ice'
          ? 'बर्फ और फिसलन'
          : risk.dominant === 'chill'
            ? 'तेज़ ठंड'
            : risk.dominant === 'snow'
              ? 'बर्फबारी'
              : 'वायु प्रदूषण';
    const text =
      language === 'hi'
        ? `सावधान! ${hazardHi} का जोखिम ${risk.ride_risk} है। गति ${speed} किलोमीटर प्रति घंटा से कम रखें।`
        : `Caution! ${risk.dominant} risk is ${risk.ride_risk} out of 100. Keep your speed below ${speed} kilometers per hour.`;
    setLastSpokenNote(text);
    speakTextInTurn(text, language);
  }, [activeSession, autoVoiceEnabled, liveRiskQuery.data, language]);

  // Automatically speak approaching obstacles during active safety session
  useEffect(() => {
    // Live guidance announces what is ahead on the route; do not also announce what is behind
    if (!activeSession || activeSession.status !== 'active' || !autoVoiceEnabled || guiding) return;
    const items = liveObstaclesQuery.data?.detections ?? [];
    for (const det of items) {
      if (spokenObstacleIdsRef.current.has(det.id)) continue;
      spokenObstacleIdsRef.current.add(det.id);
      const text = language === 'hi' ? det.warning_text_hi : det.warning_text_en;
      setLastSpokenNote(text);
      toast.warning(text);
      speakTextInTurn(text, language);
      break;
    }
  }, [activeSession, autoVoiceEnabled, liveObstaclesQuery.data, language, guiding]);

  const refreshSafety = () => {
    queryClient.invalidateQueries({ queryKey: ['safety'] });
    queryClient.invalidateQueries({ queryKey: ['rider', 'alerts'] });
  };

  const startMutation = useMutation({
    mutationFn: () =>
      safetyApi.startSession({
        consent_location: consentLocation,
        consent_notify_contacts: consentNotify,
      }),
    onSuccess: (s) => {
      spokenHazardAtRef.current = {};
      spokenObstacleIdsRef.current.clear();
      setLastSpokenNote(null);
      setTrackingEnabled(true);
      toast.success(`Safety session started. First check-in at ${formatTimeIST(s.next_checkin_at)}.`);
      refreshSafety();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const pauseMutation = useMutation({
    mutationFn: (kind: 'pause' | 'break') => {
      const safeMin = Number.isFinite(pauseMinutes) ? Math.max(1, Math.round(pauseMinutes)) : 15;
      return kind === 'pause'
        ? safetyApi.pauseSession(activeSession!.id, Math.min(safeMin, 120))
        : safetyApi.breakSession(activeSession!.id, Math.min(safeMin, 60));
    },
    onSuccess: (s) => {
      setTrackingEnabled(false);
      toast.success(`Session ${s.status.replace('_', ' ')}.`);
      refreshSafety();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const resumeMutation = useMutation({
    mutationFn: () => safetyApi.resumeSession(activeSession!.id),
    onSuccess: () => {
      toast.success('Safety monitoring resumed.');
      refreshSafety();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const endMutation = useMutation({
    mutationFn: () => safetyApi.endSession(activeSession!.id),
    onSuccess: () => {
      setTrackingEnabled(false);
      setLastSpokenNote(null);
      setLastGpsNote(null);
      toast.success('Safety session ended.');
      refreshSafety();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const confirmCheckinMutation = useMutation({
    mutationFn: (checkinId: string) => safetyApi.confirmCheckin(checkinId),
    onSuccess: (res) => {
      toast.success(res.message || 'Check-in confirmed! Ride safe.');
      refreshSafety();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const updateAlertMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: AlertStatus }) =>
      alertApi.updateStatus(id, status),
    onSuccess: () => {
      toast.success('Alert updated.');
      queryClient.invalidateQueries({ queryKey: ['rider', 'alerts'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const sendOneLocationUpdate = async () => {
    if (!navigator.geolocation || !activeSession || activeSession.status !== 'active') return;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const out = await safetyApi.sendLocationUpdate({
            session_id: activeSession.id,
            lat: Number(pos.coords.latitude.toFixed(6)),
            lon: Number(pos.coords.longitude.toFixed(6)),
            accuracy_m: pos.coords.accuracy ?? undefined,
            speed_kmh:
              pos.coords.speed !== null && pos.coords.speed !== undefined && pos.coords.speed >= 0
                ? Number((pos.coords.speed * 3.6).toFixed(1))
                : undefined,
            recorded_at: new Date().toISOString(),
          });
          setLastGpsNote(
            out.accepted
              ? `Updated (${out.moved ? 'moving' : 'stationary'}${out.concern !== 'none' ? ` • ${out.concern.replace('_', ' ')}` : ''})`
              : out.note || 'Location update skipped.',
          );
          refreshSafety();
        } catch (err) {
          setLastGpsNote(`Failed: ${getErrorMessage(err)}`);
        }
      },
      (geoErr) => {
        setLastGpsNote(`GPS unavailable: ${geoErr.message}`);
        // A lost signal comes back; only a refused permission ends tracking
        if (geoErr.code === geoErr.PERMISSION_DENIED) setTrackingEnabled(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  useEffect(() => {
    if (!trackingEnabled || !activeSession || activeSession.status !== 'active') {
      if (gpsTimerRef.current !== null) {
        window.clearInterval(gpsTimerRef.current);
        gpsTimerRef.current = null;
      }
      return;
    }
    void sendOneLocationUpdate();
    gpsTimerRef.current = window.setInterval(() => {
      void sendOneLocationUpdate();
    }, 30_000);
    return () => {
      if (gpsTimerRef.current !== null) {
        window.clearInterval(gpsTimerRef.current);
        gpsTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackingEnabled, activeSession?.id, activeSession?.status]);

  const openSosAlert =
    alertsQuery.data?.find(
      (a) => a.status === 'pending' || a.status === 'notified' || a.status === 'acknowledged',
    ) ?? null;

  useEffect(() => {
    if (!openSosAlert || !navigator.geolocation) {
      setSosLiveLocationAt(null);
      return;
    }
    const pushAlertLocation = () => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          try {
            await alertApi.updateLocation(
              openSosAlert.id,
              Number(pos.coords.latitude.toFixed(6)),
              Number(pos.coords.longitude.toFixed(6)),
            );
            setSosLiveLocationAt(new Date().toISOString());
          } catch {
            // retry on next interval
          }
        },
        () => {},
        { enableHighAccuracy: true, timeout: 8000 },
      );
    };
    pushAlertLocation();
    const timer = window.setInterval(pushAlertLocation, 15_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSosAlert?.id]);

  const handleManualSos = async () => {
    if (!riderId) {
      toast.error('Create your rider profile first.');
      return;
    }
    setSosBusy(true);
    const raise = async (lat: number, lon: number) => {
      try {
        const alert = await alertApi.create({ rider_id: riderId, lat, lon, trigger: 'manual' });
        if (alert.status === 'notified') {
          toast.success('SOS sent to your trusted contacts. Call 112 in any real emergency.');
        } else {
          toast.error('SOS saved, but no trusted contact could be alerted. Call 112 now if you need help.', {
            duration: 15_000,
          });
        }
        queryClient.invalidateQueries({ queryKey: ['rider', 'alerts'] });
      } catch (err) {
        toast.error(getErrorMessage(err));
      } finally {
        setSosBusy(false);
      }
    };

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => void raise(pos.coords.latitude, pos.coords.longitude),
        () => {
          if (activeSession?.last_lat != null && activeSession?.last_lon != null) {
            void raise(activeSession.last_lat, activeSession.last_lon);
          } else if (activeLocation) {
            void raise(activeLocation.lat, activeLocation.lon);
          } else {
            setSosBusy(false);
            toast.error('Enable location or pick your location to send SOS.');
          }
        },
        { timeout: 6000 },
      );
    } else if (activeLocation) {
      void raise(activeLocation.lat, activeLocation.lon);
    } else {
      setSosBusy(false);
      toast.error('Geolocation is unavailable on this browser.');
    }
  };

  const liveRisk = liveRiskQuery.data?.risk;
  const nearbyObsCount = liveObstaclesQuery.data?.count ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Live Safety Session</h1>
        <p className="mt-1 text-sm text-[#5A5E5B]">
          Hands-free hazard alerts, inactivity monitoring, check-ins, and emergency SOS.
        </p>
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-[#F3CE85] bg-[#FEF3DD] px-4 py-3 text-xs text-[#704000]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B46900]" />
        <p>{EMERGENCY_DISCLAIMER[language]}</p>
      </div>

      {!hasToken ? (
        <AuthRequiredCard />
      ) : (
        <>
          {/* Urgent Pending Check-ins */}
          {checkinsQuery.data && checkinsQuery.data.length > 0 && (
            <div className="space-y-3">
              {checkinsQuery.data.map((c) => (
                <Card key={c.id} className="border-[#F3CE85] bg-[#FEF3DD]">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-[#704000]">
                        <AlertTriangle className="h-5 w-5" />
                        <span className="text-base font-bold">{t.safety.areYouSafe}</span>
                        <span className="rounded bg-white/70 px-2 py-0.5 text-[10px] font-semibold uppercase">
                          {c.status}
                        </span>
                      </div>
                      <p className="text-sm text-[#171918]">
                        {c.message || 'Please confirm you are safe.'}
                      </p>
                      <p className="text-xs text-[#704000]">
                        Scheduled: {formatTimeIST(c.scheduled_for)}
                        {c.respond_by ? ` • Respond by: ${formatTimeIST(c.respond_by)}` : ''}
                      </p>
                      <AudioPlayButton
                        item={{
                          key: c.kind,
                          text: c.message || t.safety.areYouSafe,
                          language,
                          audio: c.prompt_audio,
                          fallback: null,
                        }}
                        compact
                      />
                    </div>
                    <Button
                      variant="safe"
                      size="lg"
                      onClick={() => confirmCheckinMutation.mutate(c.id)}
                      disabled={confirmCheckinMutation.isPending}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {t.safety.iAmSafe}
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {activeRoute && (
            <Suspense fallback={<LoadingState label="Loading your route..." />}>
              <LiveGuidance
                active={activeRoute}
                running={guiding}
                onRunningChange={setGuiding}
                onClear={() => {
                  clearActiveRoute();
                  setActiveRoute(null);
                }}
                position={position}
                positionError={positionError}
                language={language}
                lowVisibility={isLowVisibility}
              />
            </Suspense>
          )}

          {/* Session Card */}
          <Card>
            <CardHeader
              title="Safety Monitoring"
              subtitle="Periodic check-in and inactivity escalation to trusted contacts"
              action={
                activeSession && (
                  <span className="rounded-full border border-[#B2DFC5] bg-[#E7F5ED] px-3 py-1 text-xs font-semibold uppercase text-[#14653A]">
                    {activeSession.status.replace('_', ' ')}
                  </span>
                )
              }
            />

            {sessionQuery.isLoading ? (
              <LoadingState label="Checking active safety session..." />
            ) : !activeSession ? (
              <div className="space-y-4">
                <div className="space-y-3 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-4 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentLocation}
                      onChange={(e) => setConsentLocation(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#0E5A4E]"
                    />
                    <span className="text-[#171918]">
                      <strong>Location Consent (Required):</strong> Track my GPS position while this session
                      is active and this page is open. Stops when I pause, end the session, close the page, or
                      turn the screen off.
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentNotify}
                      onChange={(e) => setConsentNotify(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#0E5A4E]"
                    />
                    <span className="text-[#171918]">
                      <strong>Trusted-Contact Alerts (Optional):</strong> Alert my active emergency contacts
                      if I miss check-ins or stop moving without responding.
                    </span>
                  </label>
                </div>
                <Button
                  size="lg"
                  onClick={() => startMutation.mutate()}
                  disabled={!consentLocation || startMutation.isPending}
                >
                  <ShieldCheck className="h-4 w-4" />
                  {t.safety.startSession}
                </Button>
              </div>
            ) : (
              <div className="space-y-5">
                {activeSession.warnings.length > 0 && (
                  <div className="space-y-1 rounded-lg border border-[#F3CE85] bg-[#FEF3DD] p-3 text-xs text-[#704000]">
                    {activeSession.warnings.map((w, i) => (
                      <p key={i}>• {w}</p>
                    ))}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                  <div className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
                    <p className="text-[#5A5E5B]">Live Risk / Speed</p>
                    <p className="mt-1 font-semibold text-[#171918]">
                      {liveRisk
                        ? `${liveRisk.ride_risk}/100 • ≤ ${liveRisk.recommended_speed_kmh ?? 40} km/h`
                        : hasLiveCoords
                          ? 'Checking…'
                          : 'Waiting for GPS'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
                    <p className="text-[#5A5E5B]">Next Check-in</p>
                    <p className="mt-1 font-semibold text-[#0E5A4E]">
                      {formatTimeIST(activeSession.next_checkin_at)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
                    <p className="text-[#5A5E5B]">Nearby Obstacles</p>
                    <p className="mt-1 font-semibold text-[#171918]">
                      {hasLiveCoords ? `${nearbyObsCount} within 1.5 km` : '—'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
                    <p className="text-[#5A5E5B]">Emergency Contacts</p>
                    <p className="mt-1 font-semibold text-[#171918]">{activeSession.notifiable_contacts}</p>
                  </div>
                </div>

                {activeSession.status === 'active' && (
                  <div className="rounded-lg border border-[#C6DDD8] bg-[#EFF6F4] p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="text-xs">
                        <p className="font-semibold text-[#171918]">Live GPS &amp; Voice Co-Pilot</p>
                        <p className="mt-0.5 text-[#3F4441]">
                          Automatically speaks hazard, safe speed, and nearby obstacle alerts as you move.
                          Keep this page open with the screen on: your phone stops sharing location with
                          it when the screen is off or another app is open.
                        </p>
                        <p className="mt-1 font-medium text-[#0E5A4E]">
                          {wakeLock === 'on'
                            ? 'Your screen will stay on while you ride.'
                            : 'Your screen may turn off by itself. Set a longer screen timeout on your phone.'}
                        </p>
                        {lastGpsNote && <p className="mt-1 font-medium text-[#0E5A4E]">{lastGpsNote}</p>}
                        {lastSpokenNote && (
                          <p className="mt-1 text-[#704000]">Last spoken: {lastSpokenNote}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setAutoVoiceEnabled((v) => !v)}
                        >
                          {autoVoiceEnabled ? (
                            <Volume2 className="h-3.5 w-3.5 text-[#0E5A4E]" />
                          ) : (
                            <VolumeX className="h-3.5 w-3.5" />
                          )}
                          Voice: {autoVoiceEnabled ? 'ON' : 'OFF'}
                        </Button>
                        <Button size="sm" variant="secondary" onClick={sendOneLocationUpdate}>
                          <Crosshair className="h-3.5 w-3.5" /> Ping GPS
                        </Button>
                        <Button
                          size="sm"
                          variant={trackingEnabled ? 'secondary' : 'primary'}
                          onClick={() => setTrackingEnabled((v) => !v)}
                        >
                          {trackingEnabled ? 'Pause Auto-GPS' : 'Enable Auto-GPS'}
                        </Button>
                        <Link
                          to="/routes"
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0E5A4E] px-3 text-xs font-medium text-white hover:bg-[#0A463D]"
                        >
                          <MapIcon className="h-3.5 w-3.5" /> Plan Route
                        </Link>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={pauseMinutes}
                    onChange={(e) => setPauseMinutes(Number(e.target.value))}
                    aria-label="Pause or break duration in minutes"
                    className="min-h-[36px] w-20 rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm text-[#171918]"
                  />
                  <span className="text-xs text-[#5A5E5B]">min (break max 60, pause max 120)</span>
                  {activeSession.status === 'active' ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => pauseMutation.mutate('pause')}
                        disabled={
                          pauseMutation.isPending ||
                          !Number.isFinite(pauseMinutes) ||
                          pauseMinutes < 1 ||
                          pauseMinutes > 120
                        }
                      >
                        <Pause className="h-3.5 w-3.5" /> {t.safety.pause}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => pauseMutation.mutate('break')}
                        disabled={
                          pauseMutation.isPending ||
                          !Number.isFinite(pauseMinutes) ||
                          pauseMinutes < 1 ||
                          pauseMinutes > 60
                        }
                      >
                        <Coffee className="h-3.5 w-3.5" /> {t.safety.takeBreak}
                      </Button>
                    </>
                  ) : activeSession.status === 'paused' || activeSession.status === 'on_break' ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => resumeMutation.mutate()}
                      disabled={resumeMutation.isPending}
                    >
                      <Play className="h-3.5 w-3.5" /> {t.safety.resume}
                    </Button>
                  ) : null}
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => endMutation.mutate()}
                    disabled={endMutation.isPending}
                  >
                    <Square className="h-3.5 w-3.5" /> {t.safety.endSession}
                  </Button>
                </div>

                {eventsQuery.data && eventsQuery.data.length > 0 && (
                  <div className="space-y-2 border-t border-[#ECEAE3] pt-4">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-[#3F4441]">
                      <History className="h-3.5 w-3.5 text-[#0E5A4E]" />
                      Activity ({eventsQuery.data.length})
                    </p>
                    <div className="max-h-40 space-y-1.5 overflow-y-auto text-xs">
                      {eventsQuery.data.map((ev) => (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between rounded-md bg-[#FAF9F6] px-3 py-2"
                        >
                          <span className="capitalize font-medium text-[#171918]">
                            {ev.event_type.replaceAll('_', ' ')}
                          </span>
                          <span className="text-[#5A5E5B]">{formatDateTimeIST(ev.created_at)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Manual SOS + Live Location Streaming */}
          <Card className="border-[#F4B4AE] bg-[#FEECEB]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-[#B42318]" />
                <div>
                  <h2 className="text-sm font-bold text-[#7A1B14]">Emergency SOS</h2>
                  <p className="mt-0.5 text-xs text-[#912018]">
                    Alerts emergency contacts and streams your live GPS until marked safe. In a real
                    emergency, always call <strong>112</strong>.
                  </p>
                  {openSosAlert && sosLiveLocationAt && (
                    <p className="mt-1 text-[11px] font-medium text-[#7A1B14]">
                      Live SOS location shared at {formatTimeIST(sosLiveLocationAt)}
                    </p>
                  )}
                </div>
              </div>
              <Button variant="danger" onClick={handleManualSos} disabled={sosBusy}>
                {t.safety.sos}
              </Button>
            </div>

            {alertsQuery.data && alertsQuery.data.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-[#F4B4AE] pt-3">
                <p className="text-xs font-semibold text-[#7A1B14]">Recent Alerts</p>
                {alertsQuery.data.slice(0, 5).map((a) => {
                  const isOpen =
                    a.status === 'pending' || a.status === 'notified' || a.status === 'acknowledged';
                  return (
                    <div
                      key={a.id}
                      className="flex flex-col gap-2 rounded-lg bg-white/85 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="font-semibold capitalize text-[#171918]">
                          {a.trigger.replace('_', ' ')} •{' '}
                          <span className="uppercase text-[#B42318]">{a.status}</span>
                        </p>
                        <p className="text-[#5A5E5B]">
                          {formatDateTimeIST(a.created_at)} •{' '}
                          <a
                            href={a.maps_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[#0E5A4E] underline"
                          >
                            View map
                          </a>
                        </p>
                      </div>
                      {isOpen && (
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="safe"
                            onClick={() => updateAlertMutation.mutate({ id: a.id, status: 'resolved' })}
                          >
                            I&apos;m Safe
                          </Button>
                          {a.status !== 'acknowledged' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => updateAlertMutation.mutate({ id: a.id, status: 'cancelled' })}
                            >
                              False Alarm
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
