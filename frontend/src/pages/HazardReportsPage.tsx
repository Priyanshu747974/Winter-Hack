import { useRef, useState } from 'react';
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
  const { riderId, hasToken, language, t } = useRider();

  const [tab, setTab] = useState<'tap' | 'voice'>('tap');
  const [coords, setCoords] = useState<Coordinates | null>({ lat: 28.628, lon: 77.3649 });
  const [radiusM, setRadiusM] = useState(5000);

  // Tap report state
  const [hazardType, setHazardType] = useState<HazardType>('fog');
  const [severity, setSeverity] = useState(2);
  const [note, setNote] = useState('');

  // Voice report state
  const [transcript, setTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const [parsed, setParsed] = useState<HazardParseOut | null>(null);
  const [confirmedType, setConfirmedType] = useState<HazardType>('other');
  const [voiceSeverity, setVoiceSeverity] = useState(2);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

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
      toast.success('Hazard report saved! Active reports help warn nearby riders.');
      queryClient.invalidateQueries({ queryKey: ['hazards'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const parseMutation = useMutation({
    mutationFn: () => {
      if (!coords) throw new Error('Select a location on the map.');
      return voiceApi.parseHazard({
        transcript: transcript.trim(),
        lat: coords.lat,
        lon: coords.lon,
      });
    },
    onSuccess: (res) => {
      setParsed(res);
      setConfirmedType(res.suggested_category);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const voiceSubmitMutation = useMutation({
    mutationFn: () => {
      if (!parsed || !coords) throw new Error('Parse a transcript first.');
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
        toast.success('Report location set to current GPS position.');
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
      toast.error('Speech recognition is unavailable in this browser. Type your report below.');
      return;
    }
    recRef.current = rec;
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript ?? '';
      if (text) setTranscript(text);
    };
    rec.onerror = () => {
      setListening(false);
      toast.error('Microphone recognition failed. Please type the hazard description.');
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Road Hazard Reports</h1>
        <p className="mt-1 text-sm text-slate-400">
          Report fog, black ice, closures, potholes, waterlogging, or obstacles. Reports are rider-submitted
          (not independently verified) and expire automatically.
        </p>
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Form column */}
        <div className="xl:col-span-5 space-y-4">
          <div className="flex gap-2 rounded-xl border border-slate-800 bg-[#0b192c] p-1">
            <button
              type="button"
              onClick={() => setTab('tap')}
              className={`flex-1 rounded-lg py-2 text-sm font-medium cursor-pointer ${
                tab === 'tap' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Tap Report
            </button>
            <button
              type="button"
              onClick={() => setTab('voice')}
              className={`flex-1 rounded-lg py-2 text-sm font-medium cursor-pointer ${
                tab === 'voice' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Voice Report (v0.3)
            </button>
          </div>

          <Card>
            <div className="mb-4 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-300">
                Pin:{' '}
                <code className="text-cyan-300">
                  {coords ? `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}` : 'Click map'}
                </code>
              </span>
              <Button size="sm" variant="secondary" onClick={handleUseLocation}>
                <Crosshair className="h-3.5 w-3.5" />
                Use GPS
              </Button>
            </div>

            {tab === 'tap' ? (
              <div className="space-y-4">
                <div>
                  <label htmlFor="hazard-type" className="mb-1 block text-xs font-medium text-slate-300">
                    Hazard Category (from backend enum)
                  </label>
                  <select
                    id="hazard-type"
                    value={hazardType}
                    onChange={(e) => setHazardType(e.target.value as HazardType)}
                    className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                  >
                    {HAZARD_REPORT_TYPES.map((h) => (
                      <option key={h.value} value={h.value}>
                        {language === 'hi' ? `${h.labelHi} (${h.labelEn})` : h.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="hazard-severity" className="mb-1 block text-xs font-medium text-slate-300">
                    Severity (1 = minor, 2 = serious, 3 = dangerous)
                  </label>
                  <select
                    id="hazard-severity"
                    value={severity}
                    onChange={(e) => setSeverity(Number(e.target.value))}
                    className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                  >
                    <option value={1}>1 — Minor</option>
                    <option value={2}>2 — Serious</option>
                    <option value={3}>3 — Dangerous</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="hazard-note" className="mb-1 block text-xs font-medium text-slate-300">
                    Short Note (optional)
                  </label>
                  <textarea
                    id="hazard-note"
                    rows={3}
                    maxLength={280}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. aage road pe paani bhara hai"
                    className="w-full rounded-xl border border-slate-700 bg-[#07111f] p-3 text-sm text-white placeholder:text-slate-500"
                  />
                </div>

                <Button
                  className="w-full"
                  onClick={() => tapMutation.mutate()}
                  disabled={!coords || tapMutation.isPending}
                >
                  <Send className="h-4 w-4" />
                  {tapMutation.isPending ? 'Submitting…' : 'Submit Hazard Report'}
                </Button>
              </div>
            ) : !hasToken ? (
              <p className="text-xs text-amber-300">
                Voice hazard reporting requires a rider access token. Register on the Onboarding page first.
              </p>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-slate-400">
                  Step 1: Speak or type a hazard description in Hindi/English. The backend parses a suggested
                  category — nothing is saved until you explicitly confirm.
                </p>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor="voice-transcript" className="text-xs font-medium text-slate-300">
                      Transcript
                    </label>
                    <Button
                      size="sm"
                      variant={listening ? 'danger' : 'secondary'}
                      onClick={toggleListening}
                      disabled={!isSpeechRecognitionSupported()}
                    >
                      {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                      {listening ? 'Stop Mic' : isSpeechRecognitionSupported() ? 'Speak' : 'Mic Unavailable'}
                    </Button>
                  </div>
                  <textarea
                    id="voice-transcript"
                    rows={3}
                    maxLength={280}
                    value={transcript}
                    onChange={(e) => setTranscript(e.target.value)}
                    placeholder="e.g. aage road pe paani bhara hai / आगे सड़क पर बड़ा गड्ढा है"
                    className="w-full rounded-xl border border-slate-700 bg-[#07111f] p-3 text-sm text-white placeholder:text-slate-500"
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
                  <div className="space-y-3 rounded-xl border border-cyan-500/35 bg-cyan-950/20 p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-cyan-300">Suggested Category</span>
                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200">
                        Confidence: {Math.round(parsed.confidence * 100)}%
                      </span>
                    </div>
                    <p className="text-slate-200">{parsed.confirmation.text}</p>
                    <AudioPlayButton item={parsed.confirmation} compact />

                    <div>
                      <label htmlFor="confirm-category" className="mb-1 block font-medium text-slate-300">
                        Confirm or Correct Category *
                      </label>
                      <select
                        id="confirm-category"
                        value={confirmedType}
                        onChange={(e) => setConfirmedType(e.target.value as HazardType)}
                        className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                      >
                        {HAZARD_REPORT_TYPES.map((h) => (
                          <option key={h.value} value={h.value}>
                            {h.labelEn} ({h.labelHi})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="voice-severity" className="mb-1 block font-medium text-slate-300">
                        Severity
                      </label>
                      <select
                        id="voice-severity"
                        value={voiceSeverity}
                        onChange={(e) => setVoiceSeverity(Number(e.target.value))}
                        className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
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

        {/* Map + Nearby List */}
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
              title={`Active Nearby Hazards (${nearbyQuery.data?.count ?? 0})`}
              subtitle="Click anywhere on the map to search a different area"
              action={
                <select
                  aria-label="Search radius"
                  value={radiusM}
                  onChange={(e) => setRadiusM(Number(e.target.value))}
                  className="rounded-lg border border-slate-700 bg-[#07111f] px-2.5 py-1 text-xs text-white"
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
              <div className="space-y-2.5">
                {nearbyQuery.data.hazards.map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-col gap-1.5 rounded-xl border border-slate-800 bg-[#081526] p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                        <span className="font-bold capitalize text-white">
                          {h.type.replace('_', ' ')}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                          Sev {h.severity}
                        </span>
                        <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] uppercase text-cyan-300">
                          {h.source}
                        </span>
                      </div>
                      {h.note && <p className="text-slate-300">{h.note}</p>}
                    </div>
                    <div className="text-right text-[11px] text-slate-400 shrink-0">
                      <p className="font-semibold text-slate-200">{Math.round(h.distance_m)} m away</p>
                      <p>Expires {formatDateTimeIST(h.expires_at)}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                title="No active hazard reports nearby"
                description="No rider-submitted reports are currently active within this radius."
              />
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
