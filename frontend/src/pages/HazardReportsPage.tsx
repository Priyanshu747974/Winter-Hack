import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Crosshair, Mic, MicOff, Send } from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { hazardApi } from '../api/services/hazardApi';
import { voiceApi } from '../api/services/voiceApi';
import type { Coordinates, HazardParseOut, HazardType } from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { RouteMap } from '../components/maps/RouteMap';
import { AudioPlayButton } from '../components/voice/AudioPlayButton';
import { HAZARD_REPORT_TYPES } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { formatDateTimeIST } from '../utils/format';
import {
  createSpeechRecognition,
  isSpeechRecognitionSupported,
  type SpeechRecognitionLike,
} from '../utils/speech';

export function HazardReportsPage() {
  const queryClient = useQueryClient();
  const { riderId, hasToken, language, activeLocation, t } = useRider();

  const [tab, setTab] = useState<'tap' | 'voice'>('tap');
  const [coords, setCoords] = useState<Coordinates | null>(
    activeLocation ? { lat: activeLocation.lat, lon: activeLocation.lon } : { lat: 28.6315, lon: 77.2167 },
  );
  const [radiusM, setRadiusM] = useState(5000);

  const [hazardType, setHazardType] = useState<HazardType>('fog');
  const [severity, setSeverity] = useState(2);
  const [note, setNote] = useState('');

  const [transcript, setTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const [parsed, setParsed] = useState<HazardParseOut | null>(null);
  const [confirmedType, setConfirmedType] = useState<HazardType>('other');
  const [voiceSeverity, setVoiceSeverity] = useState(2);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    return () => {
      recRef.current?.stop();
    };
  }, []);

  const nearbyQuery = useQuery({
    queryKey: ['hazards', 'nearby', coords?.lat, coords?.lon, radiusM],
    queryFn: () => hazardApi.getNearby(coords!.lat, coords!.lon, radiusM),
    enabled: Boolean(coords),
  });

  const tapMutation = useMutation({
    mutationFn: () => {
      if (!coords) throw new Error('Select a location on the map.');
      return hazardApi.create({
        rider_id: riderId || null,
        type: hazardType,
        severity,
        lat: coords.lat,
        lon: coords.lon,
        note: note.trim() || null,
        source: 'tap',
      });
    },
    onSuccess: () => {
      setNote('');
      toast.success('Hazard report saved!');
      queryClient.invalidateQueries({ queryKey: ['hazards'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const parseMutation = useMutation({
    mutationFn: () => {
      if (!coords) throw new Error('Select a location on the map.');
      return voiceApi.parseHazard({ transcript: transcript.trim(), lat: coords.lat, lon: coords.lon });
    },
    onSuccess: (res) => {
      setParsed(res);
      setConfirmedType(res.suggested_category);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const voiceSubmitMutation = useMutation({
    mutationFn: () => {
      if (!parsed || !coords) throw new Error('Analyze a description first.');
      return voiceApi.submitHazard({
        transcript: parsed.transcript,
        category: confirmedType,
        confirmed: true,
        severity: voiceSeverity,
        lat: coords.lat,
        lon: coords.lon,
      });
    },
    onSuccess: (res) => {
      setParsed(null);
      setTranscript('');
      toast.success(res.confirmation.text || 'Voice hazard report submitted!');
      queryClient.invalidateQueries({ queryKey: ['hazards'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handleUseLocation = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported on this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lon: Number(pos.coords.longitude.toFixed(6)),
        });
        toast.success('Pin set to current GPS location.');
      },
      () => toast.error('Location permission denied. Click on the map instead.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const toggleListening = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = createSpeechRecognition(language);
    if (!rec) {
      toast.error('Speech recognition is unavailable here. Type your report below.');
      return;
    }
    recRef.current = rec;
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript ?? '';
      if (text) setTranscript(text);
    };
    rec.onerror = () => {
      setListening(false);
      toast.error('Could not capture voice. Please type the hazard description.');
    };
    rec.onend = () => setListening(false);
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
      toast.error('Could not start microphone. Please type the hazard description.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Road Hazard Reports</h1>
        <p className="mt-1 text-sm text-[#5A5E5B]">
          Report fog, ice, closures, potholes, waterlogging, or obstacles anywhere in India.
        </p>
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        <div className="xl:col-span-5 space-y-4">
          <div className="inline-flex w-full rounded-lg border border-[#DDDAD0] bg-[#ECEAE3] p-0.5">
            <button
              type="button"
              onClick={() => setTab('tap')}
              className={`flex-1 rounded-md py-2 text-xs font-medium cursor-pointer ${
                tab === 'tap' ? 'bg-white text-[#171918] shadow-xs' : 'text-[#5A5E5B]'
              }`}
            >
              Tap Report
            </button>
            <button
              type="button"
              onClick={() => setTab('voice')}
              className={`flex-1 rounded-md py-2 text-xs font-medium cursor-pointer ${
                tab === 'voice' ? 'bg-white text-[#171918] shadow-xs' : 'text-[#5A5E5B]'
              }`}
            >
              Voice Report
            </button>
          </div>

          <Card>
            <div className="mb-4 flex items-center justify-between gap-2 text-xs">
              <span className="text-[#5A5E5B]">
                Pin:{' '}
                <code className="font-mono text-[#171918]">
                  {coords ? `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}` : 'Click map'}
                </code>
              </span>
              <Button size="sm" variant="secondary" onClick={handleUseLocation}>
                <Crosshair className="h-3.5 w-3.5" /> Use GPS
              </Button>
            </div>

            {tab === 'tap' ? (
              <div className="space-y-4">
                <div>
                  <label htmlFor="hazard-type" className="mb-1 block text-xs font-medium text-[#3F4441]">
                    Hazard Category
                  </label>
                  <select
                    id="hazard-type"
                    value={hazardType}
                    onChange={(e) => setHazardType(e.target.value as HazardType)}
                    className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                  >
                    {HAZARD_REPORT_TYPES.map((h) => (
                      <option key={h.value} value={h.value}>
                        {language === 'hi' ? `${h.labelHi} (${h.labelEn})` : h.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="hazard-severity" className="mb-1 block text-xs font-medium text-[#3F4441]">
                    Severity
                  </label>
                  <select
                    id="hazard-severity"
                    value={severity}
                    onChange={(e) => setSeverity(Number(e.target.value))}
                    className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                  >
                    <option value={1}>1 — Minor</option>
                    <option value={2}>2 — Serious</option>
                    <option value={3}>3 — Dangerous</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="hazard-note" className="mb-1 block text-xs font-medium text-[#3F4441]">
                    Short Note (optional)
                  </label>
                  <textarea
                    id="hazard-note"
                    rows={3}
                    maxLength={280}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. aage road pe paani bhara hai"
                    className="w-full rounded-lg border border-[#D6D3C9] bg-white p-3 text-sm"
                  />
                </div>

                <Button
                  className="w-full"
                  onClick={() => tapMutation.mutate()}
                  disabled={!coords || tapMutation.isPending}
                >
                  <Send className="h-4 w-4" />
                  {tapMutation.isPending ? 'Submitting…' : 'Submit Report'}
                </Button>
              </div>
            ) : !hasToken ? (
              <p className="text-xs text-[#925400]">
                Create your rider profile first to submit voice hazard reports.
              </p>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-[#5A5E5B]">
                  Speak or type a hazard description in Hindi or English. Review the suggested category —
                  nothing is saved until you confirm.
                </p>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor="voice-transcript" className="text-xs font-medium text-[#3F4441]">
                      Description
                    </label>
                    <Button
                      size="sm"
                      variant={listening ? 'danger' : 'secondary'}
                      onClick={toggleListening}
                      disabled={!isSpeechRecognitionSupported()}
                    >
                      {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                      {listening ? 'Stop' : isSpeechRecognitionSupported() ? 'Speak' : 'Mic Unavailable'}
                    </Button>
                  </div>
                  <textarea
                    id="voice-transcript"
                    rows={3}
                    maxLength={280}
                    value={transcript}
                    onChange={(e) => setTranscript(e.target.value)}
                    placeholder="e.g. aage road pe paani bhara hai"
                    className="w-full rounded-lg border border-[#D6D3C9] bg-white p-3 text-sm"
                  />
                </div>

                <Button
                  className="w-full"
                  variant="secondary"
                  onClick={() => parseMutation.mutate()}
                  disabled={!transcript.trim() || !coords || parseMutation.isPending}
                >
                  {parseMutation.isPending ? 'Analyzing…' : t.voice.parseHazard}
                </Button>

                {parsed && (
                  <div className="space-y-3 rounded-lg border border-[#C6DDD8] bg-[#EFF6F4] p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#0E5A4E]">Suggested Category</span>
                      <span className="rounded bg-white px-2 py-0.5 text-[10px] font-medium text-[#171918]">
                        {Math.round(parsed.confidence * 100)}% match
                      </span>
                    </div>
                    <p className="text-[#171918]">{parsed.confirmation.text}</p>
                    <AudioPlayButton item={parsed.confirmation} compact />

                    <div>
                      <label htmlFor="confirm-category" className="mb-1 block font-medium text-[#3F4441]">
                        Confirm or Correct *
                      </label>
                      <select
                        id="confirm-category"
                        value={confirmedType}
                        onChange={(e) => setConfirmedType(e.target.value as HazardType)}
                        className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                      >
                        {HAZARD_REPORT_TYPES.map((h) => (
                          <option key={h.value} value={h.value}>
                            {h.labelEn} ({h.labelHi})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="voice-severity" className="mb-1 block font-medium text-[#3F4441]">
                        Severity
                      </label>
                      <select
                        id="voice-severity"
                        value={voiceSeverity}
                        onChange={(e) => setVoiceSeverity(Number(e.target.value))}
                        className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                      >
                        <option value={1}>1 — Minor</option>
                        <option value={2}>2 — Serious</option>
                        <option value={3}>3 — Dangerous</option>
                      </select>
                    </div>

                    <Button
                      variant="safe"
                      className="w-full"
                      onClick={() => voiceSubmitMutation.mutate()}
                      disabled={voiceSubmitMutation.isPending}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {voiceSubmitMutation.isPending ? 'Submitting…' : t.voice.confirmReport}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>

        <div className="xl:col-span-7 space-y-4">
          <RouteMap
            pickup={coords}
            drop={null}
            routes={[]}
            selectedRouteId={null}
            selectedSegmentId={null}
            hazards={nearbyQuery.data?.hazards ?? []}
            onMapClick={(c) => setCoords(c)}
            heightClass="h-[360px]"
          />

          <Card>
            <CardHeader
              title={`Nearby Hazards (${nearbyQuery.data?.count ?? 0})`}
              subtitle="Click anywhere on the map to search another area"
              action={
                <select
                  aria-label="Search radius"
                  value={radiusM}
                  onChange={(e) => setRadiusM(Number(e.target.value))}
                  className="rounded-lg border border-[#D6D3C9] bg-white px-2.5 py-1 text-xs"
                >
                  <option value={1000}>1 km</option>
                  <option value={3000}>3 km</option>
                  <option value={5000}>5 km</option>
                  <option value={15000}>15 km</option>
                </select>
              }
            />
            {nearbyQuery.isLoading ? (
              <LoadingState label="Searching nearby hazards..." />
            ) : nearbyQuery.isError ? (
              <ErrorBanner error={nearbyQuery.error} onRetry={() => nearbyQuery.refetch()} />
            ) : nearbyQuery.data && nearbyQuery.data.hazards.length > 0 ? (
              <div className="space-y-2">
                {nearbyQuery.data.hazards.map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-col gap-1 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" />
                        <span className="font-semibold capitalize text-[#171918]">
                          {h.type.replace('_', ' ')}
                        </span>
                        <span className="rounded bg-[#ECEAE3] px-1.5 py-0.5 text-[10px] text-[#3F4441]">
                          Sev {h.severity}
                        </span>
                        <span className="rounded bg-[#EFF6F4] px-1.5 py-0.5 text-[10px] uppercase text-[#0E5A4E]">
                          {h.source}
                        </span>
                      </div>
                      {h.note && <p className="mt-0.5 text-[#5A5E5B]">{h.note}</p>}
                    </div>
                    <div className="shrink-0 text-right text-[11px] text-[#5A5E5B]">
                      <p className="font-semibold text-[#171918]">{Math.round(h.distance_m)} m away</p>
                      <p>Expires {formatDateTimeIST(h.expires_at)}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                title="No active hazard reports nearby"
                description="No rider-submitted reports are active within this radius."
              />
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
