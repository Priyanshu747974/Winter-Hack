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
import { CloudRain, Droplets, Eye, Info, Scale, Thermometer, Wind } from 'lucide-react';
import { riskApi } from '../api/services/riskApi';
import { weatherApi } from '../api/services/weatherApi';
import { Card, CardHeader } from '../components/common/Card';
import { LocationPicker } from '../components/common/LocationPicker';
import { INDIA_QUICK_CITIES } from '../constants/locations';
import { RiskBadge } from '../components/common/RiskBadge';
import { EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { HazardBars } from '../components/risk/HazardBars';
import { HAZARD_META } from '../constants/hazards';
import { type ActiveLocation, useRider } from '../context/RiderContext';
import { formatHourShortIST, formatNumber } from '../utils/format';

export function WeatherRiskPage() {
  const { rider, language, activeLocation, setActiveLocation, t } = useRider();
  const ridingSpeed = rider?.riding_speed_kmh ?? 30;
  const [hoursCount, setHoursCount] = useState(24);
  const [compareA, setCompareA] = useState<ActiveLocation>(INDIA_QUICK_CITIES[0]);
  const [compareB, setCompareB] = useState<ActiveLocation>(INDIA_QUICK_CITIES[1]);

  const hasLoc = Boolean(activeLocation);

  const currentWeather = useQuery({
    queryKey: ['weather', 'current', activeLocation?.lat, activeLocation?.lon],
    queryFn: () => weatherApi.getCurrent({ lat: activeLocation!.lat, lon: activeLocation!.lon }),
    enabled: hasLoc,
  });

  const hourlyWeather = useQuery({
    queryKey: ['weather', 'hourly', activeLocation?.lat, activeLocation?.lon, hoursCount],
    queryFn: () =>
      weatherApi.getHourly({ lat: activeLocation!.lat, lon: activeLocation!.lon, hours: hoursCount }),
    enabled: hasLoc,
  });

  const currentRisk = useQuery({
    queryKey: ['risk', 'current', activeLocation?.lat, activeLocation?.lon, ridingSpeed],
    queryFn: () =>
      riskApi.getCurrent({
        lat: activeLocation!.lat,
        lon: activeLocation!.lon,
        riding_speed_kmh: ridingSpeed,
      }),
    enabled: hasLoc,
  });

  const hourlyRisk = useQuery({
    queryKey: ['risk', 'hourly', activeLocation?.lat, activeLocation?.lon, hoursCount, ridingSpeed],
    queryFn: () =>
      riskApi.getHourly({
        lat: activeLocation!.lat,
        lon: activeLocation!.lon,
        hours: hoursCount,
        riding_speed_kmh: ridingSpeed,
      }),
    enabled: hasLoc,
  });

  const explainRisk = useQuery({
    queryKey: ['risk', 'explain', activeLocation?.lat, activeLocation?.lon, ridingSpeed],
    queryFn: () =>
      riskApi.getExplain({
        lat: activeLocation!.lat,
        lon: activeLocation!.lon,
        riding_speed_kmh: ridingSpeed,
      }),
    enabled: hasLoc,
  });

  const compareQuery = useQuery({
    queryKey: ['risk', 'compare', compareA.lat, compareA.lon, compareB.lat, compareB.lon, ridingSpeed],
    queryFn: () =>
      riskApi.compare(undefined, ridingSpeed, {
        a: { lat: compareA.lat, lon: compareA.lon, name: compareA.name },
        b: { lat: compareB.lat, lon: compareB.lon, name: compareB.name },
      }),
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
      air: h.scores.air,
    })) ?? [];

  const wxChartData =
    hourlyWeather.data?.hours.map((w) => ({
      time: formatHourShortIST(w.time),
      temp_c: w.temp_c,
      visibility_km: w.visibility_m !== null ? Number((w.visibility_m / 1000).toFixed(2)) : null,
    })) ?? [];

  const cw = currentWeather.data?.weather;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Weather &amp; Risk</h1>
          <p className="mt-1 text-sm text-[#5A5E5B]">
            Hourly forecast, hazard breakdown, and side-by-side comparison anywhere in India.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-80">
            <LocationPicker id="weather-location" value={activeLocation} onChange={setActiveLocation} />
          </div>
          <select
            aria-label="Forecast hours"
            value={hoursCount}
            onChange={(e) => setHoursCount(Number(e.target.value))}
            className="min-h-[40px] rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm text-[#171918]"
          >
            <option value={12}>12 hours</option>
            <option value={24}>24 hours</option>
            <option value={48}>48 hours</option>
          </select>
        </div>
      </div>

      {!activeLocation ? (
        <Card className="py-10 text-center">
          <p className="text-sm font-semibold text-[#171918]">Choose a location in India</p>
          <p className="mt-1 text-xs text-[#5A5E5B]">Search above or pick a city to inspect conditions.</p>
          <div className="mx-auto mt-4 max-w-md">
            <LocationPicker id="weather-empty" value={null} onChange={setActiveLocation} showPresets />
          </div>
        </Card>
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

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {[
              {
                label: 'Temperature',
                icon: Thermometer,
                val: cw?.temp_c !== null && cw?.temp_c !== undefined ? `${cw.temp_c.toFixed(1)} °C` : '—',
              },
              {
                label: 'Feels Like',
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
                val:
                  cw?.visibility_m !== null && cw?.visibility_m !== undefined
                    ? `${Math.round(cw.visibility_m)} m`
                    : '—',
              },
              { label: 'Wind', icon: Wind, val: formatNumber(cw?.wind_kmh, 1, 'km/h') },
              {
                label: 'Humidity',
                icon: Droplets,
                val: cw?.humidity_pct !== null && cw?.humidity_pct !== undefined ? `${Math.round(cw.humidity_pct)}%` : '—',
              },
              {
                label: 'PM2.5 / Rain',
                icon: CloudRain,
                val: `${formatNumber(cw?.pm25, 0)} / ${formatNumber(cw?.rain_6h_mm, 1, 'mm')}`,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.label} className="p-4">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#5A5E5B]">
                    <Icon className="h-3.5 w-3.5 text-[#0E5A4E]" />
                    <span>{item.label}</span>
                  </div>
                  <p className="mt-2 text-lg font-bold tabular-nums text-[#171918]">{item.val}</p>
                </Card>
              );
            })}
          </div>

          <Card>
            <CardHeader
              title="Hourly Risk Forecast"
              subtitle={`${activeLocation.name} • Next ${hoursCount} hours at ${ridingSpeed} km/h`}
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
              <LoadingState label="Loading hourly forecast..." />
            ) : chartData.length === 0 ? (
              <EmptyState title={t.common.unavailable} description="No hourly risk data returned." />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="riskFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0E5A4E" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#0E5A4E" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E2D9" />
                    <XAxis dataKey="time" stroke="#78716C" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} stroke="#78716C" tick={{ fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#DDDAD0',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="ride_risk"
                      name="Ride Risk"
                      stroke="#0E5A4E"
                      strokeWidth={2.5}
                      fill="url(#riskFill)"
                    />
                    <Line type="monotone" dataKey="fog" name="Fog" stroke="#7C3AED" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="chill" name="Chill" stroke="#0284C7" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="air" name="PM2.5" stroke="#D97706" strokeWidth={1.5} dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-12">
            <Card className="lg:col-span-6">
              <CardHeader title="Temperature & Visibility" subtitle="Hourly trend" />
              {hourlyWeather.isLoading ? (
                <LoadingState label="Loading trend..." />
              ) : wxChartData.length === 0 ? (
                <EmptyState title={t.common.unavailable} description="No hourly data returned." />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={wxChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E5E2D9" />
                      <XAxis dataKey="time" stroke="#78716C" tick={{ fontSize: 11 }} />
                      <YAxis stroke="#78716C" tick={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#DDDAD0',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="temp_c"
                        name="Temp (°C)"
                        stroke="#DC2626"
                        strokeWidth={2}
                        dot={false}
                        connectNulls
                      />
                      <Line
                        type="monotone"
                        dataKey="visibility_km"
                        name="Visibility (km)"
                        stroke="#16A34A"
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
              <CardHeader title="Score Explanation" subtitle="Plain-language breakdown of each hazard" />
              {explainRisk.isLoading ? (
                <LoadingState label="Loading explanation..." />
              ) : explainRisk.data ? (
                <div className="space-y-4">
                  <p className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3 text-sm text-[#171918]">
                    {explainRisk.data.summary}
                  </p>
                  <div className="space-y-2 text-xs">
                    {explainRisk.data.hazards.map((h) => (
                      <div key={h.hazard} className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#171918]">
                            {language === 'hi' ? HAZARD_META[h.hazard].labelHi : HAZARD_META[h.hazard].labelEn}
                          </span>
                          <RiskBadge level={h.level} score={h.score} lang={language} />
                        </div>
                        {h.reason && <p className="mt-1 text-[#3F4441]">{h.reason}</p>}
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

      {/* Compare ANY two places in India */}
      <Card>
        <CardHeader
          title="Compare Any Two Places in India"
          subtitle="Side-by-side live risk snapshot"
          action={<Scale className="h-4 w-4 text-[#0E5A4E]" />}
        />
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <LocationPicker id="compare-a" value={compareA} onChange={setCompareA} />
          <LocationPicker id="compare-b" value={compareB} onChange={setCompareB} />
        </div>
        {compareQuery.isLoading ? (
          <LoadingState label="Comparing locations..." />
        ) : compareQuery.isError ? (
          <ErrorBanner error={compareQuery.error} onRetry={() => compareQuery.refetch()} />
        ) : compareQuery.data ? (
          <div className="space-y-4">
            <p className="rounded-lg border border-[#C6DDD8] bg-[#EFF6F4] px-4 py-2.5 text-sm text-[#171918]">
              {compareQuery.data.summary}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {compareQuery.data.entries.map((entry) => (
                <div
                  key={entry.location.name}
                  className="space-y-3 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#171918]">{entry.location.name}</p>
                    <RiskBadge level={entry.risk.level} score={entry.risk.ride_risk} lang={language} />
                  </div>
                  <HazardBars scores={entry.risk.scores} dominant={entry.risk.dominant} lang={language} />
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Card>

      {/* Collapsible Methodology (clean for riders, expandable for judges/details) */}
      <details className="group rounded-xl border border-[#DDDAD0] bg-white">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-sm font-semibold text-[#171918] hover:bg-[#FAF9F6] rounded-xl">
          <span className="flex items-center gap-2">
            <Info className="h-4 w-4 text-[#0E5A4E]" />
            How Risk Scores Are Calculated
          </span>
          <span className="text-xs font-medium text-[#5A5E5B] group-open:hidden">Show details</span>
          <span className="hidden text-xs font-medium text-[#5A5E5B] group-open:inline">Hide details</span>
        </summary>
        <div className="border-t border-[#ECEAE3] p-5">
          {methodologyQuery.data ? (
            <div className="space-y-4 text-xs text-[#3F4441]">
              <div className="rounded-lg border border-[#E5E2D9] bg-[#F4F3EF] p-3 font-mono text-[#171918]">
                {methodologyQuery.data.formula}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(methodologyQuery.data.hazards).map(([k, desc]) => (
                  <div key={k} className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
                    <p className="font-semibold uppercase text-[#171918]">{k}</p>
                    <p className="mt-1 leading-relaxed text-[#5A5E5B]">{desc}</p>
                  </div>
                ))}
              </div>
              <p className="rounded-lg border border-[#F3CE85] bg-[#FEF3DD] p-3 text-[#704000]">
                {methodologyQuery.data.disclaimer}
              </p>
            </div>
          ) : methodologyQuery.isError ? (
            <ErrorBanner error={methodologyQuery.error} onRetry={() => methodologyQuery.refetch()} />
          ) : (
            <LoadingState label="Loading details..." />
          )}
        </div>
      </details>
    </div>
  );
}
