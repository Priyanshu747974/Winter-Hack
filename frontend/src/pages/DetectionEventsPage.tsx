import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, Radar, Send } from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { detectionApi } from '../api/services/detectionApi';
import type { DetectionCategory } from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { AuthRequiredCard, EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { DETECTION_CATEGORIES } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { formatDateTimeIST } from '../utils/format';

export function DetectionEventsPage() {
  const queryClient = useQueryClient();
  const { hasToken, language } = useRider();

  const [category, setCategory] = useState<DetectionCategory>('truck');
  const [confidence, setConfidence] = useState(0.8);
  const [lat, setLat] = useState('28.6280');
  const [lon, setLon] = useState('77.3649');
  const [modelName, setModelName] = useState('');

  const listQuery = useQuery({
    queryKey: ['detections', 'list'],
    queryFn: () => detectionApi.list({ limit: 50 }),
    enabled: hasToken,
  });

  const recordMutation = useMutation({
    mutationFn: () =>
      detectionApi.record({
        category,
        confidence,
        lat: Number(lat),
        lon: Number(lon),
        detected_at: new Date().toISOString(),
        model_name: modelName.trim() || null,
      }),
    onSuccess: () => {
      toast.success('Detection event metadata recorded (as possible_obstacle).');
      queryClient.invalidateQueries({ queryKey: ['detections'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Object Detection Events</h1>
        <p className="mt-1 text-sm text-slate-400">
          Integration-ready interface for metadata-only events via{' '}
          <code className="text-cyan-300">POST /api/v1/detection-events</code>.
        </p>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-slate-700 bg-[#0b192c] p-4 text-xs text-slate-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
        <p>
          <strong>Manual / integration-ready interface only:</strong> This web frontend does not run camera or
          automatic accident detection. The backend strictly accepts structured metadata only (images and video
          fields are rejected) and stores events as <em>possible obstacles</em>, not confirmed hazards.
        </p>
      </div>

      {!hasToken ? (
        <AuthRequiredCard />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader
              title="Submit Metadata Event"
              subtitle="Backend enum categories only (min confidence 0.5 default)"
            />
            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="det-cat" className="mb-1 block font-medium text-slate-300">
                  Category
                </label>
                <select
                  id="det-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as DetectionCategory)}
                  className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                >
                  {DETECTION_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {language === 'hi' ? `${c.labelHi} (${c.labelEn})` : c.labelEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="det-conf" className="mb-1 block font-medium text-slate-300">
                  Confidence ({Math.round(confidence * 100)}%)
                </label>
                <input
                  id="det-conf"
                  type="range"
                  min={0.5}
                  max={1}
                  step={0.05}
                  value={confidence}
                  onChange={(e) => setConfidence(Number(e.target.value))}
                  className="w-full accent-cyan-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="det-lat" className="mb-1 block font-medium text-slate-300">
                    Latitude
                  </label>
                  <input
                    id="det-lat"
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                  />
                </div>
                <div>
                  <label htmlFor="det-lon" className="mb-1 block font-medium text-slate-300">
                    Longitude
                  </label>
                  <input
                    id="det-lon"
                    value={lon}
                    onChange={(e) => setLon(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="det-model" className="mb-1 block font-medium text-slate-300">
                  Model Name (optional)
                </label>
                <input
                  id="det-model"
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="e.g. yolov8n"
                  className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                />
              </div>
              <Button
                className="w-full"
                onClick={() => recordMutation.mutate()}
                disabled={recordMutation.isPending}
              >
                <Send className="h-4 w-4" />
                Record Detection Metadata
              </Button>
            </div>
          </Card>

          <Card className="lg:col-span-7">
            <CardHeader title={`Recorded Events (${listQuery.data?.length ?? 0})`} />
            {listQuery.isLoading ? (
              <LoadingState label="Loading detection events..." />
            ) : listQuery.isError ? (
              <ErrorBanner error={listQuery.error} onRetry={() => listQuery.refetch()} />
            ) : !listQuery.data || listQuery.data.length === 0 ? (
              <EmptyState
                title="No detection events yet"
                description="Events submitted by an on-device detector or this integration form will appear here."
              />
            ) : (
              <div className="space-y-2.5 text-xs">
                {listQuery.data.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-col gap-1 rounded-xl border border-slate-800 bg-[#081526] p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="flex items-center gap-2 font-semibold capitalize text-white">
                        <Radar className="h-3.5 w-3.5 text-cyan-400" />
                        {d.category.replace('_', ' ')} ({Math.round(d.confidence * 100)}%)
                      </p>
                      <p className="text-slate-400">
                        {d.lat.toFixed(5)}, {d.lon.toFixed(5)}
                        {d.model_name ? ` • ${d.model_name}` : ''}
                      </p>
                    </div>
                    <div className="text-right text-[11px] text-slate-400">
                      <p className="uppercase text-cyan-300">{d.assessment}</p>
                      <p>{formatDateTimeIST(d.detected_at)}</p>
                    </div>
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
