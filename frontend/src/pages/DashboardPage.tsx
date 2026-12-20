import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CloudSun,
  Eye,
  Map as MapIcon,
  Mic,
  ShieldCheck,
  Thermometer,
  Users,
  Wind,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { contactApi } from '../api/services/contactApi';
import { riskApi } from '../api/services/riskApi';
import { safetyApi } from '../api/services/safetyApi';
import { shiftApi } from '../api/services/shiftApi';
import { weatherApi } from '../api/services/weatherApi';
import { Card, CardHeader } from '../components/common/Card';
import { LocationPicker } from '../components/common/LocationPicker';
import { RiskBadge } from '../components/common/RiskBadge';
import { EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { HazardBars } from '../components/risk/HazardBars';
import { RISK_COLORS } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { formatNumber, formatTimeIST } from '../utils/format';

export function DashboardPage() {
  const { rider, hasToken, language, activeLocation, setActiveLocation, t } = useRider();
  const ridingSpeed = rider?.riding_speed_kmh ?? 30;
  const hasLoc = Boolean(activeLocation);

  const weatherQuery = useQuery({
    queryKey: ['weather', 'current', activeLocation?.lat, activeLocation?.lon],
    queryFn: () => weatherApi.getCurrent({ lat: activeLocation!.lat, lon: activeLocation!.lon }),
    enabled: hasLoc,
    staleTime: 25_000,
    refetchInterval: 30_000,
  });

  const riskQuery = useQuery({
    queryKey: ['risk', 'current', activeLocation?.lat, activeLocation?.lon, ridingSpeed],
    queryFn: () =>
      riskApi.getCurrent({
        lat: activeLocation!.lat,
        lon: activeLocation!.lon,
        riding_speed_kmh: ridingSpeed,
      }),
    enabled: hasLoc,
    staleTime: 25_000,
    refetchInterval: 30_000,
  });

  const shiftQuery = useQuery({
    queryKey: ['shift', 'plan', activeLocation?.lat, activeLocation?.lon, ridingSpeed],
    queryFn: () =>
      shiftApi.getPlan({
        lat: activeLocation!.lat,
        lon: activeLocation!.lon,
        riding_speed_kmh: ridingSpeed,
      }),
    enabled: hasLoc,
    staleTime: 2 * 60_000,
  });

  const sessionQuery = useQuery({
    queryKey: ['safety', 'active'],
    queryFn: safetyApi.getActiveSession,
    enabled: hasToken,
    refetchInterval: 30_000,
    retry: 1,
  });

  const contactsQuery = useQuery({
    queryKey: ['contacts', 'list'],
    queryFn: contactApi.list,
    enabled: hasToken,
    staleTime: 60_000,
    retry: false,
  });

  const readyContactsCount =
    contactsQuery.data?.filter(
      (c) =>
        c.is_active && (c.verification_status === 'verified' || c.verification_status === 'not_required'),
    ).length ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">
            {rider
              ? language === 'hi'
                ? `नमस्ते, ${rider.display_name}`
                : `Welcome back, ${rider.display_name}`
              : language === 'hi'
                ? 'नाइट राइडर'
                : 'Overview'}
          </h1>
          <p className="mt-1 text-sm text-[#5A5E5B]">
            {language === 'hi'
              ? 'भारत में कहीं भी वर्तमान मौसम और सुरक्षा जोखिम देखें।'
              : 'Live weather, road risk, and safety status anywhere in India.'}
          </p>
        </div>
        <div className="w-full lg:w-[400px]">
          <LocationPicker
            id="dashboard-location"
            value={activeLocation}
            onChange={setActiveLocation}
            showPresets={!activeLocation}
          />
        </div>
      </div>

      {!activeLocation ? (
        <Card className="py-10 text-center">
          <h2 className="text-base font-semibold text-[#171918]">Pick any location in India</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#5A5E5B]">
            Search your city or street above, tap GPS, or choose a quick city to check live road conditions.
          </p>
          <div className="mx-auto mt-5 max-w-md">
            <LocationPicker
              id="dashboard-location-empty"
              value={null}
              onChange={setActiveLocation}
              showPresets
            />
          </div>
        </Card>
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

          {/* Primary Risk Split */}
          <div className="grid gap-5 lg:grid-cols-12">
            <Card className="lg:col-span-5">
              <CardHeader
                title={t.risk.rideRisk}
                subtitle={activeLocation.name}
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
                <LoadingState label="Checking conditions..." />
              ) : riskQuery.data ? (
                <div className="space-y-4">
                  <div className="flex items-end justify-between border-y border-[#ECEAE3] py-5">
                    <div>
                      <p
                        className="text-6xl font-bold leading-none tabular-nums tracking-[-0.03em]"
                        style={{ color: RISK_COLORS[riskQuery.data.risk.level] }}
                      >
                        {riskQuery.data.risk.ride_risk}
                        <span className="ml-1 text-lg font-normal text-[#78716C]">/100</span>
                      </p>
                      <p className="mt-2 text-xs text-[#5A5E5B]">
                        {t.risk.mainHazard}:{' '}
                        <strong className="uppercase text-[#171918]">
                          {riskQuery.data.risk.ride_risk === 0
                            ? language === 'hi'
                              ? 'कोई नहीं'
                              : 'None'
                            : riskQuery.data.risk.dominant}
                        </strong>
                      </p>
                    </div>
                    <div className="text-right text-xs text-[#5A5E5B]">
                      <p>Suggested Safe Speed</p>
                      <p className="mt-1 text-2xl font-bold tabular-nums text-[#0E5A4E]">
                        {riskQuery.data.risk.recommended_speed_kmh !== null &&
                        riskQuery.data.risk.recommended_speed_kmh !== undefined
                          ? `≤ ${riskQuery.data.risk.recommended_speed_kmh} km/h`
                          : '—'}
                      </p>
                      <p className="mt-1 text-[11px] text-[#5A5E5B]">
                        Feels like {formatNumber(riskQuery.data.risk.feels_like_riding_c, 1, '°C')}
                      </p>
                    </div>
                  </div>
                  {riskQuery.data.risk.speed_advice && (
                    <p className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] px-3 py-2 text-xs text-[#3F4441]">
                      {riskQuery.data.risk.speed_advice}
                    </p>
                  )}
                  <Link
                    to="/weather"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E5A4E] hover:underline"
                  >
                    Detailed forecast &amp; explanation
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              ) : (
                <EmptyState title={t.common.unavailable} description="Could not load current risk." />
              )}
            </Card>

            <Card className="lg:col-span-7">
              <CardHeader
                title="Hazard Breakdown"
                subtitle="Overall Ride Risk equals the highest single hazard score"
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

          {/* Summary Metrics */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[#5A5E5B]">
                <span>Conditions</span>
                <CloudSun className="h-4 w-4 text-[#0E5A4E]" />
              </div>
              {weatherQuery.data ? (
                <div className="mt-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[#5A5E5B]">
                      <Thermometer className="h-3.5 w-3.5" /> Temp
                    </span>
                    <span className="font-semibold tabular-nums text-[#171918]">
                      {formatNumber(weatherQuery.data.weather.temp_c, 1, '°C')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[#5A5E5B]">
                      <Eye className="h-3.5 w-3.5" /> Visibility
                    </span>
                    <span className="font-semibold tabular-nums text-[#171918]">
                      {weatherQuery.data.weather.visibility_m !== null
                        ? `${Math.round(weatherQuery.data.weather.visibility_m)} m`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[#5A5E5B]">
                      <Wind className="h-3.5 w-3.5" /> Wind / PM2.5
                    </span>
                    <span className="font-semibold tabular-nums text-[#171918]">
                      {formatNumber(weatherQuery.data.weather.wind_kmh, 0)} /{' '}
                      {formatNumber(weatherQuery.data.weather.pm25, 0)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-xs text-[#78716C]">{t.common.unavailable}</p>
              )}
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[#5A5E5B]">
                <span>Best Shift Window</span>
                <CalendarClock className="h-4 w-4 text-[#0E5A4E]" />
              </div>
              {shiftQuery.data ? (
                <div className="mt-3">
                  {shiftQuery.data.best_window ? (
                    <>
                      <p className="text-sm font-bold text-[#14653A]">
                        {formatTimeIST(shiftQuery.data.best_window.start)} –{' '}
                        {formatTimeIST(shiftQuery.data.best_window.end)}
                      </p>
                      <p className="mt-1 text-xs text-[#5A5E5B]">
                        {shiftQuery.data.best_window.hours}h window
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-[#925400]">No low-risk continuous window tonight.</p>
                  )}
                  <Link
                    to="/shifts"
                    className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E5A4E]"
                  >
                    Open shift plan <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              ) : (
                <p className="mt-3 text-xs text-[#78716C]">
                  {shiftQuery.isLoading ? t.common.loading : t.common.unavailable}
                </p>
              )}
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[#5A5E5B]">
                <span>Safety Session</span>
                <ShieldCheck className="h-4 w-4 text-[#0E5A4E]" />
              </div>
              {!hasToken ? (
                <p className="mt-3 text-xs text-[#5A5E5B]">Create a profile to start check-in monitoring.</p>
              ) : sessionQuery.data ? (
                <div className="mt-3">
                  <p className="inline-flex items-center gap-1.5 text-sm font-bold uppercase text-[#14653A]">
                    <CheckCircle2 className="h-4 w-4" />
                    {sessionQuery.data.status.replace('_', ' ')}
                  </p>
                  <p className="mt-1 text-xs text-[#5A5E5B]">
                    Next check-in: {formatTimeIST(sessionQuery.data.next_checkin_at)}
                  </p>
                </div>
              ) : (
                <div className="mt-3">
                  <p className="text-sm font-semibold text-[#171918]">Not active</p>
                  <Link
                    to="/safety"
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E5A4E]"
                  >
                    Start session <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              )}
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[#5A5E5B]">
                <span>Trusted Contacts</span>
                <Users className="h-4 w-4 text-[#0E5A4E]" />
              </div>
              {!hasToken ? (
                <p className="mt-3 text-xs text-[#5A5E5B]">Create a profile to add emergency contacts.</p>
              ) : (
                <div className="mt-3">
                  <p className="text-2xl font-bold tabular-nums text-[#171918]">
                    {readyContactsCount}
                    <span className="ml-1.5 text-xs font-normal text-[#5A5E5B]">ready</span>
                  </p>
                  <Link
                    to="/contacts"
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E5A4E]"
                  >
                    Manage contacts <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              )}
            </Card>
          </div>

          {/* Quick Links */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { to: '/routes', icon: MapIcon, title: 'Plan Route', sub: 'Compare road risk' },
              { to: '/safety', icon: Mic, title: 'Live Safety', sub: 'Check-ins & voice' },
              { to: '/hazards', icon: AlertTriangle, title: 'Report Hazard', sub: 'Tap or voice' },
              { to: '/detections', icon: ShieldCheck, title: 'Obstacle Camera', sub: 'On-device detector' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className="flex items-center gap-3 rounded-xl border border-[#DDDAD0] bg-white p-4 transition hover:border-[#0E5A4E]"
                >
                  <Icon className="h-4 w-4 shrink-0 text-[#0E5A4E]" />
                  <div>
                    <p className="text-sm font-semibold text-[#171918]">{item.title}</p>
                    <p className="text-[11px] text-[#5A5E5B]">{item.sub}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
