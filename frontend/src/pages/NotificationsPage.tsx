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
        <span className="inline-flex items-center gap-1 rounded-full border border-[#B2DFC5] bg-[#E7F5ED] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#14653A]">
          <CheckCircle2 className="h-3 w-3" /> Delivered
        </span>
      );
    }
    if (status === 'accepted') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#C6DDD8] bg-[#EFF6F4] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#0E5A4E]">
          <CheckCircle2 className="h-3 w-3" /> Sent
        </span>
      );
    }
    if (status === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#F4B4AE] bg-[#FEECEB] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#A61B11]">
          <XCircle className="h-3 w-3" /> Failed
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#F3CE85] bg-[#FEF3DD] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#925400]">
        <Clock className="h-3 w-3" /> {status}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">Notification History</h1>
          <p className="mt-1 text-sm text-[#5A5E5B]">Track safety alerts sent to your trusted contacts.</p>
        </div>
        {hasToken && (
          <Button variant="secondary" size="sm" onClick={() => query.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        )}
      </div>

      {!hasToken ? (
        <AuthRequiredCard />
      ) : query.isLoading ? (
        <LoadingState label="Loading alerts..." />
      ) : query.isError ? (
        <ErrorBanner error={query.error} onRetry={() => query.refetch()} />
      ) : !query.data || query.data.length === 0 ? (
        <EmptyState
          title="No alerts sent yet"
          description="Send a test alert from Trusted Contacts or wait for a safety check-in escalation."
        />
      ) : (
        <Card>
          <CardHeader title={`Records (${query.data.length})`} subtitle="Latest 50 alerts" />
          <div className="space-y-2.5">
            {query.data.map((n) => (
              <div
                key={n.id}
                className="flex flex-col gap-2 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-4 text-xs sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Bell className="h-3.5 w-3.5 text-[#0E5A4E]" />
                    <span className="font-semibold uppercase text-[#171918]">
                      {n.type.replaceAll('_', ' ')}
                    </span>
                    {statusBadge(n.status, n.delivery_confirmed)}
                    <span className="rounded bg-[#ECEAE3] px-1.5 py-0.5 text-[10px] uppercase text-[#3F4441]">
                      {n.channel}
                    </span>
                  </div>
                  <p className="text-[#3F4441]">
                    To: {n.contact_name ?? 'Contact'} ({n.destination_masked ?? 'masked'}) • Attempts:{' '}
                    {n.attempts}
                  </p>
                  <p className="text-[#5A5E5B]">{n.status_note}</p>
                  {n.last_error && <p className="text-[#B42318]">Error: {n.last_error}</p>}
                </div>
                <div className="shrink-0 text-right text-[11px] text-[#5A5E5B]">
                  <p>{formatDateTimeIST(n.created_at)}</p>
                  {n.accepted_at && <p className="text-[#0E5A4E]">Sent {formatDateTimeIST(n.accepted_at)}</p>}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
