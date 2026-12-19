import {
  Activity,
  AlertOctagon,
  Bell,
  CloudSun,
  CalendarClock,
  LayoutDashboard,
  Map as MapIcon,
  Radar,
  Settings,
  Shield,
  ShieldCheck,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { SAFETY_STOP_WARNING } from '../../constants/hazards';
import { useRider } from '../../context/RiderContext';
import { useHealthQuery, useIntegrationsStatusQuery } from '../../hooks/useBackendStatus';

export function AppShell() {
  const { rider, hasToken, language, setLanguage, t, authNotice, clearAuthNotice } = useRider();
  const navigate = useNavigate();
  const health = useHealthQuery();
  const integrations = useIntegrationsStatusQuery();

  const navItems = [
    { to: '/dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
    { to: '/routes', label: t.nav.routes, icon: MapIcon },
    { to: '/weather', label: t.nav.weather, icon: CloudSun },
    { to: '/shifts', label: t.nav.shifts, icon: CalendarClock },
    { to: '/safety', label: t.nav.safety, icon: ShieldCheck },
    { to: '/hazards', label: t.nav.hazards, icon: AlertOctagon },
    { to: '/contacts', label: t.nav.contacts, icon: Users },
    { to: '/notifications', label: t.nav.notifications, icon: Bell },
    { to: '/detections', label: t.nav.detections, icon: Radar },
    { to: '/settings', label: t.nav.settings, icon: Settings },
  ];

  const mobileNavItems = [
    navItems[0],
    navItems[1],
    navItems[4],
    navItems[5],
    navItems[9],
  ];

  const isOnline = health.data?.status === 'ok';
  const isDbOk = health.data?.db === 'ok';

  return (
    <div className="flex min-h-screen bg-[#07111f] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-800/80 bg-[#060f1c] lg:flex">
        <div className="flex items-center gap-3 border-b border-slate-800/70 px-5 py-5">
          <Link to="/" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-500/35 bg-cyan-500/10 text-cyan-400">
              <Shield className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-wide text-white">NIGHT RIDER</p>
              <p className="text-[11px] text-slate-400">{t.tagline}</p>
            </div>
          </Link>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/25'
                      : 'text-slate-400 border border-transparent hover:bg-slate-800/60 hover:text-slate-100'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/70 p-4 space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#0b192c] px-3 py-2 text-xs">
            <span className="flex items-center gap-2 text-slate-300">
              {health.isLoading ? (
                <Activity className="h-3.5 w-3.5 animate-pulse text-slate-400" />
              ) : isOnline && isDbOk ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-red-400" />
              )}
              {health.isLoading ? 'Checking API…' : isOnline ? (isDbOk ? 'API Online' : 'DB Down') : 'API Offline'}
            </span>
            {health.data?.version && (
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                v{health.data.version}
              </span>
            )}
          </div>
          {integrations.data && (
            <p className="px-1 text-[10px] text-slate-500">
              AWS: <span className="uppercase text-cyan-400">{integrations.data.aws_mode}</span> • Polly:{' '}
              {integrations.data.polly}
            </p>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-800/80 bg-[#07111f]/90 px-4 py-3 backdrop-blur-md lg:px-6">
          <div className="flex items-center gap-2.5 lg:hidden">
            <Link to="/" className="flex items-center gap-2">
              <Shield className="h-6 w-6 text-cyan-400" aria-hidden="true" />
              <span className="text-sm font-bold tracking-wide text-white">NIGHT RIDER</span>
            </Link>
          </div>
          <div className="hidden text-xs text-slate-400 lg:block">{SAFETY_STOP_WARNING[language]}</div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
              className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
              aria-label="Toggle language between English and Hindi"
            >
              {language === 'en' ? 'हिन्दी' : 'English'}
            </button>

            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium lg:hidden ${
                isOnline && isDbOk
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-500/30 bg-red-500/10 text-red-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${isOnline && isDbOk ? 'bg-emerald-400' : 'bg-red-400'}`}
              />
              {isOnline ? (isDbOk ? 'Online' : 'DB') : 'Offline'}
            </span>

            {rider ? (
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-slate-700/80 bg-[#0c1c31] px-3 py-1.5 text-xs font-medium text-slate-100 hover:border-cyan-500/50 cursor-pointer"
              >
                <UserCheck className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                <span className="max-w-[110px] truncate">{rider.display_name}</span>
                {hasToken && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" title="Session token active" />}
              </button>
            ) : (
              <Link
                to="/onboarding"
                className="inline-flex min-h-[36px] items-center rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                {t.common.register}
              </Link>
            )}
          </div>
        </header>

        {/* Offline Banner */}
        {health.isError && (
          <div className="border-b border-red-500/30 bg-red-950/50 px-4 py-2 text-xs text-red-200 lg:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Unable to connect to Night Rider. Please check whether the backend is running.</span>
              <button
                type="button"
                onClick={() => health.refetch()}
                className="underline hover:text-white cursor-pointer"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Auth 401 Banner */}
        {authNotice && (
          <div className="border-b border-amber-500/30 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-100 lg:px-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertOctagon className="h-4 w-4 shrink-0 text-amber-400" />
                <span>{authNotice}</span>
                <Link to="/onboarding" className="font-semibold text-cyan-300 underline">
                  Update session
                </Link>
              </div>
              <button
                type="button"
                onClick={clearAuthNotice}
                aria-label="Dismiss auth notice"
                className="text-amber-200 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Mobile Stop Warning */}
        <div className="border-b border-slate-800/60 bg-slate-900/50 px-4 py-1.5 text-[11px] text-slate-400 lg:hidden">
          {SAFETY_STOP_WARNING[language]}
        </div>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-24 lg:px-6 lg:pb-8">
          <Outlet />
        </main>

        {/* Footer Disclaimer */}
        <footer className="hidden border-t border-slate-800/60 px-6 py-4 text-[11px] text-slate-500 lg:block">
          Night Rider is a safety monitoring assistant, not an emergency service. In an emergency, call{' '}
          <strong className="text-slate-300">112</strong>. Risk scores are first-version guidance estimates, not
          scientifically validated guarantees.
        </footer>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t border-slate-800 bg-[#060f1c]/95 px-2 py-2 backdrop-blur-md lg:hidden"
        aria-label="Mobile navigation"
      >
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex min-w-[58px] flex-col items-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-medium transition ${
                  isActive ? 'text-cyan-400' : 'text-slate-400 hover:text-slate-200'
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
