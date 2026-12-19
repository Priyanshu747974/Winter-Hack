import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRight, CheckCircle2, Info, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { contactApi } from '../api/services/contactApi';
import { riderApi } from '../api/services/riderApi';
import { Button, Card, CardHeader } from '../components/common/Card';
import { useRider } from '../context/RiderContext';
import { useZonesQuery } from '../hooks/useBackendStatus';
import {
  nameSchema,
  normalizePhone,
  optionalEmailSchema,
  optionalPhoneSchema,
  PHONE_ERROR_MESSAGE,
  phoneSchema,
  ridingSpeedSchema,
} from '../utils/validation';

const registerSchema = z
  .object({
    display_name: nameSchema,
    phone: phoneSchema,
    language: z.enum(['hi', 'en']),
    riding_speed_kmh: ridingSpeedSchema,
    home_zone_id: z.string().optional(),
    tc_name: z.string().trim().max(80, 'Name must be 80 characters or fewer').optional(),
    tc_phone: optionalPhoneSchema,
    tc_email: optionalEmailSchema,
    tc_consent: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    const hasAnyContact = Boolean(data.tc_name || data.tc_phone || data.tc_email);
    if (!hasAnyContact) return;
    if (!data.tc_name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['tc_name'],
        message: 'Contact name is required when adding a trusted contact',
      });
    }
    if (!data.tc_phone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['tc_phone'],
        message: 'Contact phone number is required for safety SMS alerts',
      });
    } else if (normalizePhone(data.tc_phone) === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['tc_phone'],
        message: PHONE_ERROR_MESSAGE,
      });
    }
    if (!data.tc_consent) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['tc_consent'],
        message: 'Please confirm this person agreed to receive safety alerts',
      });
    }
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export function OnboardingPage() {
  const navigate = useNavigate();
  const zonesQuery = useZonesQuery();
  const { saveAuthenticatedRider, setActiveLocation } = useRider();
  const [submitting, setSubmitting] = useState(false);
  const [createdName, setCreatedName] = useState<string | null>(null);

  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    mode: 'onTouched',
    defaultValues: {
      display_name: '',
      phone: '',
      language: 'hi',
      riding_speed_kmh: 30,
      home_zone_id: '',
      tc_name: '',
      tc_phone: '',
      tc_email: '',
      tc_consent: false,
    },
  });

  const onRegister = async (values: RegisterFormValues) => {
    setSubmitting(true);
    try {
      const normalizedContactPhone = values.tc_phone ? normalizePhone(values.tc_phone) : null;
      const hasContact = Boolean(values.tc_name && normalizedContactPhone);

      const created = await riderApi.createRider({
        display_name: values.display_name,
        phone: values.phone,
        language: values.language,
        riding_speed_kmh: values.riding_speed_kmh,
        home_zone_id: values.home_zone_id || null,
        trusted_contact: hasContact
          ? {
              name: values.tc_name!,
              phone: normalizedContactPhone!,
              email: values.tc_email || null,
            }
          : null,
      });

      if (!created.access_token) {
        toast.error('Could not complete sign-in. Please try again.');
        return;
      }

      saveAuthenticatedRider(created, created.access_token);

      if (values.home_zone_id && zonesQuery.data) {
        const home = zonesQuery.data.find((z) => z.id === values.home_zone_id);
        if (home) {
          setActiveLocation({ name: home.name, lat: home.lat, lon: home.lon, zoneId: home.id });
        }
      }

      if (hasContact && values.tc_consent) {
        try {
          await contactApi.create({
            name: values.tc_name!,
            channel: 'sms',
            phone: normalizedContactPhone!,
            email: values.tc_email || null,
            notify_on: ['missed_checkin', 'inactivity', 'manual_sos'],
            consent: true,
          });
        } catch (contactErr) {
          toast.warning(
            `Profile created, but trusted contact could not be saved: ${getErrorMessage(contactErr)}`,
          );
        }
      }

      setCreatedName(created.display_name);
      toast.success('Welcome to Night Rider!');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (createdName) {
    return (
      <div className="mx-auto max-w-lg py-8">
        <Card className="border-[#B2DFC5] bg-[#E7F5ED]">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#157347]" />
            <div>
              <h1 className="text-xl font-bold text-[#171918]">Welcome, {createdName}!</h1>
              <p className="mt-1.5 text-sm text-[#3F4441]">
                Your rider profile is saved and you&apos;re signed in on this device.
              </p>
              <p className="mt-2 text-xs text-[#5A5E5B]">
                Manage up to 3 emergency contacts anytime under <strong>Trusted Contacts</strong>.
              </p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Button onClick={() => navigate('/dashboard')}>
                  Go to Dashboard <ArrowRight className="h-4 w-4" />
                </Button>
                <Button variant="secondary" onClick={() => navigate('/contacts')}>
                  Trusted Contacts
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
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Create Your Rider Profile</h1>
        <p className="mt-1 text-sm text-[#5A5E5B]">
          Set up your preferences and emergency contact to receive alerts and safety check-ins.
        </p>
      </div>

      <Card>
        <CardHeader title="Rider Details" subtitle="All fields marked with * are required." />
        <form onSubmit={form.handleSubmit(onRegister)} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="display_name" className="mb-1.5 block text-xs font-medium text-[#3F4441]">
                Full Name *
              </label>
              <input
                id="display_name"
                {...form.register('display_name')}
                maxLength={80}
                placeholder="e.g. Ravi Kumar"
                className="min-h-[42px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
              />
              {form.formState.errors.display_name && (
                <p className="mt-1 text-xs text-[#B42318]">{form.formState.errors.display_name.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="phone" className="mb-1.5 block text-xs font-medium text-[#3F4441]">
                Phone Number *
              </label>
              <input
                id="phone"
                type="tel"
                inputMode="tel"
                maxLength={16}
                {...form.register('phone')}
                placeholder="+91 9876543210"
                className="min-h-[42px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
              />
              {form.formState.errors.phone && (
                <p className="mt-1 text-xs text-[#B42318]">{form.formState.errors.phone.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="language" className="mb-1.5 block text-xs font-medium text-[#3F4441]">
                Voice &amp; App Language
              </label>
              <select
                id="language"
                {...form.register('language')}
                className="min-h-[42px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
              >
                <option value="hi">हिन्दी (Hindi)</option>
                <option value="en">English</option>
              </select>
            </div>

            <div>
              <label htmlFor="riding_speed_kmh" className="mb-1.5 block text-xs font-medium text-[#3F4441]">
                Typical Riding Speed (km/h) *
              </label>
              <input
                id="riding_speed_kmh"
                type="number"
                min={5}
                max={80}
                {...form.register('riding_speed_kmh')}
                className="min-h-[42px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
              />
              {form.formState.errors.riding_speed_kmh && (
                <p className="mt-1 text-xs text-[#B42318]">
                  {form.formState.errors.riding_speed_kmh.message}
                </p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="home_zone_id" className="mb-1.5 block text-xs font-medium text-[#3F4441]">
              Home City (optional — you can search any location in India later)
            </label>
            <select
              id="home_zone_id"
              {...form.register('home_zone_id')}
              className="min-h-[42px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
            >
              <option value="">Choose later</option>
              {zonesQuery.data?.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name} ({z.city}){z.is_hill ? ' • Hill' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-3 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-4">
            <div className="flex items-start gap-2 text-xs text-[#3F4441]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0E5A4E]" />
              <span>
                Add a trusted emergency contact now (optional). If added, both <strong>name</strong> and{' '}
                <strong>phone number</strong> are required for SMS safety alerts.
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <input
                  {...form.register('tc_name')}
                  maxLength={80}
                  placeholder="Contact name"
                  aria-label="Trusted contact name"
                  className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-xs"
                />
                {form.formState.errors.tc_name && (
                  <p className="mt-1 text-[11px] text-[#B42318]">{form.formState.errors.tc_name.message}</p>
                )}
              </div>
              <div>
                <input
                  type="tel"
                  inputMode="tel"
                  maxLength={16}
                  {...form.register('tc_phone')}
                  placeholder="Contact phone (+91…)"
                  aria-label="Trusted contact phone"
                  className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-xs"
                />
                {form.formState.errors.tc_phone && (
                  <p className="mt-1 text-[11px] text-[#B42318]">{form.formState.errors.tc_phone.message}</p>
                )}
              </div>
              <div>
                <input
                  type="email"
                  maxLength={254}
                  {...form.register('tc_email')}
                  placeholder="Email (optional)"
                  aria-label="Trusted contact email"
                  className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-xs"
                />
                {form.formState.errors.tc_email && (
                  <p className="mt-1 text-[11px] text-[#B42318]">{form.formState.errors.tc_email.message}</p>
                )}
              </div>
            </div>
            <label className="flex items-start gap-2 text-xs text-[#3F4441] cursor-pointer">
              <input
                type="checkbox"
                {...form.register('tc_consent')}
                className="mt-0.5 h-4 w-4 accent-[#0E5A4E]"
              />
              <span>I confirm this contact has agreed to receive safety alerts from Night Rider.</span>
            </label>
            {form.formState.errors.tc_consent && (
              <p className="text-[11px] text-[#B42318]">{form.formState.errors.tc_consent.message}</p>
            )}
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-[#C6DDD8] bg-[#EFF6F4] p-3 text-xs text-[#2B433E]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#0E5A4E]" />
            <span>Your profile is saved securely and you&apos;ll stay signed in on this device.</span>
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={submitting}>
            {submitting ? 'Creating Profile…' : 'Create Profile & Continue'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
