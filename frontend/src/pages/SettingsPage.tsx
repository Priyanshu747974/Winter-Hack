import { useState } from 'react';
import { KeyRound, LogOut, Save, Server, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { API_BASE_URL, getStoredToken } from '../api/client';
import { getErrorMessage } from '../api/errors';
import { riderApi } from '../api/services/riderApi';
import type { Language } from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { EMERGENCY_DISCLAIMER } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { useHealthQuery, useIntegrationsStatusQuery, useZonesQuery } from '../hooks/useBackendStatus';

export function SettingsPage() {
  const navigate = useNavigate();
  const {
    rider,
    riderId,
    hasToken,
    language,
    setLanguage,
    updateRiderProfile,
    updateTokenOnly,
    logout,
  } = useRider();
  const health = useHealthQuery();
  const integrations = useIntegrationsStatusQuery();
  const zones = useZonesQuery();

  const [displayName, setDisplayName] = useState(rider?.display_name ?? '');
  const [phone, setPhone] = useState(rider?.phone ?? '');
  const [speed, setSpeed] = useState(rider?.riding_speed_kmh ?? 30);
  const [homeZone, setHomeZone] = useState(rider?.home_zone_id ?? '');
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);

  const handleSaveProfile = async () => {
    if (!riderId) return;
    setSaving(true);
    try {
      const updated = await riderApi.updateRider(riderId, {
        display_name: displayName.trim() || undefined,
        phone: phone.trim() || null,
        language,
        riding_speed_kmh: speed,
        home_zone_id: homeZone || null,
      });
      updateRiderProfile(updated);
      toast.success('Rider profile updated.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRotateToken = async () => {
    if (!riderId) return;
    const current = getStoredToken();
    if (!current) {
      toast.error('Current token is required to rotate.');
      return;
    }
    setRotating(true);
    try {
      const resp = await riderApi.claimOrRotateToken(riderId, current);
      updateTokenOnly(riderId, resp.access_token);
      toast.success('Access token rotated. Old token is now invalidated.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setRotating(false);
    }
  };

  const handleLogout = () => {
    logout();
    toast.info('Signed out. Token cleared from sessionStorage.');
    navigate('/');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Settings &amp; System Status</h1>
        <p className="mt-1 text-sm text-slate-400">
          Manage your rider profile, language preference, session token, and inspect backend integrations.
        </p>
      </div>

      {/* Language */}
      <Card>
        <CardHeader title="Language Preference" subtitle="Controls UI labels and voice warning requests" />
        <div className="flex gap-3">
          {(['en', 'hi'] as Language[]).map((lng) => (
            <button
              key={lng}
              type="button"
              onClick={() => setLanguage(lng)}
              className={`min-h-[42px] rounded-xl border px-5 text-sm font-semibold cursor-pointer ${
                language === lng
                  ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-700 bg-[#07111f] text-slate-300'
              }`}
            >
              {lng === 'en' ? 'English (en)' : 'हिन्दी (hi)'}
            </button>
          ))}
        </div>
      </Card>

      {/* Rider profile */}
      {rider && (
        <Card>
          <CardHeader title="Rider Profile" subtitle={`ID: ${rider.id}`} />
          <div className="grid gap-4 sm:grid-cols-2 text-xs">
            <div>
              <label htmlFor="set-name" className="mb-1 block font-medium text-slate-300">
                Display Name
              </label>
              <input
                id="set-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="set-phone" className="mb-1 block font-medium text-slate-300">
                Phone
              </label>
              <input
                id="set-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="set-speed" className="mb-1 block font-medium text-slate-300">
                Riding Speed (km/h)
              </label>
              <input
                id="set-speed"
                type="number"
                min={5}
                max={80}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="set-zone" className="mb-1 block font-medium text-slate-300">
                Home Zone
              </label>
              <select
                id="set-zone"
                value={homeZone}
                onChange={(e) => setHomeZone(e.target.value)}
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
              >
                <option value="">None</option>
                {zones.data?.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name} ({z.city})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button onClick={handleSaveProfile} disabled={saving}>
              <Save className="h-4 w-4" />
              {saving ? 'Saving…' : 'Save Profile'}
            </Button>
            {hasToken && (
              <Button variant="secondary" onClick={handleRotateToken} disabled={rotating}>
                <KeyRound className="h-4 w-4" />
                {rotating ? 'Rotating…' : 'Rotate Access Token'}
              </Button>
            )}
            <Button variant="danger" onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
              Sign Out &amp; Clear Token
            </Button>
          </div>
        </Card>
      )}

      {/* Backend status */}
      <Card>
        <CardHeader
          title="Backend & AWS Integration Status"
          subtitle={`Configured API Base: ${API_BASE_URL}`}
          action={<Server className="h-5 w-5 text-cyan-400" />}
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3">
            <p className="text-slate-400">API / DB Health</p>
            <p className="mt-1 font-semibold text-white">
              {health.data ? `${health.data.status} / db: ${health.data.db}` : 'Unavailable'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3">
            <p className="text-slate-400">Backend Version</p>
            <p className="mt-1 font-semibold text-cyan-300">{health.data?.version ?? '—'}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3">
            <p className="text-slate-400">AWS Mode / Polly</p>
            <p className="mt-1 font-semibold text-white">
              {integrations.data ? `${integrations.data.aws_mode.toUpperCase()} / ${integrations.data.polly}` : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3">
            <p className="text-slate-400">SNS / Audio Storage</p>
            <p className="mt-1 font-semibold text-white">
              {integrations.data ? `${integrations.data.sns} / ${integrations.data.audio_storage}` : '—'}
            </p>
          </div>
        </div>
        {integrations.data && (
          <p className="mt-3 text-[11px] text-slate-400">
            Region: {integrations.data.aws_region} • Voice: {integrations.data.polly_voice} • Scheduler:{' '}
            {integrations.data.scheduler} • Manual SOS Notifier: {integrations.data.alert_notifier}
          </p>
        )}
      </Card>

      <div className="flex items-start gap-3 rounded-2xl border border-amber-500/25 bg-amber-950/20 p-4 text-xs text-amber-100/90">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <p>{EMERGENCY_DISCLAIMER[language]}</p>
      </div>
    </div>
  );
}
