import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Coffee,
  Crosshair,
  History,
  Mic,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
  Volume2,
} from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { alertApi } from '../api/services/hazardApi';
import { safetyApi } from '../api/services/safetyApi';
import { voiceApi } from '../api/services/voiceApi';
import type { VoiceWarningResponse } from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { AuthRequiredCard, EmptyState, LoadingState } from '../components/common/StateBanner';
import { ZoneSelector } from '../components/common/ZoneSelector';
import { AudioPlayButton } from '../components/voice/AudioPlayButton';
import { EMERGENCY_DISCLAIMER } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { formatDateTimeIST, formatTimeIST } from '../utils/format';

export function SafetyPage() {
  const queryClient = useQueryClient();
  const { rider, riderId, hasToken, language, selectedZoneId, setSelectedZoneId, t } = useRider();
  const activeZone = selectedZoneId || rider?.home_zone_id || '';

  // Consent checkboxes for starting a safety session
  const [consentLocation, setConsentLocation] = useState(false);
  const [consentNotify, setConsentNotify] = useState(false);
  const [pauseMinutes, setPauseMinutes] = useState(15);

  // Live location tracking while session is active
  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [lastGpsNote, setLastGpsNote] = useState<string | null>(null);
  const gpsTimerRef = useRef<number | null>(null);

  // Voice warnings state
  const [warningResp, setWarningResp] = useState<VoiceWarningResponse | null>(null);

  // Manual SOS state
  const [sosBusy, setSosBusy] = useState(false);

  const sessionQuery = useQuery({
    queryKey: ['safety', 'active'],
    queryFn: async () => {
      try {
        return await safetyApi.getActiveSession();
      } catch {
        return null;
      }
    },
    enabled: hasToken,
    refetchInterval: 30_000,
    retry: false,
  });

  const activeSession = sessionQuery.data ?? null;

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

  const phrasesQuery = useQuery({
    queryKey: ['voice', 'phrases', language],
    queryFn: () => voiceApi.getPhrases(language),
    staleTime: 5 * 60_000,
  });

  const refreshSafety = () => {
    queryClient.invalidateQueries({ queryKey: ['safety'] });
  };

  const startMutation = useMutation({
    mutationFn: () =>
      safetyApi.startSession({
        consent_location: consentLocation,
        consent_notify_contacts: consentNotify,
      }),
    onSuccess: (s) => {
      toast.success(`Safety session started. First check-in at ${formatTimeIST(s.next_checkin_at)}.`);
      refreshSafety();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const pauseMutation = useMutation({
    mutationFn: (kind: 'pause' | 'break') =>
      kind === 'pause'
        ? safetyApi.pauseSession(activeSession!.id, pauseMinutes)
        : safetyApi.breakSession(activeSession!.id, pauseMinutes),
    onSuccess: (s) => {
      setTrackingEnabled(false);
      toast.success(`Session status updated to ${s.status.replace('_', ' ')}.`);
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

  const voiceWarningMutation = useMutation({
    mutationFn: () => {
      if (!activeZone) throw new Error('Select a zone first to request voice warnings.');
      return voiceApi.getWarnings({
        zone: activeZone,
        language,
        include_audio: true,
      });
    },
    onSuccess: (data) => {
      setWarningResp(data);
      if (data.warnings.length === 0) {
        toast.info('No voice warnings needed (or suppressed by cooldown).');
      }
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
              ? `Updated (${out.moved ? 'moving' : 'stationary'}, concern: ${out.concern})`
              : out.note || 'Update ignored by backend.',
          );
          if (out.open_checkin) refreshSafety();
        } catch (err) {
          setLastGpsNote(`Failed: ${getErrorMessage(err)}`);
        }
      },
      (geoErr) => {
        setLastGpsNote(`GPS unavailable: ${geoErr.message}`);
        setTrackingEnabled(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  // Interval-based location updates only while session is active & rider enabled tracking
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

  const handleManualSos = async () => {
    if (!riderId) {
      toast.error('Register first to raise a manual SOS alert.');
      return;
    }
    setSosBusy(true);
    const raise = async (lat: number, lon: number) => {
      try {
        const alert = await alertApi.create({
          rider_id: riderId,
          lat,
          lon,
          trigger: 'manual',
        });
        toast.success(`Manual SOS recorded (status: ${alert.status}). Remember: call 112 in real emergencies.`);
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
          } else {
            setSosBusy(false);
            toast.error('Location permission required to attach coordinates to SOS.');
          }
        },
        { timeout: 6000 },
      );
    } else if (activeSession?.last_lat != null && activeSession?.last_lon != null) {
      void raise(activeSession.last_lat, activeSession.last_lon);
    } else {
      setSosBusy(false);
      toast.error('Geolocation is unavailable on this browser.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Safety Monitoring &amp; Voice</h1>
        <p className="mt-1 text-sm text-slate-400">
          60-minute safety check-ins, consented location updates, manual SOS, and Hindi/English voice warnings.
        </p>
      </div>

      {/* Emergency Disclaimer */}
      <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-950/25 p-4 text-xs text-amber-100">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <p>{EMERGENCY_DISCLAIMER[language]}</p>
      </div>

      {!hasToken ? (
        <AuthRequiredCard />
      ) : (
        <>
          {/* Pending Check-ins */}
          {checkinsQuery.data && checkinsQuery.data.length > 0 && (
            <div className="space-y-3">
              {checkinsQuery.data.map((c) => (
                <Card key={c.id} className="border-amber-400/60 bg-amber-950/30">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-amber-300">
                        <AlertTriangle className="h-5 w-5" />
                        <span className="text-base font-bold">{t.safety.areYouSafe}</span>
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] uppercase">
                          {c.status}
                        </span>
                      </div>
                      <p className="text-sm text-slate-100">
                        {c.message || 'Please confirm you are safe.'}
                      </p>
                      <p className="text-xs text-amber-200/80">
                        Scheduled: {formatTimeIST(c.scheduled_for)}
                        {c.respond_by ? ` • Respond by: ${formatTimeIST(c.respond_by)}` : ''}
                      </p>
                      {c.prompt_audio && (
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
                      )}
                    </div>
                    <Button
                      variant="safe"
                      size="lg"
                      onClick={() => confirmCheckinMutation.mutate(c.id)}
                      disabled={confirmCheckinMutation.isPending}
                      className="shrink-0"
                    >
                      <CheckCircle2 className="h-5 w-5" />
                      {t.safety.iAmSafe}
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {/* Safety Session Card */}
          <Card>
            <CardHeader
              title="Safety Session"
              subtitle="Periodic check-in and inactivity escalation assistant"
              action={
                activeSession && (
                  <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-3 py-1 text-xs font-semibold uppercase text-emerald-300">
                    {activeSession.status.replace('_', ' ')}
                  </span>
                )
              }
            />

            {sessionQuery.isLoading ? (
              <LoadingState label="Checking active safety session..." />
            ) : !activeSession ? (
              <div className="space-y-4">
                <p className="text-xs text-slate-300">
                  Before starting a session, please review and grant consent explicitly:
                </p>
                <div className="space-y-3 rounded-xl border border-slate-800 bg-[#081526] p-4 text-xs">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentLocation}
                      onChange={(e) => setConsentLocation(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-cyan-500"
                    />
                    <span className="text-slate-200">
                      <strong>Location Consent (Required):</strong> I agree that my location is checked while
                      this safety session is active. Tracking stops when I pause, end the session, or close
                      this browser tab.
                    </span>
                  </label>
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentNotify}
                      onChange={(e) => setConsentNotify(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-cyan-500"
                    />
                    <span className="text-slate-200">
                      <strong>Trusted-Contact Notification Consent (Optional):</strong> I agree that my verified
                      trusted contacts may be notified if I do not respond to check-ins.
                    </span>
                  </label>
                </div>
                <Button
                  size="lg"
                  onClick={() => startMutation.mutate()}
                  disabled={!consentLocation || startMutation.isPending}
                >
                  <ShieldCheck className="h-5 w-5" />
                  {t.safety.startSession}
                </Button>
              </div>
            ) : (
              <div className="space-y-5">
                {activeSession.warnings.length > 0 && (
                  <div className="space-y-1 rounded-xl border border-amber-500/30 bg-amber-950/25 p-3 text-xs text-amber-200">
                    {activeSession.warnings.map((w, i) => (
                      <p key={i}>• {w}</p>
                    ))}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3">
                    <p className="text-slate-400">Started</p>
                    <p className="mt-1 font-semibold text-white">{formatDateTimeIST(activeSession.started_at)}</p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3">
                    <p className="text-slate-400">Next Check-in</p>
                    <p className="mt-1 font-semibold text-cyan-300">
                      {formatTimeIST(activeSession.next_checkin_at)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3">
                    <p className="text-slate-400">Last Confirmed</p>
                    <p className="mt-1 font-semibold text-white">
                      {formatTimeIST(activeSession.last_confirmed_at)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3">
                    <p className="text-slate-400">Notifiable Contacts</p>
                    <p className="mt-1 font-semibold text-white">{activeSession.notifiable_contacts}</p>
                  </div>
                </div>

                {/* Location updater controls */}
                {activeSession.status === 'active' && (
                  <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#081526] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-xs">
                      <p className="font-semibold text-slate-200">
                        Browser Location Updates (POST /api/v1/safety/location-update)
                      </p>
                      <p className="mt-0.5 text-slate-400">
                        Browser tabs cannot reliably track in the background when locked or closed.
                      </p>
                      {lastGpsNote && <p className="mt-1 text-cyan-300">{lastGpsNote}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Button size="sm" variant="secondary" onClick={sendOneLocationUpdate}>
                        <Crosshair className="h-3.5 w-3.5" />
                        Send Now
                      </Button>
                      <Button
                        size="sm"
                        variant={trackingEnabled ? 'danger' : 'primary'}
                        onClick={() => setTrackingEnabled((v) => !v)}
                      >
                        {trackingEnabled ? 'Stop 30s Updates' : 'Auto-Send (30s)'}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Lifecycle controls */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={pauseMinutes}
                    onChange={(e) => setPauseMinutes(Number(e.target.value))}
                    aria-label="Pause or break duration in minutes"
                    className="min-h-[40px] w-20 rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                  />
                  <span className="text-xs text-slate-400">min</span>
                  {activeSession.status === 'active' ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => pauseMutation.mutate('pause')}
                        disabled={pauseMutation.isPending}
                      >
                        <Pause className="h-3.5 w-3.5" />
                        {t.safety.pause}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => pauseMutation.mutate('break')}
                        disabled={pauseMutation.isPending}
                      >
                        <Coffee className="h-3.5 w-3.5" />
                        {t.safety.takeBreak}
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => resumeMutation.mutate()}
                      disabled={resumeMutation.isPending}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {t.safety.resume}
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => endMutation.mutate()}
                    disabled={endMutation.isPending}
                  >
                    <Square className="h-3.5 w-3.5" />
                    {t.safety.endSession}
                  </Button>
                </div>

                {/* Audit events */}
                {eventsQuery.data && eventsQuery.data.length > 0 && (
                  <div className="space-y-2 border-t border-slate-800 pt-4">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                      <History className="h-3.5 w-3.5 text-cyan-400" />
                      Session Audit Trail ({eventsQuery.data.length})
                    </p>
                    <div className="max-h-48 overflow-y-auto space-y-1.5 text-xs">
                      {eventsQuery.data.map((ev) => (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between rounded-lg bg-[#07111f] px-3 py-2"
                        >
                          <span className="font-medium text-slate-200">{ev.event_type}</span>
                          <span className="text-slate-400">{formatDateTimeIST(ev.created_at)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Manual SOS */}
          <Card className="border-red-500/30 bg-red-950/15">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0 text-red-400" />
                <div>
                  <h2 className="text-sm font-bold text-red-200">Manual SOS Alert (POST /api/v1/alerts)</h2>
                  <p className="mt-0.5 text-xs text-red-100/80">
                    Logs an emergency alert on the backend (uses LogNotifier by default unless{' '}
                    <code>ALERT_NOTIFIER=sns</code>). In a real emergency, always call <strong>112</strong>.
                  </p>
                </div>
              </div>
              <Button variant="danger" onClick={handleManualSos} disabled={sosBusy}>
                {t.safety.sos}
              </Button>
            </div>
          </Card>
        </>
      )}

      {/* Voice Warnings (v0.3) */}
      <Card>
        <CardHeader
          title="Voice Warnings (Hindi & English)"
          subtitle="POST /api/v1/voice/warnings — plays backend Polly/MOCK audio, or falls back to browser speech synthesis"
          action={<Mic className="h-5 w-5 text-cyan-400" />}
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="w-full sm:w-72">
            <ZoneSelector value={activeZone} onChange={setSelectedZoneId} id="voice-zone" />
          </div>
          <Button
            onClick={() => voiceWarningMutation.mutate()}
            disabled={!hasToken || !activeZone || voiceWarningMutation.isPending}
          >
            <Volume2 className="h-4 w-4" />
            {t.voice.getWarnings}
          </Button>
        </div>
        {!hasToken && (
          <p className="mt-2 text-xs text-amber-300">
            Register or add a rider token to request personalized voice warnings.
          </p>
        )}

        {warningResp && (
          <div className="mt-4 space-y-3">
            {warningResp.warnings.length === 0 ? (
              <EmptyState
                title="No active voice warnings"
                description={
                  warningResp.suppressed.length > 0
                    ? `Suppressed by repeat cooldown: ${warningResp.suppressed.join(', ')}`
                    : 'All hazards are currently below the voice warning thresholds.'
                }
              />
            ) : (
              warningResp.warnings.map((w) => (
                <div
                  key={w.key}
                  className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#081526] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="rounded bg-cyan-500/15 px-2 py-0.5 font-semibold uppercase text-cyan-300">
                        {w.hazard}
                      </span>
                      {w.score !== null && <span className="text-slate-400">Score: {w.score}/100</span>}
                      {w.audio?.provider === 'mock' && (
                        <span className="text-[10px] text-amber-300">MOCK audio (may be silent)</span>
                      )}
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-white">{w.text}</p>
                  </div>
                  <AudioPlayButton item={w} />
                </div>
              ))
            )}
          </div>
        )}
      </Card>

      {/* Fixed Voice Phrases (public endpoint) */}
      <Card>
        <CardHeader
          title="Built-in Safety Phrases"
          subtitle="GET /api/v1/voice/phrases — public fixed phrases (never triggers Polly billing)"
        />
        {phrasesQuery.isLoading ? (
          <LoadingState label="Loading phrases..." />
        ) : phrasesQuery.data && phrasesQuery.data.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {phrasesQuery.data.map((p) => (
              <div key={p.key} className="rounded-xl border border-slate-800 bg-[#081526] p-3 space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{p.key}</p>
                <p className="text-xs text-slate-100">{p.text}</p>
                <AudioPlayButton item={p} compact />
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="No phrases returned" description="Could not load built-in voice phrases." />
        )}
      </Card>
    </div>
  );
}
