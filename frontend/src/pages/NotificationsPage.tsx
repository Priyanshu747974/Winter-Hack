import { useQuery } from '@tanstack/react-query';
import { Bell, CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import { notificationApi } from '../api/services/notificationApi';
import { Button, Card, CardHeader } from '../components/common/Card';
import { AuthRequiredCard, EmptyState, ErrorBanner, LoadingState } from '../components/common/StateBanner';
import { useRider } from '../context/RiderContext';
import { formatDateTimeIST } from '../utils/format';

export function NotificationsPage() {
  const { hasToken } = useRider();

  const query = useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: () => notificationApi.list({ limit: 50 }),
    enabled: hasToken,
  });

  const statusBadge = (status: string, deliveryConfirmed: boolean) => {
    if (deliveryConfirmed || status === 'delivered') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">
          <CheckCircle2 className="h-3 w-3" /> Delivered
        </span>
      );
    }
    if (status === 'accepted') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/35 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-cyan-300">
          <CheckCircle2 className="h-3 w-3" /> Accepted (not confirmed delivered)
        </span>
      );
    }
    if (status === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-red-500/35 bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-red-300">
          <XCircle className="h-3 w-3" /> Failed
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
        <Clock className="h-3 w-3" /> {status}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Notification History</h1>
          <p className="mt-1 text-sm text-slate-400">
            Transparent delivery tracking from <code className="text-cyan-300">GET /api/v1/notifications</code>.
            Provider acceptance is distinct from confirmed email delivery.
          </p>
        </div>
        {hasToken && (
          <Button variant="secondary" size="sm" onClick={() => query.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        )}
      </div>

      {!hasToken ? (
        <AuthRequiredCard />
      ) : query.isLoading ? (
        <LoadingState label="Loading notifications..." />
      ) : query.isError ? (
        <ErrorBanner error={query.error} onRetry={() => query.refetch()} />
      ) : !query.data || query.data.length === 0 ? (
        <EmptyState
          title="No notifications recorded yet"
          description="Send a test notification from Trusted Contacts or wait for a safety check-in escalation."
        />
      ) : (
        <Card>
          <CardHeader title={`Records (${query.data.length})`} subtitle="Latest 50 events" />
          <div className="space-y-3">
            {query.data.map((n) => (
              <div
                key={n.id}
                className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-[#081526] p-4 text-xs sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Bell className="h-3.5 w-3.5 text-cyan-400" />
                    <span className="font-bold uppercase text-white">{n.type.replace('_', ' ')}</span>
                    {statusBadge(n.status, n.delivery_confirmed)}
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                      {n.channel} • {n.provider ?? '—'}
                    </span>
                  </div>
                  <p className="text-slate-300">
                    To: {n.contact_name ?? 'Contact'} ({n.destination_masked ?? 'masked'}) • Attempts:{' '}
                    {n.attempts}
                  </p>
                  <p className="text-slate-400">{n.status_note}</p>
                  {n.last_error && <p className="text-red-300">Error: {n.last_error}</p>}
                </div>
                <div className="text-right text-[11px] text-slate-400 shrink-0">
                  <p>{formatDateTimeIST(n.created_at)}</p>
                  {n.accepted_at && <p className="text-cyan-400/80">Accepted {formatDateTimeIST(n.accepted_at)}</p>}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
