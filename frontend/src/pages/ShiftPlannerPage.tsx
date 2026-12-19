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
import { CalendarClock, CheckCircle2, Play, Square, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { riderApi } from '../api/services/riderApi';
import { shiftApi } from '../api/services/shiftApi';
import { Button, Card, CardHeader } from '../components/common/Card';
import { RiskBadge } from '../components/common/RiskBadge';
import { EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { ZoneSelector } from '../components/common/ZoneSelector';
import { RISK_COLORS } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { formatDateTimeIST, formatHourShortIST, formatTimeIST } from '../utils/format';

export function ShiftPlannerPage() {
  const queryClient = useQueryClient();
  const { rider, riderId, language, selectedZoneId, setSelectedZoneId, t } = useRider();
  const activeZone = selectedZoneId || rider?.home_zone_id || '';
  const ridingSpeed = rider?.riding_speed_kmh ?? 30;
  const [shiftDate, setShiftDate] = useState('');

  const planQuery = useQuery({
    queryKey: ['shift', 'plan', activeZone, shiftDate, ridingSpeed],
    queryFn: () =>
      shiftApi.getPlan({
        zone: activeZone,
        date: shiftDate || undefined,
        riding_speed_kmh: ridingSpeed,
      }),
    enabled: Boolean(activeZone),
  });

  const logsQuery = useQuery({
    queryKey: ['rider', 'shift-logs', riderId],
    queryFn: () => riderApi.getRiderShiftLogs(riderId!),
    enabled: Boolean(riderId),
  });

  const startLogMutation = useMutation({
    mutationFn: () => shiftApi.startLog({ rider_id: riderId!, zone_id: activeZone }),
    onSuccess: () => {
      toast.success('Shift log started (separate from safety check-in session).');
      queryClient.invalidateQueries({ queryKey: ['rider', 'shift-logs', riderId] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const endLogMutation = useMutation({
    mutationFn: (logId: string) => shiftApi.endLog(logId),
    onSuccess: () => {
      toast.success('Shift log ended with proof-of-conditions summary.');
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Night Shift Planner</h1>
          <p className="mt-1 text-sm text-slate-400">
            6 PM to 8 AM hourly risk timeline, safest continuous window, avoid windows, and proof-of-conditions
            shift logs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:w-64">
            <ZoneSelector value={activeZone} onChange={setSelectedZoneId} id="shift-zone" />
          </div>
          <input
            type="date"
            aria-label="Shift start date"
            value={shiftDate}
            onChange={(e) => setShiftDate(e.target.value)}
            className="min-h-[40px] rounded-xl border border-slate-700 bg-[#0b192c] px-3 text-sm text-slate-100"
          />
        </div>
      </div>

      {!activeZone ? (
        <EmptyState
          title="Select a zone to generate tonight's shift plan"
          description="Pick a zone above to compute the safest continuous shift window from 6 PM to 8 AM."
        />
      ) : planQuery.isLoading ? (
        <LoadingState label="Generating shift plan..." />
      ) : planQuery.isError ? (
        <ErrorBanner error={planQuery.error} onRetry={() => planQuery.refetch()} />
      ) : planQuery.data ? (
        <>
          {/* Summary */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="border-emerald-500/30 bg-emerald-950/15">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                Best Window
              </div>
              {planQuery.data.best_window ? (
                <>
                  <p className="mt-2 text-xl font-bold text-white">
                    {formatTimeIST(planQuery.data.best_window.start)} –{' '}
                    {formatTimeIST(planQuery.data.best_window.end)}
                  </p>
                  <p className="mt-1 text-xs text-emerald-200/80">
                    {planQuery.data.best_window.hours} hour(s) • {planQuery.data.best_window.label}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-sm text-amber-300">No safe continuous window found tonight.</p>
              )}
            </Card>

            <Card className="border-red-500/30 bg-red-950/15">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-red-400">
                <AlertTriangle className="h-4 w-4" />
                Avoid Windows
              </div>
              {planQuery.data.avoid.length > 0 ? (
                <ul className="mt-2 space-y-1.5 text-xs text-red-100">
                  {planQuery.data.avoid.map((w, idx) => (
                    <li key={idx} className="rounded-lg bg-red-950/50 px-2.5 py-1.5">
                      <strong>
                        {formatTimeIST(w.start)} – {formatTimeIST(w.end)}
                      </strong>{' '}
                      • {w.label}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-emerald-300">No red-level avoid windows tonight.</p>
              )}
            </Card>

            <Card>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-cyan-400">
                <CalendarClock className="h-4 w-4" />
                Plan Summary
              </div>
              <p className="mt-2 text-sm text-slate-200">{planQuery.data.summary}</p>
              <p className="mt-2 text-[11px] text-slate-400">
                Shift date: {planQuery.data.shift_date} • {planQuery.data.location.name}
              </p>
            </Card>
          </div>

          {/* Bar Chart */}
          <Card>
            <CardHeader
              title="Hourly Risk Timeline (6 PM → 8 AM)"
              subtitle="Coloured by backend risk level: green (0–34), amber (35–69), red (70–100)"
            />
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="hour" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} stroke="#94a3b8" tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0b192c',
                      borderColor: '#1d3659',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="score" name="Ride Risk" radius={[6, 6, 0, 0]}>
                    {chartData.map((entry, idx) => (
                      <Cell key={idx} fill={RISK_COLORS[entry.level]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {/* Dangerous hours breakdown */}
          {planQuery.data.dangerous_hours.length > 0 && (
            <Card>
              <CardHeader title="Dangerous Hours Breakdown" subtitle="Red-level hours returned by the backend" />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {planQuery.data.dangerous_hours.map((dh, idx) => (
                  <div key={idx} className="rounded-xl border border-red-500/30 bg-[#1a0d16] p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{formatTimeIST(dh.hour)}</span>
                      <RiskBadge level="red" score={dh.ride_risk} lang={language} />
                    </div>
                    <p className="mt-1 text-red-200">
                      Main hazard: <strong className="uppercase">{dh.dominant}</strong>
                    </p>
                    {dh.reasons[0] && <p className="mt-1 text-red-100/75">{dh.reasons[0]}</p>}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      ) : null}

      {/* Shift Logs (Proof of Conditions) */}
      <Card>
        <CardHeader
          title="Shift Logs (Proof of Conditions)"
          subtitle="Separate from Safety Sessions: records worst weather conditions during your shift via POST /api/v1/shift/logs."
          action={
            riderId && activeZone ? (
              <Button
                size="sm"
                onClick={() => startLogMutation.mutate()}
                disabled={startLogMutation.isPending}
              >
                <Play className="h-3.5 w-3.5" />
                Start Shift Log
              </Button>
            ) : undefined
          }
        />
        {!riderId ? (
          <EmptyState
            title="Register to track shift logs"
            description="Create a rider profile first to record proof-of-conditions shift logs."
          />
        ) : logsQuery.isLoading ? (
          <LoadingState label={t.common.loading} />
        ) : !logsQuery.data || logsQuery.data.length === 0 ? (
          <EmptyState
            title="No shift logs yet"
            description="Select a zone and click 'Start Shift Log' when beginning your shift."
          />
        ) : (
          <div className="space-y-3">
            {logsQuery.data.map((log) => (
              <div
                key={log.id}
                className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#081526] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">{log.zone_id}</span>
                    {log.worst_level ? (
                      <RiskBadge level={log.worst_level} score={log.worst_ride_risk} lang={language} />
                    ) : (
                      <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-medium text-cyan-300">
                        In progress
                      </span>
                    )}
                  </div>
                  <p className="text-slate-400">
                    Started: {formatDateTimeIST(log.started_at)}
                    {log.ended_at ? ` • Ended: ${formatDateTimeIST(log.ended_at)}` : ''}
                  </p>
                  {log.conditions?.hours_recorded !== undefined && (
                    <p className="text-slate-400">
                      Hours recorded: {log.conditions.hours_recorded}
                      {log.conditions.note ? ` (${log.conditions.note})` : ''}
                    </p>
                  )}
                </div>
                {!log.ended_at && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => endLogMutation.mutate(log.id)}
                    disabled={endLogMutation.isPending}
                  >
                    <Square className="h-3.5 w-3.5" />
                    End Shift Log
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
