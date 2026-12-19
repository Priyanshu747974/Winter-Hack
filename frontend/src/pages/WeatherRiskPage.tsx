import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CloudRain,
  Droplets,
  Eye,
  Info,
  Scale,
  Thermometer,
  Wind,
} from 'lucide-react';
import { riskApi } from '../api/services/riskApi';
import { weatherApi } from '../api/services/weatherApi';
import { Card, CardHeader } from '../components/common/Card';
import { RiskBadge } from '../components/common/RiskBadge';
import { EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { ZoneSelector } from '../components/common/ZoneSelector';
import { HazardBars } from '../components/risk/HazardBars';
import { HAZARD_META } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { formatHourShortIST, formatNumber } from '../utils/format';

export function WeatherRiskPage() {
  const { rider, language, selectedZoneId, setSelectedZoneId, t } = useRider();
  const activeZone = selectedZoneId || rider?.home_zone_id || '';
  const ridingSpeed = rider?.riding_speed_kmh ?? 30;
  const [hoursCount, setHoursCount] = useState(24);
  const [compareA, setCompareA] = useState('noida');
  const [compareB, setCompareB] = useState('shimla');

  const currentWeather = useQuery({
    queryKey: ['weather', 'current', activeZone],
    queryFn: () => weatherApi.getCurrent({ zone: activeZone }),
    enabled: Boolean(activeZone),
  });

  const hourlyWeather = useQuery({
    queryKey: ['weather', 'hourly', activeZone, hoursCount],
    queryFn: () => weatherApi.getHourly({ zone: activeZone, hours: hoursCount }),
    enabled: Boolean(activeZone),
  });

  const currentRisk = useQuery({
    queryKey: ['risk', 'current', activeZone, ridingSpeed],
    queryFn: () => riskApi.getCurrent({ zone: activeZone, riding_speed_kmh: ridingSpeed }),
    enabled: Boolean(activeZone),
  });

  const hourlyRisk = useQuery({
    queryKey: ['risk', 'hourly', activeZone, hoursCount, ridingSpeed],
    queryFn: () => riskApi.getHourly({ zone: activeZone, hours: hoursCount, riding_speed_kmh: ridingSpeed }),
    enabled: Boolean(activeZone),
  });

  const explainRisk = useQuery({
    queryKey: ['risk', 'explain', activeZone, ridingSpeed],
    queryFn: () => riskApi.getExplain({ zone: activeZone, riding_speed_kmh: ridingSpeed }),
    enabled: Boolean(activeZone),
  });

  const compareQuery = useQuery({
    queryKey: ['risk', 'compare', compareA, compareB, ridingSpeed],
    queryFn: () => riskApi.compare([compareA, compareB], ridingSpeed),
    enabled: Boolean(compareA && compareB),
  });

  const methodologyQuery = useQuery({
    queryKey: ['risk', 'methodology'],
    queryFn: riskApi.getMethodology,
    staleTime: 10 * 60_000,
  });

  const chartData =
    hourlyRisk.data?.hours.map((h) => ({
      time: formatHourShortIST(h.valid_hour),
      ride_risk: h.ride_risk,
      fog: h.scores.fog,
      chill: h.scores.chill,
      ice: h.scores.ice,
      snow: h.scores.snow,
      air: h.scores.air,
    })) ?? [];

  const wxChartData =
    hourlyWeather.data?.hours.map((w) => ({
      time: formatHourShortIST(w.time),
      temp_c: w.temp_c,
      pm25: w.pm25,
      visibility_km: w.visibility_m !== null ? Number((w.visibility_m / 1000).toFixed(2)) : null,
    })) ?? [];

  const cw = currentWeather.data?.weather;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Weather &amp; Risk Details</h1>
          <p className="mt-1 text-sm text-slate-400">
            Live Open-Meteo environmental conditions, hourly risk trends, explanations, and methodology.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:w-64">
            <ZoneSelector value={activeZone} onChange={setSelectedZoneId} id="weather-zone" />
          </div>
          <select
            aria-label="Forecast hours"
            value={hoursCount}
            onChange={(e) => setHoursCount(Number(e.target.value))}
            className="min-h-[40px] rounded-xl border border-slate-700 bg-[#0b192c] px-3 text-sm text-slate-100"
          >
            <option value={12}>12 hours</option>
            <option value={24}>24 hours</option>
            <option value={48}>48 hours</option>
          </select>
        </div>
      </div>

      {!activeZone ? (
        <EmptyState
          title="Select a zone to inspect weather & risk"
          description="Choose a zone above to load current readings, hourly risk charts, and explanations."
        />
      ) : (
        <>
          {(currentRisk.isError || currentWeather.isError || hourlyRisk.isError) && (
            <ErrorBanner
              error={currentRisk.error || currentWeather.error || hourlyRisk.error}
              onRetry={() => {
                currentRisk.refetch();
                currentWeather.refetch();
                hourlyRisk.refetch();
                hourlyWeather.refetch();
                explainRisk.refetch();
              }}
            />
          )}

          {/* Current Weather Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {[
              {
                label: 'Temperature',
                icon: Thermometer,
                val: cw?.temp_c !== null && cw?.temp_c !== undefined ? `${cw.temp_c.toFixed(1)} °C` : t.common.unavailable,
              },
              {
                label: 'Feels Like (Riding)',
                icon: Thermometer,
                val:
                  currentRisk.data?.risk.feels_like_riding_c !== null &&
                  currentRisk.data?.risk.feels_like_riding_c !== undefined
                    ? `${currentRisk.data.risk.feels_like_riding_c.toFixed(1)} °C`
                    : '—',
              },
              {
                label: 'Visibility',
                icon: Eye,
                val: cw?.visibility_m !== null && cw?.visibility_m !== undefined ? `${Math.round(cw.visibility_m)} m` : '—',
              },
              {
                label: 'Wind Speed',
                icon: Wind,
                val: formatNumber(cw?.wind_kmh, 1, 'km/h'),
              },
              {
                label: 'Humidity',
                icon: Droplets,
                val: cw?.humidity_pct !== null && cw?.humidity_pct !== undefined ? `${Math.round(cw.humidity_pct)}%` : '—',
              },
              {
                label: 'PM2.5 / Rain 6h',
                icon: CloudRain,
                val: `${formatNumber(cw?.pm25, 0)} / ${formatNumber(cw?.rain_6h_mm, 1, 'mm')}`,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.label} className="p-4">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <Icon className="h-3.5 w-3.5 text-cyan-400" />
                    <span>{item.label}</span>
                  </div>
                  <p className="mt-2 text-lg font-bold tabular-nums text-white">{item.val}</p>
                </Card>
              );
            })}
          </div>

          {/* Hourly Risk Trend Chart */}
          <Card>
            <CardHeader
              title="Hourly Ride Risk Forecast"
              subtitle={`Next ${hoursCount} hours • Riding speed ${ridingSpeed} km/h`}
              action={
                currentRisk.data && (
                  <RiskBadge
                    level={currentRisk.data.risk.level}
                    score={currentRisk.data.risk.ride_risk}
                    lang={language}
                    size="md"
                  />
                )
              }
            />
            {hourlyRisk.isLoading ? (
              <LoadingState label="Loading hourly risk chart..." />
            ) : chartData.length === 0 ? (
              <EmptyState title={t.common.unavailable} description="No hourly risk data returned." />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="riskFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="time" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} stroke="#94a3b8" tick={{ fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0b192c',
                        borderColor: '#1d3659',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="ride_risk"
                      name="Overall Ride Risk"
                      stroke="#22d3ee"
                      strokeWidth={2.5}
                      fill="url(#riskFill)"
                    />
                    <Line type="monotone" dataKey="fog" name="Fog" stroke="#a78bfa" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="chill" name="Chill" stroke="#38bdf8" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="ice" name="Ice" stroke="#60a5fa" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="air" name="Air (PM2.5)" stroke="#f59e0b" strokeWidth={1.5} dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {/* Weather Trend + Explanation */}
          <div className="grid gap-5 lg:grid-cols-12">
            <Card className="lg:col-span-6">
              <CardHeader title="Temperature & Visibility Trend" subtitle="Open-Meteo hourly forecast" />
              {hourlyWeather.isLoading ? (
                <LoadingState label="Loading weather trend..." />
              ) : wxChartData.length === 0 ? (
                <EmptyState title={t.common.unavailable} description="No hourly weather data returned." />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={wxChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="time" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                      <YAxis stroke="#94a3b8" tick={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0b192c',
                          borderColor: '#1d3659',
                          borderRadius: '12px',
                          fontSize: '12px',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="temp_c"
                        name="Temp (°C)"
                        stroke="#f87171"
                        strokeWidth={2}
                        dot={false}
                        connectNulls
                      />
                      <Line
                        type="monotone"
                        dataKey="visibility_km"
                        name="Visibility (km)"
                        stroke="#34d399"
                        strokeWidth={2}
                        dot={false}
                        connectNulls
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="lg:col-span-6">
              <CardHeader
                title="Why is the score what it is?"
                subtitle="From GET /api/v1/risk/explain"
              />
              {explainRisk.isLoading ? (
                <LoadingState label="Loading explanation..." />
              ) : explainRisk.data ? (
                <div className="space-y-4">
                  <p className="rounded-xl border border-slate-800 bg-[#081526] p-3 text-sm text-slate-200">
                    {explainRisk.data.summary}
                  </p>
                  <HazardBars
                    scores={currentRisk.data?.risk.scores}
                    dominant={explainRisk.data.dominant}
                    lang={language}
                  />
                  <div className="space-y-2 text-xs">
                    {explainRisk.data.hazards.map((h) => (
                      <div key={h.hazard} className="rounded-lg border border-slate-800/80 bg-[#07111f] p-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-200">
                            {language === 'hi' ? HAZARD_META[h.hazard].labelHi : HAZARD_META[h.hazard].labelEn}
                          </span>
                          <RiskBadge level={h.level} score={h.score} lang={language} />
                        </div>
                        {h.reason && <p className="mt-1 text-slate-300">{h.reason}</p>}
                        <p className="mt-1 text-[11px] text-slate-500">{h.method}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyState title={t.common.unavailable} description="Could not load explanation." />
              )}
            </Card>
          </div>
        </>
      )}

      {/* Compare Zones */}
      <Card>
        <CardHeader
          title="Compare Zones Side by Side"
          subtitle="From GET /api/v1/risk/compare"
          action={
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Scale className="h-4 w-4 text-cyan-400" />
              <span>Plains vs Hills</span>
            </div>
          }
        />
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <ZoneSelector value={compareA} onChange={setCompareA} id="compare-a" />
          <ZoneSelector value={compareB} onChange={setCompareB} id="compare-b" />
        </div>
        {compareQuery.isLoading ? (
          <LoadingState label="Comparing zones..." />
        ) : compareQuery.isError ? (
          <ErrorBanner error={compareQuery.error} onRetry={() => compareQuery.refetch()} />
        ) : compareQuery.data ? (
          <div className="space-y-4">
            <p className="rounded-xl border border-cyan-500/25 bg-cyan-950/20 px-4 py-2.5 text-sm text-cyan-100">
              {compareQuery.data.summary}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {compareQuery.data.entries.map((entry) => (
                <div
                  key={entry.location.zone_id ?? entry.location.name}
                  className="rounded-xl border border-slate-800 bg-[#081526] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-white">{entry.location.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {entry.location.is_hill ? 'Hill zone' : 'Plains zone'} •{' '}
                        {entry.location.elevation_m ? `${Math.round(entry.location.elevation_m)} m` : '—'}
                      </p>
                    </div>
                    <RiskBadge level={entry.risk.level} score={entry.risk.ride_risk} lang={language} />
                  </div>
                  <HazardBars scores={entry.risk.scores} dominant={entry.risk.dominant} lang={language} />
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Card>

      {/* Methodology */}
      <Card>
        <CardHeader
          title="Scoring Methodology (First-Version Estimates)"
          subtitle="From GET /api/v1/risk/methodology — thresholds are guidance only, not scientifically validated."
          action={<Info className="h-5 w-5 text-cyan-400" />}
        />
        {methodologyQuery.data ? (
          <div className="space-y-4 text-xs text-slate-300">
            <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3 font-mono text-cyan-300">
              {methodologyQuery.data.formula}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(methodologyQuery.data.hazards).map(([k, desc]) => (
                <div key={k} className="rounded-xl border border-slate-800/80 bg-[#081526] p-3">
                  <p className="font-semibold uppercase text-slate-100">{k}</p>
                  <p className="mt-1 text-slate-400 leading-relaxed">{desc}</p>
                </div>
              ))}
            </div>
            <p className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-3 text-amber-200/90">
              {methodologyQuery.data.disclaimer}
            </p>
          </div>
        ) : methodologyQuery.isError ? (
          <ErrorBanner error={methodologyQuery.error} onRetry={() => methodologyQuery.refetch()} />
        ) : (
          <LoadingState label="Loading methodology..." />
        )}
      </Card>
    </div>
  );
}
