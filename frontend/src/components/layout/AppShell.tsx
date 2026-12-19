import { useQuery } from '@tanstack/react-query';
import {
  AlertOctagon,
  AlertTriangle,
  Bell,
  CalendarClock,
  CloudSun,
  LayoutDashboard,
  Map as MapIcon,
  Radar,
  Settings,
  Shield,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { safetyApi } from '../../api/services/safetyApi';
import { SAFETY_STOP_WARNING } from '../../constants/hazards';
import { useRider } from '../../context/RiderContext';
import { useHealthQuery } from '../../hooks/useBackendStatus';

export function AppShell() {
  const { rider, hasToken, language, setLanguage, t, authNotice, clearAuthNotice, activeLocation } =
    useRider();
  const navigate = useNavigate();
  const health = useHealthQuery();

  const checkinsQuery = useQuery({
    queryKey: ['safety', 'checkins', 'pending'],
    queryFn: safetyApi.getPendingCheckins,
    enabled: hasToken,
    refetchInterval: 30_000,
    retry: false,
  });

  const navGroups = [
    {
      label: language === 'hi' ? 'सफ़र' : 'Ride',
      items: [
        { to: '/dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
        { to: '/routes', label: t.nav.routes, icon: MapIcon },
        { to: '/weather', label: t.nav.weather, icon: CloudSun },
        { to: '/shifts', label: t.nav.shifts, icon: CalendarClock },
      ],
    },
    {
      label: language === 'hi' ? 'सुरक्षा' : 'Safety',
      items: [
        { to: '/safety', label: t.nav.safety, icon: ShieldCheck },
        { to: '/hazards', label: t.nav.hazards, icon: AlertOctagon },
        { to: '/detections', label: t.nav.detections, icon: Radar },
        { to: '/contacts', label: t.nav.contacts, icon: Users },
      ],
    },
    {
      label: language === 'hi' ? 'खाता' : 'Account',
      items: [
        { to: '/notifications', label: t.nav.notifications, icon: Bell },
        { to: '/settings', label: t.nav.settings, icon: Settings },
      ],
    },
  ];

  const mobileNavItems = [
    navGroups[0].items[0],
    navGroups[0].items[1],
    navGroups[1].items[0],
    navGroups[1].items[2],
    navGroups[2].items[1],
  ];

  const isOnline = health.data?.status === 'ok' && health.data?.db === 'ok';
  const pendingCheckin = checkinsQuery.data?.[0];

  return (
    <div className="flex min-h-screen bg-[#F4F3EF] text-[#171918]">
      {/* Matte Ink Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-[#141817] text-[#E6E5E0] lg:flex">
        <div className="flex items-center gap-2.5 border-b border-white/10 px-5 py-5">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0E5A4E] text-white">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-white">Night Rider</p>
              <p className="text-[11px] text-[#9BA19D]">{t.tagline}</p>
            </div>
          </Link>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label="Main navigation">
          {navGroups.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#7D8580]">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                          isActive
                            ? 'bg-[#F4F3EF] text-[#141817]'
                            : 'text-[#B5BBB7] hover:bg-white/8 hover:text-white'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 px-4 py-3.5 text-xs">
          <div className="flex items-center gap-2 text-[#B5BBB7]">
            <span
              className={`h-2 w-2 rounded-full ${
                health.isLoading ? 'bg-[#9BA19D]' : isOnline ? 'bg-[#22C55E]' : 'bg-[#EF4444]'
              }`}
            />
            <span>{health.isLoading ? 'Connecting…' : isOnline ? 'Connected' : 'Offline'}</span>
          </div>
          {activeLocation && (
            <p className="mt-1 truncate text-[11px] text-[#7D8580]">{activeLocation.name}</p>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#DDDAD0] bg-[#F4F3EF]/95 px-4 py-3 backdrop-blur-sm lg:px-7">
          <div className="flex items-center gap-2 lg:hidden">
            <Link to="/" className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0E5A4E] text-white">
                <Shield className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-sm font-bold tracking-tight text-[#171918]">Night Rider</span>
            </Link>
          </div>
          <p className="hidden text-xs text-[#5A5E5B] lg:block">{SAFETY_STOP_WARNING[language]}</p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
              className="inline-flex min-h-[34px] items-center rounded-lg border border-[#D6D3C9] bg-white px-2.5 text-xs font-medium text-[#171918] hover:bg-[#ECEAE3] cursor-pointer"
              aria-label="Toggle language between English and Hindi"
            >
              {language === 'en' ? 'हिन्दी' : 'English'}
            </button>

            {rider ? (
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#D6D3C9] bg-white px-3 text-xs font-medium text-[#171918] hover:bg-[#ECEAE3] cursor-pointer"
              >
                <UserCheck className="h-3.5 w-3.5 text-[#0E5A4E]" aria-hidden="true" />
                <span className="max-w-[110px] truncate">{rider.display_name}</span>
              </button>
            ) : (
              <Link
                to="/onboarding"
                className="inline-flex min-h-[34px] items-center rounded-lg bg-[#0E5A4E] px-3 text-xs font-semibold text-white hover:bg-[#0A463D]"
              >
                {t.common.register}
              </Link>
            )}
          </div>
        </header>

        {/* Global Pending Safety Check-in Alert */}
        {pendingCheckin && (
          <Link
            to="/safety"
            className="flex items-center justify-between gap-3 border-b border-[#F3CE85] bg-[#FEF3DD] px-4 py-2.5 text-xs text-[#704000] hover:bg-[#FCE9C3] lg:px-7"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#B46900]" />
              <span>
                <strong>{t.safety.areYouSafe}</strong>{' '}
                {pendingCheckin.message || 'Tap to confirm you are safe.'}
              </span>
            </div>
            <span className="shrink-0 rounded-md bg-[#157347] px-2.5 py-1 text-[11px] font-semibold text-white">
              {t.safety.iAmSafe}
            </span>
          </Link>
        )}

        {/* Offline Banner */}
        {health.isError && (
          <div className="border-b border-[#F4B4AE] bg-[#FEECEB] px-4 py-2 text-xs text-[#912018] lg:px-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Unable to connect right now. Please check your connection and try again.</span>
              <button
                type="button"
                onClick={() => health.refetch()}
                className="font-semibold underline hover:text-[#7A1B14] cursor-pointer"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Expired Session Notice */}
        {authNotice && (
          <div className="border-b border-[#F3CE85] bg-[#FEF3DD] px-4 py-2 text-xs text-[#704000] lg:px-7">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertOctagon className="h-4 w-4 shrink-0 text-[#B46900]" />
                <span>{authNotice}</span>
                <Link to="/onboarding" className="font-semibold text-[#0E5A4E] underline">
                  Set up profile
                </Link>
              </div>
              <button
                type="button"
                onClick={clearAuthNotice}
                aria-label="Dismiss notice"
                className="text-[#704000] hover:text-[#171918] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Main Content */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 lg:px-7 lg:pb-10">
          <Outlet />
        </main>

        <footer className="hidden border-t border-[#DDDAD0] px-7 py-4 text-[11px] text-[#5A5E5B] lg:block">
          Night Rider is a safety monitoring assistant, not an emergency service. In an emergency, call{' '}
          <strong className="text-[#171918]">112</strong>. Risk scores are guidance estimates only.
        </footer>
      </div>

      {/* Mobile Bottom Nav */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t border-[#DDDAD0] bg-white px-2 py-2 lg:hidden"
        aria-label="Mobile navigation"
      >
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex min-w-[56px] flex-col items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium transition ${
                  isActive ? 'text-[#0E5A4E]' : 'text-[#5A5E5B] hover:text-[#171918]'
                }`
              }
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="max-w-[68px] truncate">{item.label.split(' ')[0]}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
