import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { LoadingState } from '../components/common/StateBanner';
import { AppShell } from '../components/layout/AppShell';
import { LandingPage } from '../pages/LandingPage';

const OnboardingPage = lazy(() =>
  import('../pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage })),
);
const DashboardPage = lazy(() =>
  import('../pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const RoutePlannerPage = lazy(() =>
  import('../pages/RoutePlannerPage').then((m) => ({ default: m.RoutePlannerPage })),
);
const WeatherRiskPage = lazy(() =>
  import('../pages/WeatherRiskPage').then((m) => ({ default: m.WeatherRiskPage })),
);
const ShiftPlannerPage = lazy(() =>
  import('../pages/ShiftPlannerPage').then((m) => ({ default: m.ShiftPlannerPage })),
);
const SafetyPage = lazy(() =>
  import('../pages/SafetyPage').then((m) => ({ default: m.SafetyPage })),
);
const HazardReportsPage = lazy(() =>
  import('../pages/HazardReportsPage').then((m) => ({ default: m.HazardReportsPage })),
);
const TrustedContactsPage = lazy(() =>
  import('../pages/TrustedContactsPage').then((m) => ({ default: m.TrustedContactsPage })),
);
const NotificationsPage = lazy(() =>
  import('../pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const DetectionEventsPage = lazy(() =>
  import('../pages/DetectionEventsPage').then((m) => ({ default: m.DetectionEventsPage })),
);
const SettingsPage = lazy(() =>
  import('../pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

function LazyPage({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<LoadingState label="Loading page..." />}>{children}</Suspense>;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route element={<AppShell />}>
          <Route path="/onboarding" element={<LazyPage><OnboardingPage /></LazyPage>} />
          <Route path="/dashboard" element={<LazyPage><DashboardPage /></LazyPage>} />
          <Route path="/routes" element={<LazyPage><RoutePlannerPage /></LazyPage>} />
          <Route path="/weather" element={<LazyPage><WeatherRiskPage /></LazyPage>} />
          <Route path="/shifts" element={<LazyPage><ShiftPlannerPage /></LazyPage>} />
          <Route path="/safety" element={<LazyPage><SafetyPage /></LazyPage>} />
          <Route path="/hazards" element={<LazyPage><HazardReportsPage /></LazyPage>} />
          <Route path="/contacts" element={<LazyPage><TrustedContactsPage /></LazyPage>} />
          <Route path="/notifications" element={<LazyPage><NotificationsPage /></LazyPage>} />
          <Route path="/detections" element={<LazyPage><DetectionEventsPage /></LazyPage>} />
          <Route path="/settings" element={<LazyPage><SettingsPage /></LazyPage>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
