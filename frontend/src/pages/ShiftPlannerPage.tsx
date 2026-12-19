import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CalendarClock, CheckCircle2, Play, Square } from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { riderApi } from '../api/services/riderApi';
import { shiftApi } from '../api/services/shiftApi';
import { Button, Card, CardHeader } from '../components/common/Card';
import { LocationPicker } from '../components/common/LocationPicker';
import { RiskBadge } from '../components/common/RiskBadge';
import { EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { RISK_COLORS } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { formatDateTimeIST, formatHourShortIST, formatTimeIST } from '../utils/format';

export function ShiftPlannerPage() {
  const queryClient = useQueryClient();
  const { rider, riderId, language, activeLocation, setActiveLocation, t } = useRider();
  const ridingSpeed = rider?.riding_speed_kmh ?? 30;
  const [shiftDate, setShiftDate] = useState('');

  const planQuery = useQuery({
    queryKey: ['shift', 'plan', activeLocation?.lat, activeLocation?.lon, shiftDate, ridingSpeed],
    queryFn: () =>
      shiftApi.getPlan({
        lat: activeLocation!.lat,
        lon: activeLocation!.lon,
        date: shiftDate || undefined,
        riding_speed_kmh: ridingSpeed,
      }),
    enabled: Boolean(activeLocation),
  });

  const logsQuery = useQuery({
    queryKey: ['rider', 'shift-logs', riderId],
    queryFn: () => riderApi.getRiderShiftLogs(riderId!),
    enabled: Boolean(riderId),
  });

  const startLogMutation = useMutation({
    mutationFn: () => {
      if (!activeLocation) throw new Error('Pick a location first.');
      return shiftApi.startLog({
        rider_id: riderId!,
        zone_id: activeLocation.zoneId || null,
        lat: activeLocation.lat,
        lon: activeLocation.lon,
        location_name: activeLocation.name,
      });
    },
    onSuccess: () => {
      toast.success('Shift log started.');
      queryClient.invalidateQueries({ queryKey: ['rider', 'shift-logs', riderId] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const endLogMutation = useMutation({
    mutationFn: (logId: string) => shiftApi.endLog(logId),
    onSuccess: () => {
      toast.success('Shift log ended.');
      queryClient.invalidateQueries({ queryKey: ['rider', 'shift-logs', riderId] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const chartData =
    planQuery.data?.hours.map((h) => ({
      hour: formatHourShortIST(h.valid_hour),
      score: h.ride_risk,
      level: h.level,
      dominant: h.dominant,
    })) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Night Shift Planner</h1>
          <p className="mt-1 text-sm text-[#5A5E5B]">
            6 PM to 8 AM risk timeline for any city or route area in India.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-72">
            <LocationPicker id="shift-location" value={activeLocation} onChange={setActiveLocation} />
          </div>
          <input
            type="date"
            aria-label="Shift start date"
            value={shiftDate}
            onChange={(e) => setShiftDate(e.target.value)}
            className="min-h-[40px] rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm text-[#171918]"
          />
        </div>
      </div>

      {!activeLocation ? (
        <Card className="py-10 text-center">
          <p className="text-sm font-semibold text-[#171918]">Choose a location to plan tonight&apos;s shift</p>
          <p className="mt-1 text-xs text-[#5A5E5B]">Search anywhere in India or pick a quick city below.</p>
          <div className="mx-auto mt-4 max-w-md">
            <LocationPicker id="shift-empty" value={null} onChange={setActiveLocation} showPresets />
          </div>
        </Card>
      ) : planQuery.isLoading ? (
        <LoadingState label="Generating shift plan..." />
      ) : planQuery.isError ? (
        <ErrorBanner error={planQuery.error} onRetry={() => planQuery.refetch()} />
      ) : planQuery.data ? (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="border-[#B2DFC5] bg-[#E7F5ED]">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#14653A]">
                <CheckCircle2 className="h-4 w-4" /> Best Window
              </div>
              {planQuery.data.best_window ? (
                <>
                  <p className="mt-2 text-xl font-bold text-[#171918]">
                    {formatTimeIST(planQuery.data.best_window.start)} –{' '}
                    {formatTimeIST(planQuery.data.best_window.end)}
                  </p>
                  <p className="mt-1 text-xs text-[#14653A]">
                    {planQuery.data.best_window.hours} hour(s) • {planQuery.data.best_window.label}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-sm text-[#925400]">No safe continuous window tonight.</p>
              )}
            </Card>

            <Card className="border-[#F4B4AE] bg-[#FEECEB]">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#A61B11]">
                <AlertTriangle className="h-4 w-4" /> Avoid Windows
              </div>
              {planQuery.data.avoid.length > 0 ? (
                <ul className="mt-2 space-y-1.5 text-xs text-[#7A1B14]">
                  {planQuery.data.avoid.map((w, idx) => (
                    <li key={idx} className="rounded-md bg-white/70 px-2.5 py-1.5">
                      <strong>
                        {formatTimeIST(w.start)} – {formatTimeIST(w.end)}
                      </strong>{' '}
                      • {w.label}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-[#14653A]">No high-risk avoid windows tonight.</p>
              )}
            </Card>

            <Card>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#0E5A4E]">
                <CalendarClock className="h-4 w-4" /> Summary
              </div>
              <p className="mt-2 text-sm text-[#171918]">{planQuery.data.summary}</p>
              <p className="mt-2 text-[11px] text-[#5A5E5B]">
                {planQuery.data.shift_date} • {activeLocation.name}
              </p>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="Hourly Risk Timeline (6 PM → 8 AM)"
              subtitle="Green (0–34 low), Amber (35–69 moderate), Red (70–100 high)"
            />
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E2D9" />
                  <XAxis dataKey="hour" stroke="#78716C" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} stroke="#78716C" tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#DDDAD0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="score" name="Ride Risk" radius={[4, 4, 0, 0]}>
                    {chartData.map((entry, idx) => (
                      <Cell key={idx} fill={RISK_COLORS[entry.level]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {planQuery.data.dangerous_hours.length > 0 && (
            <Card>
              <CardHeader title="High-Risk Hours" subtitle="Avoid riding during these hours if possible" />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {planQuery.data.dangerous_hours.map((dh, idx) => (
                  <div key={idx} className="rounded-lg border border-[#F4B4AE] bg-[#FEECEB] p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#7A1B14]">{formatTimeIST(dh.hour)}</span>
                      <RiskBadge level="red" score={dh.ride_risk} lang={language} />
                    </div>
                    <p className="mt-1 text-[#7A1B14]">
                      Main hazard: <strong className="uppercase">{dh.dominant}</strong>
                    </p>
                    {dh.reasons[0] && <p className="mt-1 text-[#912018]">{dh.reasons[0]}</p>}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      ) : null}

      {/* Shift Logs */}
      <Card>
        <CardHeader
          title="Shift Logs"
          subtitle="Record worst weather and risk conditions during a shift."
          action={
            riderId && activeLocation ? (
              <Button
                size="sm"
                onClick={() => startLogMutation.mutate()}
                disabled={startLogMutation.isPending}
              >
                <Play className="h-3.5 w-3.5" />
                Start Log ({activeLocation.name})
              </Button>
            ) : undefined
          }
        />
        {!riderId ? (
          <EmptyState
            title="Create a profile to save shift logs"
            description="Your shift history is tied to your rider profile."
          />
        ) : logsQuery.isLoading ? (
          <LoadingState label={t.common.loading} />
        ) : !logsQuery.data || logsQuery.data.length === 0 ? (
          <EmptyState
            title="No shift logs yet"
            description="Choose a city above and tap Start Log when beginning your shift."
          />
        ) : (
          <div className="space-y-2.5">
            {logsQuery.data.map((log) => (
              <div
                key={log.id}
                className="flex flex-col gap-2 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#171918]">
                      {log.location_name || log.zone_id || 'Shift location'}
                    </span>
                    {log.worst_level ? (
                      <RiskBadge level={log.worst_level} score={log.worst_ride_risk} lang={language} />
                    ) : (
                      <span className="rounded-full bg-[#EFF6F4] px-2 py-0.5 text-[10px] font-medium text-[#0E5A4E]">
                        In progress
                      </span>
                    )}
                  </div>
                  <p className="text-[#5A5E5B]">
                    Started: {formatDateTimeIST(log.started_at)}
                    {log.ended_at ? ` • Ended: ${formatDateTimeIST(log.ended_at)}` : ''}
                  </p>
                </div>
                {!log.ended_at && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => endLogMutation.mutate(log.id)}
                    disabled={endLogMutation.isPending}
                  >
                    <Square className="h-3.5 w-3.5" />
                    End Log
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
