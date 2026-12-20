import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { CheckCircle2, Clock, Mail, Phone, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { contactApi } from '../api/services/contactApi';
import type { ContactChannel, NotifyOn } from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { AuthRequiredCard, EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { NOTIFY_ON_OPTIONS } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { nameSchema, optionalEmailSchema, phoneSchema } from '../utils/validation';

const contactSchema = z
  .object({
    name: nameSchema,
    relationship: z.string().trim().max(40, 'Max 40 characters').optional(),
    channel: z.enum(['sms', 'email']),
    phone: phoneSchema,
    email: optionalEmailSchema,
    notify_on: z
      .array(z.enum(['missed_checkin', 'inactivity', 'manual_sos']))
      .min(1, 'Select at least one alert event'),
    consent: z.boolean().refine((v) => v === true, 'Confirm this person agreed to receive safety alerts'),
  })
  .superRefine((data, ctx) => {
    if (data.channel === 'email' && !data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'Email address is required when Email alerts are selected',
      });
    }
  });

type ContactFormValues = z.infer<typeof contactSchema>;

export function TrustedContactsPage() {
  const queryClient = useQueryClient();
  const { hasToken, language } = useRider();

  const form = useForm<ContactFormValues>({
    resolver: zodResolver(contactSchema),
    mode: 'onTouched',
    defaultValues: {
      name: '',
      relationship: '',
      channel: 'sms',
      phone: '',
      email: '',
      notify_on: ['missed_checkin', 'inactivity', 'manual_sos'],
      consent: false,
    },
  });

  const channel = form.watch('channel');
  const notifyOn = form.watch('notify_on');

  const contactsQuery = useQuery({
    queryKey: ['contacts', 'list'],
    queryFn: contactApi.list,
    enabled: hasToken,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['contacts'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['safety'] });
  };

  const createMutation = useMutation({
    mutationFn: (values: ContactFormValues) =>
      contactApi.create({
        name: values.name,
        relationship: values.relationship || null,
        channel: values.channel as ContactChannel,
        phone: values.phone,
        email: values.email || null,
        notify_on: values.notify_on as NotifyOn[],
        consent: values.consent,
      }),
    onSuccess: (created) => {
      form.reset({
        name: '',
        relationship: '',
        channel: 'sms',
        phone: '',
        email: '',
        notify_on: ['missed_checkin', 'inactivity', 'manual_sos'],
        consent: false,
      });
      toast.success(
        created.verification_status === 'pending_confirmation'
          ? 'Contact added. Ask them to confirm the verification message.'
          : 'Trusted contact added.',
      );
      refresh();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => contactApi.remove(id),
    onSuccess: () => {
      toast.success('Trusted contact removed.');
      refresh();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const refreshVerifyMutation = useMutation({
    mutationFn: (id: string) => contactApi.refreshVerification(id),
    onSuccess: (c) => {
      toast.info(`Verification status: ${c.verification_status.replace('_', ' ')}`);
      refresh();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const resendVerifyMutation = useMutation({
    mutationFn: (id: string) => contactApi.resendVerification(id),
    onSuccess: () => {
      toast.success('Verification request sent.');
      refresh();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const testMutation = useMutation({
    mutationFn: (id: string) => contactApi.sendTest(id),
    onSuccess: () => {
      toast.success('Test alert sent.');
      refresh();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, is_active }: { id: string; is_active: boolean }) =>
      contactApi.update(id, { is_active }),
    onSuccess: () => {
      toast.success('Contact preference updated.');
      refresh();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const toggleEvent = (ev: NotifyOn) => {
    const next = notifyOn.includes(ev) ? notifyOn.filter((x) => x !== ev) : [...notifyOn, ev];
    form.setValue('notify_on', next, { shouldValidate: true });
  };

  const count = contactsQuery.data?.length ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Trusted Contacts</h1>
        <p className="mt-1 text-sm text-[#5A5E5B]">
          Add up to 3 emergency contacts for missed check-in, inactivity, or SOS alerts.
        </p>
      </div>

      {!hasToken ? (
        <AuthRequiredCard />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader
              title={`Add Contact (${count}/3)`}
              subtitle="A valid phone number is required for SMS alerts."
            />
            <form
              onSubmit={form.handleSubmit((values) => createMutation.mutate(values))}
              noValidate
              className="space-y-3.5 text-xs"
            >
              <div>
                <label htmlFor="tc-name" className="mb-1 block font-medium text-[#3F4441]">
                  Name *
                </label>
                <input
                  id="tc-name"
                  maxLength={80}
                  {...form.register('name')}
                  placeholder="e.g. Amit (Brother)"
                  className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                />
                {form.formState.errors.name && (
                  <p className="mt-1 text-[11px] text-[#B42318]">{form.formState.errors.name.message}</p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="tc-rel" className="mb-1 block font-medium text-[#3F4441]">
                    Relationship
                  </label>
                  <input
                    id="tc-rel"
                    maxLength={40}
                    {...form.register('relationship')}
                    placeholder="brother / parent"
                    className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="tc-channel" className="mb-1 block font-medium text-[#3F4441]">
                    Primary Channel
                  </label>
                  <select
                    id="tc-channel"
                    {...form.register('channel')}
                    className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                  >
                    <option value="sms">SMS</option>
                    <option value="email">Email</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="tc-phone" className="mb-1 block font-medium text-[#3F4441]">
                  Phone Number *
                </label>
                <input
                  id="tc-phone"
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
                <label htmlFor="tc-email" className="mb-1 block font-medium text-[#3F4441]">
                  Email {channel === 'email' ? '*' : '(optional)'}
                </label>
                <input
                  id="tc-email"
                  type="email"
                  maxLength={254}
                  {...form.register('email')}
                  placeholder="contact@example.com"
                  className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white px-3 text-sm"
                />
                {form.formState.errors.email && (
                  <p className="mt-1 text-[11px] text-[#B42318]">{form.formState.errors.email.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <p className="font-medium text-[#3F4441]">Notify On *</p>
                <div className="space-y-1.5 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
                  {NOTIFY_ON_OPTIONS.map((opt) => (
                    <label key={opt.value} className="flex items-center gap-2 text-[#171918] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={notifyOn.includes(opt.value)}
                        onChange={() => toggleEvent(opt.value)}
                        className="h-4 w-4 accent-[#0E5A4E]"
                      />
                      <span>{language === 'hi' ? opt.labelHi : opt.labelEn}</span>
                    </label>
                  ))}
                </div>
                {form.formState.errors.notify_on && (
                  <p className="text-[11px] text-[#B42318]">{form.formState.errors.notify_on.message}</p>
                )}
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  {...form.register('consent')}
                  className="mt-0.5 h-4 w-4 accent-[#0E5A4E]"
                />
                <span className="text-[#3F4441]">
                  I confirm this person has agreed to receive safety notifications from Night Rider.
                </span>
              </label>
              {form.formState.errors.consent && (
                <p className="text-[11px] text-[#B42318]">{form.formState.errors.consent.message}</p>
              )}

              <Button type="submit" className="w-full" disabled={count >= 3 || createMutation.isPending}>
                <Plus className="h-4 w-4" />
                {createMutation.isPending ? 'Adding…' : count >= 3 ? 'Limit Reached (3/3)' : 'Add Contact'}
              </Button>
            </form>
          </Card>

          <div className="lg:col-span-7 space-y-3">
            {contactsQuery.isLoading ? (
              <LoadingState label="Loading contacts..." />
            ) : contactsQuery.isError ? (
              <ErrorBanner error={contactsQuery.error} onRetry={() => contactsQuery.refetch()} />
            ) : !contactsQuery.data || contactsQuery.data.length === 0 ? (
              <EmptyState
                title="No trusted contacts added yet"
                description="Add at least one emergency contact so Night Rider can reach them when needed."
              />
            ) : (
              contactsQuery.data.map((c) => {
                const isReady =
                  c.verification_status === 'verified' || c.verification_status === 'not_required';
                const statusLabel =
                  c.verification_status === 'not_required'
                    ? 'Active'
                    : c.verification_status.replace('_', ' ');
                return (
                  <Card key={c.id}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold text-[#171918]">{c.name}</span>
                          {c.relationship && (
                            <span className="text-xs text-[#5A5E5B]">({c.relationship})</span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              isReady
                                ? 'border-[#B2DFC5] bg-[#E7F5ED] text-[#14653A]'
                                : 'border-[#F3CE85] bg-[#FEF3DD] text-[#925400]'
                            }`}
                          >
                            {isReady ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                            {statusLabel}
                          </span>
                        </div>
                        <p className="flex items-center gap-1.5 text-xs text-[#3F4441]">
                          {c.channel === 'sms' ? (
                            <Phone className="h-3.5 w-3.5 text-[#0E5A4E]" />
                          ) : (
                            <Mail className="h-3.5 w-3.5 text-[#0E5A4E]" />
                          )}
                          <span className="uppercase">{c.channel}</span> •{' '}
                          <code className="font-mono">{c.destination_masked}</code>
                        </p>
                        {c.channel === 'email' && c.phone_masked && (
                          <p className="flex items-center gap-1.5 text-xs text-[#5A5E5B]">
                            <Phone className="h-3.5 w-3.5 text-[#78716C]" />
                            SMS: <code className="font-mono">{c.phone_masked}</code>
                          </p>
                        )}
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {c.notify_on.map((ev) => (
                            <span
                              key={ev}
                              className="rounded bg-[#ECEAE3] px-2 py-0.5 text-[10px] text-[#3F4441]"
                            >
                              {ev.replace('_', ' ')}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => toggleActiveMutation.mutate({ id: c.id, is_active: !c.is_active })}
                        >
                          {c.is_active ? 'Disable' : 'Enable'}
                        </Button>
                        {c.channel === 'email' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={refreshVerifyMutation.isPending}
                            onClick={() => refreshVerifyMutation.mutate(c.id)}
                            title="Refresh verification status"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {!isReady && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={resendVerifyMutation.isPending}
                            onClick={() => resendVerifyMutation.mutate(c.id)}
                          >
                            Resend
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={!isReady || testMutation.isPending}
                          onClick={() => testMutation.mutate(c.id)}
                        >
                          <Send className="h-3.5 w-3.5" /> Test
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          aria-label={`Remove ${c.name}`}
                          onClick={() => deleteMutation.mutate(c.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
