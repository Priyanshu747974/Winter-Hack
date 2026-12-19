import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { KeyRound, ShieldCheck, UserPlus, CheckCircle2, ArrowRight, Info } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { riderApi } from '../api/services/riderApi';
import { Button, Card, CardHeader } from '../components/common/Card';
import { useRider } from '../context/RiderContext';
import { useZonesQuery } from '../hooks/useBackendStatus';

const registerSchema = z.object({
  display_name: z.string().trim().min(1, 'Name is required').max(80),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\+?[0-9 ]{7,20}$/.test(v), 'Enter 7–20 digits (optional +)'),
  language: z.enum(['hi', 'en']),
  riding_speed_kmh: z.coerce.number().int().min(5).max(80),
  home_zone_id: z.string().optional(),
  tc_name: z.string().trim().max(80).optional(),
  tc_phone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\+?[0-9 ]{7,20}$/.test(v), 'Enter valid phone'),
  tc_email: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'Enter valid email'),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

export function OnboardingPage() {
  const navigate = useNavigate();
  const zonesQuery = useZonesQuery();
  const { saveAuthenticatedRider, updateTokenOnly, refreshRider } = useRider();
  const [mode, setMode] = useState<'register' | 'existing'>('register');
  const [submitting, setSubmitting] = useState(false);
  const [createdBanner, setCreatedBanner] = useState<{ name: string; riderId: string } | null>(null);

  // Existing rider token claim/paste
  const [existingId, setExistingId] = useState('');
  const [existingToken, setExistingToken] = useState('');
  const [existingBusy, setExistingBusy] = useState(false);

  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      display_name: '',
      phone: '',
      language: 'hi',
      riding_speed_kmh: 30,
      home_zone_id: '',
      tc_name: '',
      tc_phone: '',
      tc_email: '',
    },
  });

  const onRegister = async (values: RegisterFormValues) => {
    setSubmitting(true);
    try {
      const hasLegacyContact = Boolean(values.tc_name);
      const created = await riderApi.createRider({
        display_name: values.display_name,
        phone: values.phone || null,
        language: values.language,
        riding_speed_kmh: values.riding_speed_kmh,
        home_zone_id: values.home_zone_id || null,
        trusted_contact: hasLegacyContact
          ? {
              name: values.tc_name!,
              phone: values.tc_phone || null,
              email: values.tc_email || null,
            }
          : null,
      });
      if (!created.access_token) {
        toast.warning('Rider created, but no access token was returned by the backend.');
        return;
      }
      saveAuthenticatedRider(created, created.access_token);
      setCreatedBanner({ name: created.display_name, riderId: created.id });
      toast.success('Rider registered. Access token saved for this browser session.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleUseExisting = async (action: 'paste' | 'claim') => {
    const id = existingId.trim();
    if (!id) {
      toast.error('Please enter your Rider ID (UUID).');
      return;
    }
    setExistingBusy(true);
    try {
      if (action === 'claim') {
        // Pre-v0.3 riders with no credential can claim a token once without Bearer
        const tokenResp = await riderApi.claimOrRotateToken(id, existingToken.trim() || undefined);
        updateTokenOnly(id, tokenResp.access_token);
        await refreshRider();
        toast.success('Access token issued and saved for this browser session.');
        navigate('/dashboard');
      } else {
        if (!existingToken.trim()) {
          toast.error('Please enter your existing access token.');
          return;
        }
        await riderApi.getRider(id);
        updateTokenOnly(id, existingToken.trim());
        await refreshRider();
        toast.success('Session updated. Protected v0.3 endpoints will use this token.');
        navigate('/dashboard');
      }
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setExistingBusy(false);
    }
  };

  if (createdBanner) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <Card className="border-emerald-500/30 bg-[#0b1f29]">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" />
            <div>
              <h1 className="text-xl font-bold text-white">Welcome, {createdBanner.name}!</h1>
              <p className="mt-2 text-sm text-slate-300">
                Your rider profile has been created on the Night Rider backend.
              </p>
              <div className="mt-4 rounded-xl border border-slate-700 bg-[#07111f] p-3 text-xs text-slate-300 space-y-1.5">
                <p>
                  <span className="text-slate-400">Rider ID:</span>{' '}
                  <code className="text-cyan-300">{createdBanner.riderId}</code>
                </p>
                <p className="text-amber-300">
                  Your one-time access token has been securely saved in{' '}
                  <strong>sessionStorage</strong> for this browser tab only. It will not be shown again and is
                  cleared when you sign out or close the tab.
                </p>
              </div>
              <p className="mt-3 text-xs text-slate-400">
                Tip: To receive safety alerts, add a consented &amp; verified trusted contact under{' '}
                <strong>Trusted Contacts</strong>.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button onClick={() => navigate('/dashboard')}>
                  Go to Dashboard
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <Button variant="secondary" onClick={() => navigate('/contacts')}>
                  Add Trusted Contacts
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Rider Onboarding</h1>
        <p className="mt-1 text-sm text-slate-400">
          Register a new rider profile or reconnect with an existing Rider ID. The backend uses bearer tokens
          (not passwords).
        </p>
      </div>

      <div className="flex gap-2 rounded-xl border border-slate-800 bg-[#0b192c] p-1">
        <button
          type="button"
          onClick={() => setMode('register')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium transition cursor-pointer ${
            mode === 'register' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
          }`}
        >
          <UserPlus className="h-4 w-4" />
          New Rider
        </button>
        <button
          type="button"
          onClick={() => setMode('existing')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium transition cursor-pointer ${
            mode === 'existing' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
          }`}
        >
          <KeyRound className="h-4 w-4" />
          Existing Rider Token
        </button>
      </div>

      {mode === 'register' ? (
        <Card>
          <CardHeader
            title="Create Rider Profile"
            subtitle="Connected to POST /api/v1/riders. The returned access token is shown once and saved in sessionStorage."
          />
          <form onSubmit={form.handleSubmit(onRegister)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="display_name" className="mb-1.5 block text-xs font-medium text-slate-300">
                  Display Name *
                </label>
                <input
                  id="display_name"
                  {...form.register('display_name')}
                  placeholder="e.g. Ravi Kumar"
                  className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white placeholder:text-slate-500"
                />
                {form.formState.errors.display_name && (
                  <p className="mt-1 text-xs text-red-400">{form.formState.errors.display_name.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="phone" className="mb-1.5 block text-xs font-medium text-slate-300">
                  Phone (optional)
                </label>
                <input
                  id="phone"
                  {...form.register('phone')}
                  placeholder="+91 9876543210"
                  className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white placeholder:text-slate-500"
                />
                {form.formState.errors.phone && (
                  <p className="mt-1 text-xs text-red-400">{form.formState.errors.phone.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="language" className="mb-1.5 block text-xs font-medium text-slate-300">
                  Voice &amp; UI Language
                </label>
                <select
                  id="language"
                  {...form.register('language')}
                  className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                >
                  <option value="hi">Hindi (hi)</option>
                  <option value="en">English (en)</option>
                </select>
              </div>

              <div>
                <label htmlFor="riding_speed_kmh" className="mb-1.5 block text-xs font-medium text-slate-300">
                  Typical Riding Speed (km/h)
                </label>
                <input
                  id="riding_speed_kmh"
                  type="number"
                  min={5}
                  max={80}
                  {...form.register('riding_speed_kmh')}
                  className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                />
                {form.formState.errors.riding_speed_kmh && (
                  <p className="mt-1 text-xs text-red-400">{form.formState.errors.riding_speed_kmh.message}</p>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="home_zone_id" className="mb-1.5 block text-xs font-medium text-slate-300">
                Home Zone (optional)
              </label>
              <select
                id="home_zone_id"
                {...form.register('home_zone_id')}
                className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
              >
                <option value="">Select later</option>
                {zonesQuery.data?.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name} ({z.city}){z.is_hill ? ' • Hill' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#081526] p-4 space-y-3">
              <div className="flex items-start gap-2 text-xs text-slate-400">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                <span>
                  Optional legacy contact stored on the rider profile (v0.2 compatibility). For v0.3 safety
                  check-in alerts, you will add consented contacts on the <strong>Trusted Contacts</strong>{' '}
                  page.
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  {...form.register('tc_name')}
                  placeholder="Contact name"
                  aria-label="Trusted contact name"
                  className="min-h-[40px] rounded-xl border border-slate-700 bg-[#07111f] px-3 text-xs text-white placeholder:text-slate-500"
                />
                <input
                  {...form.register('tc_phone')}
                  placeholder="Contact phone"
                  aria-label="Trusted contact phone"
                  className="min-h-[40px] rounded-xl border border-slate-700 bg-[#07111f] px-3 text-xs text-white placeholder:text-slate-500"
                />
                <input
                  {...form.register('tc_email')}
                  placeholder="Contact email"
                  aria-label="Trusted contact email"
                  className="min-h-[40px] rounded-xl border border-slate-700 bg-[#07111f] px-3 text-xs text-white placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-cyan-500/25 bg-cyan-950/20 p-3 text-xs text-cyan-200">
              <ShieldCheck className="h-4 w-4 shrink-0 text-cyan-400" />
              <span>Your bearer token is stored only in browser sessionStorage and cleared on logout.</span>
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? 'Creating Rider…' : 'Register Rider'}
            </Button>
          </form>
        </Card>
      ) : (
        <Card>
          <CardHeader
            title="Existing Rider Access Token"
            subtitle="POST /api/v1/riders/{id}/access-token allows a first claim only for pre-v0.3 riders, or rotation using the current Bearer token."
          />
          <div className="space-y-4">
            <div>
              <label htmlFor="existing_id" className="mb-1.5 block text-xs font-medium text-slate-300">
                Rider ID (UUID) *
              </label>
              <input
                id="existing_id"
                value={existingId}
                onChange={(e) => setExistingId(e.target.value)}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 font-mono text-sm text-white placeholder:text-slate-500"
              />
            </div>
            <div>
              <label htmlFor="existing_token" className="mb-1.5 block text-xs font-medium text-slate-300">
                Current Access Token (optional only for first claim on pre-v0.3 riders)
              </label>
              <input
                id="existing_token"
                type="password"
                value={existingToken}
                onChange={(e) => setExistingToken(e.target.value)}
                placeholder="nrt_..."
                className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 font-mono text-sm text-white placeholder:text-slate-500"
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => handleUseExisting('paste')} disabled={existingBusy}>
                Use Existing Token
              </Button>
              <Button variant="secondary" onClick={() => handleUseExisting('claim')} disabled={existingBusy}>
                Claim / Rotate Token
              </Button>
            </div>
            <p className="text-xs text-slate-400">
              Note: Night Rider v0.3 cannot regenerate a lost token without the current token. If you lost it,
              please register a new rider profile.
            </p>
          </div>
        </Card>
      )}
    </div>
  );
}
