import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Info,
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '../api/errors';
import { contactApi } from '../api/services/contactApi';
import type { ContactChannel, NotifyOn } from '../api/types';
import { Button, Card, CardHeader } from '../components/common/Card';
import { AuthRequiredCard, EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { NOTIFY_ON_OPTIONS } from '../constants/hazards';
import { useRider } from '../context/RiderContext';
import { useIntegrationsStatusQuery } from '../hooks/useBackendStatus';

export function TrustedContactsPage() {
  const queryClient = useQueryClient();
  const { hasToken, language } = useRider();
  const integrations = useIntegrationsStatusQuery();

  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [channel, setChannel] = useState<ContactChannel>('email');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notifyOn, setNotifyOn] = useState<NotifyOn[]>(['missed_checkin', 'inactivity', 'manual_sos']);
  const [consent, setConsent] = useState(false);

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
    mutationFn: () =>
      contactApi.create({
        name: name.trim(),
        relationship: relationship.trim() || null,
        channel,
        email: channel === 'email' ? email.trim() : null,
        phone: channel === 'sms' ? phone.trim() : null,
        notify_on: notifyOn,
        consent,
      }),
    onSuccess: (created) => {
      setName('');
      setRelationship('');
      setEmail('');
      setPhone('');
      setConsent(false);
      toast.success(
        `Trusted contact added (verification status: ${created.verification_status}).`,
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
      toast.info(`Verification status: ${c.verification_status}`);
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
    onSuccess: (res) => {
      toast.success(
        `Test notification status: ${res.notification.status} (delivery confirmed: ${res.notification.delivery_confirmed ? 'yes' : 'no'}).`,
      );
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
    setNotifyOn((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]));
  };

  const count = contactsQuery.data?.length ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Trusted Contacts</h1>
        <p className="mt-1 text-sm text-slate-400">
          Add up to 3 consented contacts for missed check-in, inactivity, or manual SOS alerts.
        </p>
      </div>

      {integrations.data?.aws_mode === 'mock' && (
        <div className="flex items-start gap-3 rounded-2xl border border-cyan-500/30 bg-cyan-950/20 p-4 text-xs text-cyan-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
          <p>
            Backend is running in <strong>AWS MOCK mode</strong>. New email contacts may be auto-confirmed
            for local testing. MOCK confirmation is <strong>not</strong> proof of real-world email delivery.
          </p>
        </div>
      )}

      {!hasToken ? (
        <AuthRequiredCard />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Add Form */}
          <Card className="lg:col-span-5">
            <CardHeader
              title={`Add Trusted Contact (${count}/3)`}
              subtitle="Explicit rider consent is required."
            />
            <div className="space-y-3.5 text-xs">
              <div>
                <label htmlFor="tc-name" className="mb-1 block font-medium text-slate-300">
                  Name *
                </label>
                <input
                  id="tc-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Amit (Brother)"
                  className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="tc-rel" className="mb-1 block font-medium text-slate-300">
                    Relationship
                  </label>
                  <input
                    id="tc-rel"
                    value={relationship}
                    onChange={(e) => setRelationship(e.target.value)}
                    placeholder="brother / parent"
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                  />
                </div>
                <div>
                  <label htmlFor="tc-channel" className="mb-1 block font-medium text-slate-300">
                    Channel
                  </label>
                  <select
                    id="tc-channel"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as ContactChannel)}
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                  >
                    <option value="email">Email (default)</option>
                    <option value="sms">SMS (requires backend DLT enable)</option>
                  </select>
                </div>
              </div>

              {channel === 'email' ? (
                <div>
                  <label htmlFor="tc-email" className="mb-1 block font-medium text-slate-300">
                    Email *
                  </label>
                  <input
                    id="tc-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="contact@example.com"
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="tc-phone" className="mb-1 block font-medium text-slate-300">
                    Phone (E.164 format) *
                  </label>
                  <input
                    id="tc-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919876543210"
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#07111f] px-3 text-sm text-white"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <p className="font-medium text-slate-300">Notify On</p>
                <div className="space-y-1.5 rounded-xl border border-slate-800 bg-[#081526] p-3">
                  {NOTIFY_ON_OPTIONS.map((opt) => (
                    <label key={opt.value} className="flex items-center gap-2 cursor-pointer text-slate-200">
                      <input
                        type="checkbox"
                        checked={notifyOn.includes(opt.value)}
                        onChange={() => toggleEvent(opt.value)}
                        className="h-4 w-4 accent-cyan-500"
                      />
                      <span>{language === 'hi' ? opt.labelHi : opt.labelEn}</span>
                    </label>
                  ))}
                </div>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-[#081526] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-cyan-500"
                />
                <span className="text-slate-300">
                  I confirm this person has agreed to receive safety notifications from Night Rider.
                </span>
              </label>

              <Button
                className="w-full"
                onClick={() => createMutation.mutate()}
                disabled={
                  !name.trim() ||
                  !consent ||
                  notifyOn.length === 0 ||
                  (channel === 'email' ? !email.trim() : !phone.trim()) ||
                  count >= 3 ||
                  createMutation.isPending
                }
              >
                <Plus className="h-4 w-4" />
                {createMutation.isPending ? 'Adding…' : 'Add Contact'}
              </Button>
            </div>
          </Card>

          {/* List */}
          <div className="lg:col-span-7 space-y-4">
            {contactsQuery.isLoading ? (
              <LoadingState label="Loading trusted contacts..." />
            ) : contactsQuery.isError ? (
              <ErrorBanner error={contactsQuery.error} onRetry={() => contactsQuery.refetch()} />
            ) : !contactsQuery.data || contactsQuery.data.length === 0 ? (
              <EmptyState
                title="No trusted contacts added yet"
                description="Add at least one consented contact so Night Rider can notify them if you miss a safety check-in."
              />
            ) : (
              contactsQuery.data.map((c) => {
                const isVerified = c.verification_status === 'verified';
                return (
                  <Card key={c.id}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-white">{c.name}</span>
                          {c.relationship && (
                            <span className="text-xs text-slate-400">({c.relationship})</span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              isVerified
                                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {isVerified ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <Clock className="h-3 w-3" />
                            )}
                            {c.verification_status}
                          </span>
                        </div>
                        <p className="flex items-center gap-1.5 text-xs text-slate-300">
                          <Mail className="h-3.5 w-3.5 text-cyan-400" />
                          <span className="uppercase">{c.channel}</span> •{' '}
                          <code>{c.destination_masked}</code>
                        </p>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {c.notify_on.map((ev) => (
                            <span
                              key={ev}
                              className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300"
                            >
                              {ev.replace('_', ' ')}
                            </span>
                          ))}
                        </div>
                        {c.note && <p className="text-[11px] text-amber-200/80 pt-1">{c.note}</p>}
                      </div>

                      <div className="flex flex-wrap gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => toggleActiveMutation.mutate({ id: c.id, is_active: !c.is_active })}
                        >
                          {c.is_active ? 'Disable' : 'Enable'}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => refreshVerifyMutation.mutate(c.id)}
                          title="Refresh verification status"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </Button>
                        {!isVerified && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => resendVerifyMutation.mutate(c.id)}
                          >
                            Resend
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={!isVerified || testMutation.isPending}
                          onClick={() => testMutation.mutate(c.id)}
                        >
                          <Send className="h-3.5 w-3.5" />
                          Test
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
