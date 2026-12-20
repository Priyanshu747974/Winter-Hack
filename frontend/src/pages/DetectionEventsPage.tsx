import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  EyeOff,
  ImageUp,
  Loader2,
  Radar,
  Save,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toast } from 'sonner';
import { resolveBackendAssetUrl } from '../api/client';
import { getErrorMessage } from '../api/errors';
import { detectionApi } from '../api/services/detectionApi';
import { hazardApi } from '../api/services/hazardApi';
import { voiceApi } from '../api/services/voiceApi';
import { weatherApi } from '../api/services/weatherApi';
import type { DetectionCategory } from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { LocationPicker } from '../components/common/LocationPicker';
import { AuthRequiredCard, EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { useRider } from '../context/RiderContext';
import { formatDateTimeIST } from '../utils/format';
import { isSpeechSynthesisSupported, speakWithBrowser } from '../utils/speech';

interface DetectedObject {
  label: string;
  category: DetectionCategory;
  confidence: number;
  bbox: [number, number, number, number];
}

const ANIMAL_CLASSES = new Set(['cow', 'sheep', 'horse', 'dog', 'cat', 'elephant', 'zebra', 'giraffe', 'bear']);

function mapCocoClass(cls: string, animalCount: number): DetectionCategory | null {
  if (cls === 'truck') return 'truck';
  if (cls === 'car') return 'car';
  if (cls === 'bus') return 'bus';
  if (cls === 'motorcycle' || cls === 'motorbike') return 'motorcycle';
  if (ANIMAL_CLASSES.has(cls)) return animalCount >= 2 ? 'animal_herd' : 'cattle';
  if (cls === 'bicycle' || cls === 'person' || cls === 'stop sign' || cls === 'traffic light') {
    return 'other_obstacle';
  }
  return null;
}

type CocoModel = {
  detect: (
    img: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    maxNumBoxes?: number,
    minScore?: number,
  ) => Promise<Array<{ class: string; score: number; bbox: [number, number, number, number] }>>;
};

export function DetectionEventsPage() {
  const queryClient = useQueryClient();
  const { hasToken, language, activeLocation, setActiveLocation } = useRider();

  const [mode, setMode] = useState<'camera' | 'image'>('camera');
  const [modelStatus, setModelStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [cameraOn, setCameraOn] = useState(false);
  const [autoLog, setAutoLog] = useState(false);
  const [voiceAlerts, setVoiceAlerts] = useState(true);
  const [minConfidence, setMinConfidence] = useState(0.55);
  const [detections, setDetections] = useState<DetectedObject[]>([]);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [analyzingImage, setAnalyzingImage] = useState(false);
  const [lastAlertText, setLastAlertText] = useState<string | null>(null);

  const modelRef = useRef<CocoModel | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastAutoLogRef = useRef<Record<string, number>>({});
  const lastVoiceAlertRef = useRef<Record<string, number>>({});
  const announcedNearbyIdsRef = useRef<Set<string>>(new Set());
  const imageUrlRef = useRef<string | null>(null);
  imageUrlRef.current = imageUrl;

  const weatherQuery = useQuery({
    queryKey: ['weather', 'current', activeLocation?.lat, activeLocation?.lon],
    queryFn: () => weatherApi.getCurrent({ lat: activeLocation!.lat, lon: activeLocation!.lon }),
    enabled: Boolean(activeLocation),
    staleTime: 60_000,
    refetchInterval: 60_000,
  });

  const visibilityM = weatherQuery.data?.weather.visibility_m ?? null;
  const isLowVisibility = visibilityM !== null && visibilityM < 500;
  const isDenseFog = visibilityM !== null && visibilityM < 200;

  const nearbyDetectionsQuery = useQuery({
    queryKey: ['detections', 'nearby', activeLocation?.lat, activeLocation?.lon, isLowVisibility],
    queryFn: () =>
      detectionApi.getNearby({
        lat: activeLocation!.lat,
        lon: activeLocation!.lon,
        radius_m: 1500,
        max_age_min: 30,
        low_visibility: isLowVisibility,
      }),
    enabled: Boolean(activeLocation),
    refetchInterval: 15_000,
  });

  const nearbyHazardsQuery = useQuery({
    queryKey: ['hazards', 'nearby', activeLocation?.lat, activeLocation?.lon, 2000],
    queryFn: () => hazardApi.getNearby(activeLocation!.lat, activeLocation!.lon, 2000),
    enabled: Boolean(activeLocation),
    refetchInterval: 15_000,
  });

  const listQuery = useQuery({
    queryKey: ['detections', 'list'],
    queryFn: () => detectionApi.list({ limit: 50 }),
    enabled: hasToken,
  });

  const speakAlert = useCallback(
    async (category: string, distanceM?: number | null, overrideText?: string) => {
      if (!voiceAlerts) return;
      const key = `${category}_${distanceM ? 'nearby' : 'cam'}`;
      const now = Date.now();
      if (now - (lastVoiceAlertRef.current[key] ?? 0) < 15_000) return;
      lastVoiceAlertRef.current[key] = now;

      let text = overrideText ?? '';
      try {
        const spoken = await voiceApi.getObstacleAlert({
          category,
          distance_m: distanceM ?? undefined,
          low_visibility: isLowVisibility,
          language,
        });
        text = spoken.text;
        setLastAlertText(text);
        if (spoken.audio?.url && spoken.audio.provider !== 'mock') {
          const audio = new Audio(resolveBackendAssetUrl(spoken.audio.url));
          audio.onerror = () => {
            if (isSpeechSynthesisSupported()) void speakWithBrowser(text, language);
          };
          await audio.play();
          return;
        }
      } catch {
        // fall through to browser speech if API is unreachable
      }

      if (!text) {
        text =
          language === 'hi'
            ? `सावधान! आगे ${category.replace('_', ' ')} हो सकता है।`
            : `Caution! Possible ${category.replace('_', ' ')} ahead.`;
        setLastAlertText(text);
      }
      if (isSpeechSynthesisSupported()) {
        try {
          await speakWithBrowser(text, language);
        } catch {
          // ignore autoplay restriction
        }
      }
    },
    [voiceAlerts, isLowVisibility, language],
  );

  // Alert rider automatically about newly reported nearby obstacles (crucial when fog hides them from camera!)
  useEffect(() => {
    const items = nearbyDetectionsQuery.data?.detections ?? [];
    for (const det of items) {
      if (announcedNearbyIdsRef.current.has(det.id)) continue;
      announcedNearbyIdsRef.current.add(det.id);
      const alertText = language === 'hi' ? det.warning_text_hi : det.warning_text_en;
      toast.warning(alertText);
      void speakAlert(det.category, det.distance_m, alertText);
      break; // speak one at a time
    }
  }, [nearbyDetectionsQuery.data, language, speakAlert]);

  const recordMutation = useMutation({
    mutationFn: async (det: DetectedObject) => {
      if (!activeLocation) {
        throw new Error('Select a location or enable GPS before saving a detection.');
      }
      return detectionApi.record({
        category: det.category,
        confidence: Number(det.confidence.toFixed(3)),
        lat: activeLocation.lat,
        lon: activeLocation.lon,
        detected_at: new Date().toISOString(),
        model_name: 'coco-ssd',
        model_version: '2.2',
      });
    },
    onSuccess: (_data, det) => {
      toast.success(`Logged ${det.category.replace('_', ' ')} (${Math.round(det.confidence * 100)}%)`);
      queryClient.invalidateQueries({ queryKey: ['detections'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const recordMutationRef = useRef(recordMutation);
  recordMutationRef.current = recordMutation;

  const loadModel = useCallback(async (): Promise<CocoModel | null> => {
    if (modelRef.current) return modelRef.current;
    setModelStatus('loading');
    try {
      const tf = await import('@tensorflow/tfjs');
      await tf.ready();
      const cocoSsd = await import('@tensorflow-models/coco-ssd');
      const loaded = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
      modelRef.current = loaded;
      setModelStatus('ready');
      return loaded;
    } catch {
      setModelStatus('error');
      toast.error('Could not load the on-device detector. Check your connection and try again.');
      return null;
    }
  }, []);

  const drawBoxes = useCallback((items: DetectedObject[], width: number, height: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);

    for (const det of items) {
      const [x, y, w, h] = det.bbox;
      const isHeavy = det.category === 'truck' || det.category === 'bus' || det.category === 'animal_herd';
      const stroke = isHeavy ? '#DC2626' : '#0E5A4E';

      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.max(2, width / 280);
      ctx.strokeRect(x, y, w, h);

      const label = `${det.label} ${Math.round(det.confidence * 100)}%`;
      ctx.font = `600 ${Math.max(12, Math.round(width / 46))}px Inter, system-ui, sans-serif`;
      const textW = ctx.measureText(label).width;
      const tagH = Math.max(20, Math.round(width / 30));
      const tagY = y > tagH + 4 ? y - tagH : y;

      ctx.fillStyle = stroke;
      ctx.fillRect(x, tagY, textW + 12, tagH);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, x + 6, tagY + tagH - 6);
    }
  }, []);

  const processPredictions = useCallback(
    (preds: Array<{ class: string; score: number; bbox: [number, number, number, number] }>) => {
      const animalCount = preds.filter((p) => ANIMAL_CLASSES.has(p.class) && p.score >= minConfidence).length;
      const mapped: DetectedObject[] = [];
      for (const p of preds) {
        if (p.score < minConfidence) continue;
        const cat = mapCocoClass(p.class, animalCount);
        if (!cat) continue;
        mapped.push({ label: p.class, category: cat, confidence: p.score, bbox: p.bbox });
      }
      return mapped;
    },
    [minConfidence],
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    };
  }, [stopCamera]);

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error('Camera access is not available in this browser. Try Photo Analysis instead.');
      return;
    }
    const model = await loadModel();
    if (!model) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
      if (isLowVisibility && voiceAlerts && isSpeechSynthesisSupported()) {
        const msg =
          language === 'hi'
            ? 'सावधान! दृश्यता बहुत कम है। कैमरे पर हर रुकावट नहीं दिखेगी। धीरे चलें और पास के अलर्ट पर ध्यान दें।'
            : 'Caution! Visibility is very low. Obstacles may not appear on camera. Slow down and watch nearby alerts.';
        setLastAlertText(msg);
        void speakWithBrowser(msg, language);
      }
    } catch {
      toast.error('Camera permission denied. You can upload a road photo instead.');
    }
  };

  useEffect(() => {
    if (!cameraOn || mode !== 'camera') return;
    let active = true;
    let busy = false;
    let lastTick = 0;

    const loop = async (now: number) => {
      if (!active) return;
      const video = videoRef.current;
      const model = modelRef.current;
      if (video && model && video.readyState >= 2 && !busy && now - lastTick >= 450) {
        busy = true;
        lastTick = now;
        try {
          const preds = await model.detect(video, 10, minConfidence);
          if (!active) return;
          const items = processPredictions(preds);
          setDetections(items);
          drawBoxes(items, video.videoWidth || 640, video.videoHeight || 480);

          if (items.length > 0) {
            const top = items.reduce((a, b) => (b.confidence > a.confidence ? b : a));
            void speakAlert(top.category);
          }

          if (autoLog && activeLocation) {
            const ts = Date.now();
            for (const item of items) {
              const prev = lastAutoLogRef.current[item.category] ?? 0;
              if (ts - prev >= 15_000) {
                lastAutoLogRef.current[item.category] = ts;
                recordMutationRef.current.mutate(item);
              }
            }
          }
        } catch {
          // skip single bad frame
        } finally {
          busy = false;
        }
      }
      rafRef.current = window.requestAnimationFrame(loop);
    };

    rafRef.current = window.requestAnimationFrame(loop);
    return () => {
      active = false;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [
    cameraOn,
    mode,
    minConfidence,
    autoLog,
    activeLocation,
    processPredictions,
    drawBoxes,
    speakAlert,
  ]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    const nextUrl = URL.createObjectURL(file);
    setImageUrl(nextUrl);
    setDetections([]);
    setAnalyzingImage(true);
    const model = await loadModel();
    if (!model) {
      setAnalyzingImage(false);
      return;
    }
    window.setTimeout(async () => {
      try {
        const img = imageRef.current;
        if (!img) return;
        if (!img.complete) {
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('Image failed to load'));
          });
        }
        const preds = await model.detect(img, 15, minConfidence);
        const items = processPredictions(preds);
        setDetections(items);
        drawBoxes(items, img.naturalWidth || img.width, img.naturalHeight || img.height);
        if (items.length === 0) {
          toast.info('No road obstacles detected above your confidence threshold.');
        } else {
          toast.success(`Detected ${items.length} possible obstacle(s).`);
          void speakAlert(items[0].category);
        }
      } catch {
        toast.error('Could not analyze this image.');
      } finally {
        setAnalyzingImage(false);
      }
    }, 150);
  };

  const nearbyDetections = nearbyDetectionsQuery.data?.detections ?? [];
  const nearbyHazards = nearbyHazardsQuery.data?.hazards ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Obstacle Detection &amp; Alerts</h1>
          <p className="mt-1 text-sm text-[#5A5E5B]">
            On-device camera detection paired with nearby rider alerts and spoken voice warnings.
          </p>
        </div>
        <div className="w-full sm:w-80">
          <LocationPicker
            id="det-location"
            value={activeLocation}
            onChange={setActiveLocation}
            placeholder="Search location for alerts…"
          />
        </div>
      </div>

      {/* Low Visibility Caution Banner */}
      {isLowVisibility && (
        <div className="flex items-start gap-3 rounded-lg border border-[#F4B4AE] bg-[#FEECEB] px-4 py-3 text-xs text-[#7A1B14]">
          <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-[#B42318]" />
          <div>
            <p className="font-semibold">
              {isDenseFog ? 'Dense fog / very low visibility' : 'Low visibility'} (
              {Math.round(visibilityM!)} m)
            </p>
            <p className="mt-0.5">
              Obstacles may not be visible on your camera right now. Keep voice alerts ON, slow down, and
              rely on the nearby obstacle &amp; hazard feed below reported by other riders.
            </p>
          </div>
        </div>
      )}

      {/* Last Spoken Alert */}
      {lastAlertText && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#F3CE85] bg-[#FEF3DD] px-4 py-2.5 text-xs text-[#704000]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#B46900]" />
            <span>
              <strong>Latest alert:</strong> {lastAlertText}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLastAlertText(null)}
            className="text-[11px] font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex items-start gap-2.5 rounded-lg border border-[#C6DDD8] bg-[#EFF6F4] px-4 py-3 text-xs text-[#2B433E]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0E5A4E]" />
        <p>
          Camera processing stays inside your browser — <strong>no photos or video leave your device</strong>.
          Only anonymous obstacle metadata is shared so other riders in low visibility get warned early.
        </p>
      </div>

      {/* Nearby Obstacles & Hazards (ALWAYS shown, even before signing in or when camera sees nothing!) */}
      {activeLocation && (nearbyDetections.length > 0 || nearbyHazards.length > 0) && (
        <Card className="border-[#F3CE85] bg-[#FEF3DD]/60">
          <CardHeader
            title={`Nearby Alerts (${nearbyDetections.length + nearbyHazards.length})`}
            subtitle={`Active reports within 2 km of ${activeLocation.name} — alerts you even if hidden by fog`}
          />
          <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
            {nearbyDetections.map((nd) => (
              <div
                key={nd.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-[#F3CE85] bg-white p-3"
              >
                <div>
                  <p className="font-semibold capitalize text-[#704000]">
                    {nd.category.replace('_', ' ')} ({Math.round(nd.confidence * 100)}%)
                  </p>
                  <p className="mt-0.5 text-[#3F4441]">
                    {language === 'hi' ? nd.warning_text_hi : nd.warning_text_en}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[11px] font-semibold text-[#704000]">
                  {Math.round(nd.distance_m)} m
                </span>
              </div>
            ))}
            {nearbyHazards.map((hz) => (
              <div
                key={hz.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-[#F4B4AE] bg-white p-3"
              >
                <div>
                  <p className="font-semibold capitalize text-[#A61B11]">
                    Hazard: {hz.type.replace('_', ' ')} (Sev {hz.severity})
                  </p>
                  {hz.note && <p className="mt-0.5 text-[#3F4441]">{hz.note}</p>}
                </div>
                <span className="shrink-0 font-mono text-[11px] font-semibold text-[#A61B11]">
                  {Math.round(hz.distance_m)} m
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {!hasToken ? (
        <AuthRequiredCard />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-[#DDDAD0] bg-[#F4F3EF] p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('camera');
                    setDetections([]);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    mode === 'camera' ? 'bg-white text-[#171918] shadow-xs' : 'text-[#5A5E5B]'
                  }`}
                >
                  Live Camera
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setMode('image');
                    setDetections([]);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    mode === 'image' ? 'bg-white text-[#171918] shadow-xs' : 'text-[#5A5E5B]'
                  }`}
                >
                  Analyze Photo
                </button>
              </div>

              <div className="flex items-center gap-3 text-xs text-[#3F4441]">
                <label htmlFor="min-conf" className="whitespace-nowrap">
                  Min: <strong>{Math.round(minConfidence * 100)}%</strong>
                </label>
                <input
                  id="min-conf"
                  type="range"
                  min={0.5}
                  max={0.95}
                  step={0.05}
                  value={minConfidence}
                  onChange={(e) => setMinConfidence(Number(e.target.value))}
                  className="w-24 accent-[#0E5A4E]"
                />
              </div>
            </div>

            <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-[#DDDAD0] bg-[#141817]">
              {mode === 'camera' ? (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className={`h-full w-full object-contain ${cameraOn ? 'block' : 'hidden'}`}
                  />
                  {!cameraOn && (
                    <div className="px-6 text-center text-xs text-[#B5BBB7]">
                      <Camera className="mx-auto mb-2 h-8 w-8 text-[#7D8580]" />
                      <p>Start the camera to detect vehicles, cattle, and obstacles with spoken alerts.</p>
                    </div>
                  )}
                </>
              ) : imageUrl ? (
                <img
                  ref={imageRef}
                  src={imageUrl}
                  alt="Uploaded road scene for obstacle detection"
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="px-6 text-center text-xs text-[#B5BBB7]">
                  <ImageUp className="mx-auto mb-2 h-8 w-8 text-[#7D8580]" />
                  <p>Upload any road photo to detect obstacles and trigger a voice alert test.</p>
                </div>
              )}
              <canvas
                ref={canvasRef}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              />
              {(modelStatus === 'loading' || analyzingImage) && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#141817]/75 text-xs text-white">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <span>{modelStatus === 'loading' ? 'Loading detector model…' : 'Analyzing image…'}</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                {mode === 'camera' ? (
                  <Button
                    variant={cameraOn ? 'danger' : 'primary'}
                    onClick={cameraOn ? stopCamera : startCamera}
                    disabled={modelStatus === 'loading'}
                  >
                    {cameraOn ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                    {cameraOn ? 'Stop Camera' : 'Start Camera'}
                  </Button>
                ) : (
                  <label className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0E5A4E] px-4 text-sm font-medium text-white hover:bg-[#0A463D] cursor-pointer">
                    <ImageUp className="h-4 w-4" />
                    Choose Road Photo
                    <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                  </label>
                )}

                <Button
                  size="sm"
                  variant={voiceAlerts ? 'secondary' : 'ghost'}
                  onClick={() => setVoiceAlerts((v) => !v)}
                >
                  {voiceAlerts ? (
                    <Volume2 className="h-3.5 w-3.5 text-[#0E5A4E]" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                  Voice Alerts: {voiceAlerts ? 'ON' : 'OFF'}
                </Button>

                {mode === 'camera' && (
                  <label className="flex items-center gap-2 text-xs text-[#3F4441] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoLog}
                      onChange={(e) => setAutoLog(e.target.checked)}
                      className="h-4 w-4 accent-[#0E5A4E]"
                    />
                    Auto-share nearby
                  </label>
                )}
              </div>
              {modelStatus === 'ready' && (
                <span className="text-[11px] font-medium text-[#157347]">Model ready</span>
              )}
            </div>

            {detections.length > 0 && (
              <div className="space-y-2 border-t border-[#ECEAE3] pt-4">
                <p className="text-xs font-semibold text-[#171918]">
                  Current Frame ({detections.length} detected)
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {detections.map((d, i) => (
                    <div
                      key={`${d.label}-${i}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#DDDAD0] bg-[#FAF9F6] px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold capitalize text-[#171918]">
                          {d.label} → {d.category.replace('_', ' ')}
                        </p>
                        <p className="text-[11px] text-[#5A5E5B]">
                          Confidence: {Math.round(d.confidence * 100)}%
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={recordMutation.isPending || !activeLocation}
                        onClick={() => recordMutation.mutate(d)}
                      >
                        <Save className="h-3.5 w-3.5" /> Share
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader
              title={`Your Saved Detections (${listQuery.data?.length ?? 0})`}
              subtitle="Logged obstacles help warn riders behind you in low visibility"
            />
            {listQuery.isLoading ? (
              <LoadingState label="Loading saved detections..." />
            ) : listQuery.isError ? (
              <ErrorBanner error={listQuery.error} onRetry={() => listQuery.refetch()} />
            ) : !listQuery.data || listQuery.data.length === 0 ? (
              <EmptyState
                title="No detections logged yet"
                description="Run Live Camera or Analyze Photo and share detected obstacles to warn nearby riders."
              />
            ) : (
              <div className="max-h-[520px] space-y-2 overflow-y-auto pr-1 text-xs">
                {listQuery.data.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3"
                  >
                    <div>
                      <p className="flex items-center gap-1.5 font-semibold capitalize text-[#171918]">
                        <Radar className="h-3.5 w-3.5 text-[#0E5A4E]" />
                        {d.category.replace('_', ' ')}
                        <span className="font-mono text-[11px] font-medium text-[#5A5E5B]">
                          {Math.round(d.confidence * 100)}%
                        </span>
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#5A5E5B]">
                        {d.lat.toFixed(4)}, {d.lon.toFixed(4)}
                      </p>
                    </div>
                    <p className="shrink-0 text-right text-[11px] text-[#5A5E5B]">
                      {formatDateTimeIST(d.detected_at)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
