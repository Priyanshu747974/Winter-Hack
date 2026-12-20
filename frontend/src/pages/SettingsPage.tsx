import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { LogOut, Save, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { riderApi } from '../api/services/riderApi';
import type { Language } from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { EMERGENCY_DISCLAIMER } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { useZonesQuery } from '../hooks/useBackendStatus';
import { nameSchema, optionalPinSchema, phoneSchema } from '../utils/validation';

const profileSchema = z.object({
  display_name: nameSchema,
  phone: phoneSchema,
  pin: optionalPinSchema,
  home_zone_id: z.string().optional(),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export function SettingsPage() {
  const navigate = useNavigate();
  const { rider, riderId, language, setLanguage, updateRiderProfile, logout } = useRider();
  const zones = useZonesQuery();
  const [saving, setSaving] = useState(false);

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    mode: 'onTouched',
    defaultValues: {
      display_name: rider?.display_name ?? '',
      phone: rider?.phone ?? '',
      pin: '',
      home_zone_id: rider?.home_zone_id ?? '',
    },
  });

  useEffect(() => {
    if (!rider) return;
    form.reset({
      display_name: rider.display_name,
      phone: rider.phone ?? '',
      pin: '',
      home_zone_id: rider.home_zone_id ?? '',
    });
  }, [rider, form]);

  const handleSaveProfile = async (values: ProfileFormValues) => {
    if (!riderId) return;
    setSaving(true);
    try {
      const updated = await riderApi.updateRider(riderId, {
        display_name: values.display_name,
        phone: values.phone,
        pin: values.pin || undefined,
        language,
        home_zone_id: values.home_zone_id || null,
      });
      updateRiderProfile(updated);
      form.setValue('pin', '');
      toast.success('Profile updated.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => {
    logout();
    toast.info('Signed out.');
    navigate('/');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Settings</h1>
        <p className="mt-1 text-sm text-[#5A5E5B]">
          Manage your profile, home city, sign-in PIN, and language preference. Safe speed limits are now
          recommended automatically from live road conditions.
        </p>
      </div>

      <Card>
        <CardHeader title="Language Preference" subtitle="Controls app labels and voice warnings" />
        <div className="flex gap-2.5">
          {(['en', 'hi'] as Language[]).map((lng) => (
            <button
              key={lng}
              type="button"
              onClick={async () => {
                setLanguage(lng);
                if (riderId) {
                  try {
                    const updated = await riderApi.updateRider(riderId, { language: lng });
                    updateRiderProfile(updated);
                  } catch {
                    // keep local language choice even if offline
                  }
                }
              }}
              className={`min-h-[40px] rounded-lg border px-5 text-sm font-medium cursor-pointer ${
                language === lng
                  ? 'border-[#0E5A4E] bg-[#0E5A4E] text-white'
                  : 'border-[#D6D3C9] bg-white text-[#171918] hover:bg-[#F4F3EF]'
              }`}
            >
              {lng === 'en' ? 'English' : 'हिन्दी'}
            </button>
          ))}
        </div>
      </Card>

      {rider && (
        <Card>
          <CardHeader title="Rider Profile" subtitle="Keep your phone number updated for safety alerts" />
          <form onSubmit={form.handleSubmit(handleSaveProfile)} noValidate>
            <div className="grid gap-4 sm:grid-cols-2 text-xs">
              <div>
                <label htmlFor="set-name" className="mb-1 block font-medium text-[#3F4441]">
                  Full Name *
                </label>
                <input
                  id="set-name"
                  maxLength={80}
                  {...form.register('display_name')}
                  className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                />
                {form.formState.errors.display_name && (
                  <p className="mt-1 text-[11px] text-[#B42318]">
                    {form.formState.errors.display_name.message}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="set-phone" className="mb-1 block font-medium text-[#3F4441]">
                  Phone Number *
                </label>
                <input
                  id="set-phone"
                  type="tel"
                  inputMode="tel"
                  maxLength={16}
                  {...form.register('phone')}
                  placeholder="+91 9876543210"
                  className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                />
                {form.formState.errors.phone && (
                  <p className="mt-1 text-[11px] text-[#B42318]">{form.formState.errors.phone.message}</p>
                )}
              </div>
              <div>
                <label htmlFor="set-zone" className="mb-1 block font-medium text-[#3F4441]">
                  Home City
                </label>
                <select
                  id="set-zone"
                  {...form.register('home_zone_id')}
                  className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                >
                  <option value="">None</option>
                  {zones.data?.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} ({z.city})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="set-pin" className="mb-1 block font-medium text-[#3F4441]">
                  {rider.has_pin ? 'Change Sign-In PIN (optional)' : 'Set 4–6 Digit Sign-In PIN'}
                </label>
                <input
                  id="set-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  {...form.register('pin')}
                  placeholder={rider.has_pin ? 'Leave blank to keep current PIN' : 'For signing in on other devices'}
                  className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                />
                {form.formState.errors.pin && (
                  <p className="mt-1 text-[11px] text-[#B42318]">{form.formState.errors.pin.message}</p>
                )}
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button type="submit" disabled={saving}>
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : 'Save Profile'}
              </Button>
              <Button type="button" variant="danger" onClick={handleLogout}>
                <LogOut className="h-4 w-4" /> Sign Out
              </Button>
            </div>
          </form>
        </Card>
      )}

      <div className="flex items-start gap-2.5 rounded-lg border border-[#F3CE85] bg-[#FEF3DD] px-4 py-3 text-xs text-[#704000]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B46900]" />
        <p>{EMERGENCY_DISCLAIMER[language]}</p>
      </div>
    </div>
  );
}
