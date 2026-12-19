import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CloudSun,
  Map as MapIcon,
  Mic,
  ShieldCheck,
  Thermometer,
  Users,
  Wind,
  Eye,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { contactApi } from '../api/services/contactApi';
import { riskApi } from '../api/services/riskApi';
import { safetyApi } from '../api/services/safetyApi';
import { shiftApi } from '../api/services/shiftApi';
import { weatherApi } from '../api/services/weatherApi';
import { Card, CardHeader } from '../components/common/Card';
import { RiskBadge } from '../components/common/RiskBadge';
import { EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { ZoneSelector } from '../components/common/ZoneSelector';
import { HazardBars } from '../components/risk/HazardBars';
import { RISK_COLORS } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { formatNumber, formatTimeIST } from '../utils/format';

export function DashboardPage() {
  const { rider, hasToken, language, selectedZoneId, setSelectedZoneId, t } = useRider();
  const activeZone = selectedZoneId || rider?.home_zone_id || '';
  const ridingSpeed = rider?.riding_speed_kmh ?? 30;

  const weatherQuery = useQuery({
    queryKey: ['weather', 'current', activeZone],
    queryFn: () => weatherApi.getCurrent({ zone: activeZone }),
    enabled: Boolean(activeZone),
    staleTime: 60_000,
  });

  const riskQuery = useQuery({
    queryKey: ['risk', 'current', activeZone, ridingSpeed],
    queryFn: () => riskApi.getCurrent({ zone: activeZone, riding_speed_kmh: ridingSpeed }),
    enabled: Boolean(activeZone),
    staleTime: 60_000,
  });

  const shiftQuery = useQuery({
    queryKey: ['shift', 'plan', activeZone, ridingSpeed],
    queryFn: () => shiftApi.getPlan({ zone: activeZone, riding_speed_kmh: ridingSpeed }),
    enabled: Boolean(activeZone),
    staleTime: 2 * 60_000,
  });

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

  const checkinsQuery = useQuery({
    queryKey: ['safety', 'checkins', 'pending'],
    queryFn: safetyApi.getPendingCheckins,
    enabled: hasToken,
    refetchInterval: 30_000,
    retry: false,
  });

  const contactsQuery = useQuery({
    queryKey: ['contacts', 'list'],
    queryFn: contactApi.list,
    enabled: hasToken,
    staleTime: 60_000,
    retry: false,
  });

  const pendingCheckin = checkinsQuery.data?.[0];
  const verifiedContactsCount =
    contactsQuery.data?.filter((c) => c.verification_status === 'verified' && c.is_active).length ?? 0;

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            {rider
              ? language === 'hi'
                ? `नमस्ते, ${rider.display_name}`
                : `Welcome back, ${rider.display_name}`
              : language === 'hi'
                ? 'नाइट राइडर डैशबोर्ड'
                : 'Night Rider Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {language === 'hi'
              ? 'वर्तमान मौसम, राइड जोखिम और सुरक्षा स्थिति का सारांश।'
              : 'Live winter risk snapshot, shift guidance, and active safety status.'}
          </p>
        </div>
        <div className="w-full sm:w-72">
          <ZoneSelector value={activeZone} onChange={setSelectedZoneId} id="dashboard-zone" />
        </div>
      </div>

      {/* Urgent Pending Check-in Alert */}
      {pendingCheckin && (
        <Link
          to="/safety"
          className="flex flex-col gap-3 rounded-2xl border border-amber-400/50 bg-amber-500/15 p-4 text-amber-100 transition hover:bg-amber-500/20 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-amber-400" />
            <div>
              <p className="text-sm font-bold text-amber-200">{t.safety.areYouSafe}</p>
              <p className="mt-0.5 text-xs text-amber-100/80">
                {pendingCheckin.message || 'A safety check-in is waiting for your confirmation.'}
              </p>
            </div>
          </div>
          <span className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl bg-emerald-500 px-4 text-sm font-bold text-slate-950">
            {t.safety.iAmSafe}
          </span>
        </Link>
      )}

      {/* No zone selected prompt */}
      {!activeZone ? (
        <EmptyState
          title="Select a riding zone to view live risk"
          description="Night Rider never assumes your location. Choose one of the supported North India zones above (e.g. Noida or Shimla) to load real weather, risk scores, and tonight's shift plan."
        />
      ) : (
        <>
          {(riskQuery.isError || weatherQuery.isError) && (
            <ErrorBanner
              error={riskQuery.error || weatherQuery.error}
              onRetry={() => {
                riskQuery.refetch();
                weatherQuery.refetch();
                shiftQuery.refetch();
              }}
              title="Unable to fetch live conditions"
            />
          )}

          {/* Main Risk Grid */}
          <div className="grid gap-5 lg:grid-cols-12">
            <Card className="lg:col-span-5">
              <CardHeader
                title={t.risk.rideRisk}
                subtitle={riskQuery.data?.location.name ?? 'Selected zone'}
                action={
                  riskQuery.data && (
                    <RiskBadge
                      level={riskQuery.data.risk.level}
                      score={riskQuery.data.risk.ride_risk}
                      lang={language}
                      size="md"
                    />
                  )
                }
              />
              {riskQuery.isLoading ? (
                <LoadingState label="Scoring current conditions..." />
              ) : riskQuery.data ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between rounded-2xl border border-slate-800 bg-[#07111f] p-4">
                    <div>
                      <p className="text-xs uppercase tracking-wider text-slate-400">{t.risk.rideRisk}</p>
                      <p
                        className="mt-1 text-5xl font-extrabold tabular-nums"
                        style={{ color: RISK_COLORS[riskQuery.data.risk.level] }}
                      >
                        {riskQuery.data.risk.ride_risk}
                        <span className="text-lg font-medium text-slate-500">/100</span>
                      </p>
                      <p className="mt-1 text-xs text-slate-300">
                        {t.risk.mainHazard}:{' '}
                        <strong className="uppercase text-cyan-300">
                          {riskQuery.data.risk.dominant}
                        </strong>
                      </p>
                    </div>
                    <div className="text-right text-xs text-slate-400">
                      <p>Feels like (riding)</p>
                      <p className="mt-1 text-2xl font-bold tabular-nums text-white">
                        {formatNumber(riskQuery.data.risk.feels_like_riding_c, 1, '°C')}
                      </p>
                      <p className="mt-1">{riskQuery.data.location.is_hill ? 'Hill Zone' : 'Plains Zone'}</p>
                    </div>
                  </div>
                  <Link
                    to="/weather"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-400 hover:text-cyan-300"
                  >
                    View detailed forecast &amp; explanations
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              ) : (
                <EmptyState title={t.common.unavailable} description="Could not load current risk." />
              )}
            </Card>

            <Card className="lg:col-span-7">
              <CardHeader
                title="Five Hazard Breakdown"
                subtitle="Scores computed by the backend risk engine (max of the five = Ride Risk)"
              />
              {riskQuery.isLoading ? (
                <LoadingState label="Loading hazard scores..." />
              ) : (
                <HazardBars
                  scores={riskQuery.data?.risk.scores}
                  dominant={riskQuery.data?.risk.dominant}
                  lang={language}
                  reasons={riskQuery.data?.risk.reasons}
                />
              )}
            </Card>
          </div>

          {/* Secondary Metrics Row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Weather Snapshot</span>
                <CloudSun className="h-4 w-4 text-cyan-400" />
              </div>
              {weatherQuery.data ? (
                <div className="mt-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-slate-400">
                      <Thermometer className="h-3.5 w-3.5" /> Temp
                    </span>
                    <span className="font-semibold text-white tabular-nums">
                      {formatNumber(weatherQuery.data.weather.temp_c, 1, '°C')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-slate-400">
                      <Eye className="h-3.5 w-3.5" /> Visibility
                    </span>
                    <span className="font-semibold text-white tabular-nums">
                      {weatherQuery.data.weather.visibility_m !== null
                        ? `${Math.round(weatherQuery.data.weather.visibility_m)} m`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-slate-400">
                      <Wind className="h-3.5 w-3.5" /> Wind / PM2.5
                    </span>
                    <span className="font-semibold text-white tabular-nums">
                      {formatNumber(weatherQuery.data.weather.wind_kmh, 0, 'km/h')} •{' '}
                      {formatNumber(weatherQuery.data.weather.pm25, 0)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500">{t.common.unavailable}</p>
              )}
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Recommended Shift</span>
                <CalendarClock className="h-4 w-4 text-cyan-400" />
              </div>
              {shiftQuery.data ? (
                <div className="mt-3">
                  {shiftQuery.data.best_window ? (
                    <>
                      <p className="text-sm font-bold text-emerald-300">
                        {formatTimeIST(shiftQuery.data.best_window.start)} –{' '}
                        {formatTimeIST(shiftQuery.data.best_window.end)}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        {shiftQuery.data.best_window.hours}h window • {shiftQuery.data.avoid.length} avoid
                        block(s)
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-amber-300">No safe continuous window tonight.</p>
                  )}
                  <Link
                    to="/shifts"
                    className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-cyan-400"
                  >
                    Open shift plan <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500">
                  {shiftQuery.isLoading ? t.common.loading : t.common.unavailable}
                </p>
              )}
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Safety Session</span>
                <ShieldCheck className="h-4 w-4 text-cyan-400" />
              </div>
              {!hasToken ? (
                <p className="mt-3 text-xs text-slate-400">Register to start safety check-in monitoring.</p>
              ) : sessionQuery.data ? (
                <div className="mt-3">
                  <p className="inline-flex items-center gap-1.5 text-sm font-bold uppercase text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    {sessionQuery.data.status.replace('_', ' ')}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Next check-in: {formatTimeIST(sessionQuery.data.next_checkin_at)}
                  </p>
                </div>
              ) : (
                <div className="mt-3">
                  <p className="text-sm font-semibold text-slate-300">No active session</p>
                  <Link
                    to="/safety"
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-cyan-400"
                  >
                    Start session <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              )}
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Trusted Contacts</span>
                <Users className="h-4 w-4 text-cyan-400" />
              </div>
              {!hasToken ? (
                <p className="mt-3 text-xs text-slate-400">Register to manage trusted contacts.</p>
              ) : (
                <div className="mt-3">
                  <p className="text-2xl font-bold tabular-nums text-white">
                    {verifiedContactsCount}
                    <span className="ml-1 text-xs font-normal text-slate-400">verified</span>
                  </p>
                  <Link
                    to="/contacts"
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-cyan-400"
                  >
                    Manage contacts <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              )}
            </Card>
          </div>

          {/* Quick Actions */}
          <Card>
            <CardHeader title="Quick Actions" subtitle="Jump straight to core rider tools" />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Link
                to="/routes"
                className="flex items-center gap-3 rounded-xl border border-slate-800 bg-[#081526] p-4 transition hover:border-cyan-500/40"
              >
                <MapIcon className="h-5 w-5 text-cyan-400" />
                <div>
                  <p className="text-sm font-semibold text-white">Plan Safer Route</p>
                  <p className="text-[11px] text-slate-400">Compare road segments</p>
                </div>
              </Link>
              <Link
                to="/safety"
                className="flex items-center gap-3 rounded-xl border border-slate-800 bg-[#081526] p-4 transition hover:border-cyan-500/40"
              >
                <Mic className="h-5 w-5 text-cyan-400" />
                <div>
                  <p className="text-sm font-semibold text-white">Voice Warnings</p>
                  <p className="text-[11px] text-slate-400">Hindi &amp; English alerts</p>
                </div>
              </Link>
              <Link
                to="/hazards"
                className="flex items-center gap-3 rounded-xl border border-slate-800 bg-[#081526] p-4 transition hover:border-cyan-500/40"
              >
                <AlertTriangle className="h-5 w-5 text-amber-400" />
                <div>
                  <p className="text-sm font-semibold text-white">Report Hazard</p>
                  <p className="text-[11px] text-slate-400">Tap or voice report</p>
                </div>
              </Link>
              <Link
                to="/safety"
                className="flex items-center gap-3 rounded-xl border border-slate-800 bg-[#081526] p-4 transition hover:border-emerald-500/40"
              >
                <ShieldCheck className="h-5 w-5 text-emerald-400" />
                <div>
                  <p className="text-sm font-semibold text-white">Safety Session</p>
                  <p className="text-[11px] text-slate-400">60-min check-in guard</p>
                </div>
              </Link>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
