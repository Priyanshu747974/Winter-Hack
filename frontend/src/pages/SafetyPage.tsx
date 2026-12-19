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
import { riderApi } from '../api/services/riderApi';
import { safetyApi } from '../api/services/safetyApi';
import { voiceApi } from '../api/services/voiceApi';
import type { AlertStatus, VoiceWarningResponse } from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { LocationPicker } from '../components/common/LocationPicker';
import { AuthRequiredCard, EmptyState, LoadingState } from '../components/common/StateBanner';
import { AudioPlayButton } from '../components/voice/AudioPlayButton';
import { EMERGENCY_DISCLAIMER } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { formatDateTimeIST, formatTimeIST } from '../utils/format';

export function SafetyPage() {
  const queryClient = useQueryClient();
  const { riderId, hasToken, language, activeLocation, setActiveLocation, t } = useRider();

  const [consentLocation, setConsentLocation] = useState(false);
  const [consentNotify, setConsentNotify] = useState(false);
  const [pauseMinutes, setPauseMinutes] = useState(15);

  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [lastGpsNote, setLastGpsNote] = useState<string | null>(null);
  const gpsTimerRef = useRef<number | null>(null);

  const [warningResp, setWarningResp] = useState<VoiceWarningResponse | null>(null);
  const [sosBusy, setSosBusy] = useState(false);

  const sessionQuery = useQuery({
    queryKey: ['safety', 'active'],
    queryFn: safetyApi.getActiveSession,
    enabled: hasToken,
    refetchInterval: 30_000,
    retry: 1,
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

  const alertsQuery = useQuery({
    queryKey: ['rider', 'alerts', riderId],
    queryFn: () => riderApi.getRiderAlerts(riderId!),
    enabled: Boolean(riderId),
    refetchInterval: 30_000,
  });

  const phrasesQuery = useQuery({
    queryKey: ['voice', 'phrases', language],
    queryFn: () => voiceApi.getPhrases(language),
    staleTime: 5 * 60_000,
  });

  const refreshSafety = () => {
    queryClient.invalidateQueries({ queryKey: ['safety'] });
    queryClient.invalidateQueries({ queryKey: ['rider', 'alerts'] });
  };

  const startMutation = useMutation({
    mutationFn: () =>
      safetyApi.startSession({
        consent_location: consentLocation,
        consent_notify_contacts: consentNotify,
        lat: activeLocation?.lat,
        lon: activeLocation?.lon,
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

  const voiceWarningMutation = useMutation({
    mutationFn: () => {
      if (!activeLocation) throw new Error('Select any location in India first.');
      return voiceApi.getWarnings({
        lat: activeLocation.lat,
        lon: activeLocation.lon,
        language,
        include_audio: true,
      });
    },
    onSuccess: (data) => {
      setWarningResp(data);
      if (data.warnings.length === 0) {
        toast.info('No urgent voice warnings right now.');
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
              ? `Updated (${out.moved ? 'moving' : 'stationary'}${out.concern !== 'none' ? ` • ${out.concern.replace('_', ' ')}` : ''})`
              : out.note || 'Location update skipped.',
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
      toast.error('Create your rider profile first.');
      return;
    }
    setSosBusy(true);
    const raise = async (lat: number, lon: number) => {
      try {
        const alert = await alertApi.create({ rider_id: riderId, lat, lon, trigger: 'manual' });
        toast.success(`SOS recorded (${alert.status}). Call 112 in any real emergency.`);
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Safety &amp; Voice</h1>
        <p className="mt-1 text-sm text-[#5A5E5B]">
          Check-in sessions, live location monitoring, SOS alerts, and spoken Hindi/English warnings.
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

          {/* Safety Session */}
          <Card>
            <CardHeader
              title="Safety Session"
              subtitle="Periodic check-in and inactivity escalation assistant"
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
                      <strong>Location Consent (Required):</strong> My location may be checked while this
                      session is active. Tracking stops when I pause, end the session, or close the app.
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
                      <strong>Trusted-Contact Alerts (Optional):</strong> Notify my active trusted contacts if
                      I do not answer check-ins.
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
                    <p className="text-[#5A5E5B]">Started</p>
                    <p className="mt-1 font-semibold text-[#171918]">
                      {formatDateTimeIST(activeSession.started_at)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
                    <p className="text-[#5A5E5B]">Next Check-in</p>
                    <p className="mt-1 font-semibold text-[#0E5A4E]">
                      {formatTimeIST(activeSession.next_checkin_at)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
                    <p className="text-[#5A5E5B]">Last Confirmed</p>
                    <p className="mt-1 font-semibold text-[#171918]">
                      {formatTimeIST(activeSession.last_confirmed_at)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
                    <p className="text-[#5A5E5B]">Notifiable Contacts</p>
                    <p className="mt-1 font-semibold text-[#171918]">{activeSession.notifiable_contacts}</p>
                  </div>
                </div>

                {activeSession.status === 'active' && (
                  <div className="flex flex-col gap-3 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-xs">
                      <p className="font-semibold text-[#171918]">Live Location Updates</p>
                      <p className="mt-0.5 text-[#5A5E5B]">
                        Keep this tab open while riding for automatic 30-second checks.
                      </p>
                      {lastGpsNote && <p className="mt-1 font-medium text-[#0E5A4E]">{lastGpsNote}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Button size="sm" variant="secondary" onClick={sendOneLocationUpdate}>
                        <Crosshair className="h-3.5 w-3.5" /> Send Now
                      </Button>
                      <Button
                        size="sm"
                        variant={trackingEnabled ? 'danger' : 'primary'}
                        onClick={() => setTrackingEnabled((v) => !v)}
                      >
                        {trackingEnabled ? 'Stop Auto-Send' : 'Auto-Send (30s)'}
                      </Button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={pauseMinutes}
                    onChange={(e) => setPauseMinutes(Number(e.target.value))}
                    aria-label="Pause or break duration in minutes"
                    className="min-h-[36px] w-20 rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm text-[#171918]"
                  />
                  <span className="text-xs text-[#5A5E5B]">min</span>
                  {activeSession.status === 'active' ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => pauseMutation.mutate('pause')}
                        disabled={pauseMutation.isPending || pauseMinutes < 1 || pauseMinutes > 240}
                      >
                        <Pause className="h-3.5 w-3.5" /> {t.safety.pause}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => pauseMutation.mutate('break')}
                        disabled={pauseMutation.isPending || pauseMinutes < 1 || pauseMinutes > 240}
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
                      Session Timeline ({eventsQuery.data.length})
                    </p>
                    <div className="max-h-44 space-y-1.5 overflow-y-auto text-xs">
                      {eventsQuery.data.map((ev) => (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between rounded-md bg-[#FAF9F6] px-3 py-2"
                        >
                          <span className="font-medium text-[#171918]">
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

          {/* Manual SOS + Alert History */}
          <Card className="border-[#F4B4AE] bg-[#FEECEB]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-[#B42318]" />
                <div>
                  <h2 className="text-sm font-bold text-[#7A1B14]">Manual SOS Alert</h2>
                  <p className="mt-0.5 text-xs text-[#912018]">
                    Records an urgent alert with your location. In a real emergency, always call{' '}
                    <strong>112</strong>.
                  </p>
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
                  const isOpen = a.status === 'pending' || a.status === 'notified' || a.status === 'acknowledged';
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

      {/* Voice Warnings (Any location in India!) */}
      <Card>
        <CardHeader
          title="Voice Warnings"
          subtitle="Spoken Hindi or English hazard warnings for any location in India"
          action={<Mic className="h-4 w-4 text-[#0E5A4E]" />}
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="flex-1">
            <LocationPicker id="voice-location" value={activeLocation} onChange={setActiveLocation} />
          </div>
          <Button
            onClick={() => voiceWarningMutation.mutate()}
            disabled={!hasToken || !activeLocation || voiceWarningMutation.isPending}
          >
            <Volume2 className="h-4 w-4" />
            {t.voice.getWarnings}
          </Button>
        </div>
        {!hasToken && (
          <p className="mt-2 text-xs text-[#925400]">
            Create your rider profile to hear personalized voice warnings.
          </p>
        )}

        {warningResp && (
          <div className="mt-4 space-y-2.5">
            {warningResp.warnings.length === 0 ? (
              <EmptyState
                title="No active voice warnings"
                description="All hazard scores are currently below the spoken alert threshold."
              />
            ) : (
              warningResp.warnings.map((w) => (
                <div
                  key={w.key}
                  className="flex flex-col gap-3 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="rounded bg-[#EFF6F4] px-2 py-0.5 font-semibold uppercase text-[#0E5A4E]">
                        {w.hazard}
                      </span>
                      {w.score !== null && <span className="text-[#5A5E5B]">Score: {w.score}/100</span>}
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-[#171918]">{w.text}</p>
                  </div>
                  <AudioPlayButton item={w} />
                </div>
              ))
            )}
          </div>
        )}
      </Card>

      {/* Quick Safety Phrases */}
      <Card>
        <CardHeader title="Quick Safety Phrases" subtitle="Tap to listen to common riding reminders" />
        {phrasesQuery.isLoading ? (
          <LoadingState label="Loading phrases..." />
        ) : phrasesQuery.data && phrasesQuery.data.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {phrasesQuery.data.map((p) => (
              <div
                key={p.key}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3"
              >
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#5A5E5B]">
                    {p.key.replaceAll('_', ' ')}
                  </p>
                  <p className="mt-0.5 text-xs text-[#171918]">{p.text}</p>
                </div>
                <AudioPlayButton item={p} compact />
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="No phrases available" description="Could not load voice reminders." />
        )}
      </Card>
    </div>
  );
}
