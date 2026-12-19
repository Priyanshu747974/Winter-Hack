import { AlertTriangle, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getErrorMessage } from '../../api/errors';
import { Button } from './Card';

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-[#DDDAD0] bg-white py-10 text-[#5A5E5B]">
      <Loader2 className="h-5 w-5 animate-spin text-[#0E5A4E]" aria-hidden="true" />
      <p className="text-xs font-medium">{label}</p>
    </div>
  );
}

export function ErrorBanner({
  error,
  onRetry,
  title = 'Unable to load data',
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-xl border border-[#F4B4AE] bg-[#FEECEB] p-4 text-sm text-[#7A1B14] sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B42318]" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-[#7A1B14]">{title}</p>
          <p className="mt-0.5 text-xs text-[#912018]">{getErrorMessage(error)}</p>
        </div>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} className="shrink-0">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </Button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#CFCBC0] bg-[#FAF9F6] px-6 py-9 text-center">
      <p className="text-sm font-medium text-[#171918]">{title}</p>
      <p className="max-w-md text-xs text-[#5A5E5B]">{description}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function AuthRequiredCard({ message }: { message?: string }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-xl border border-[#C6DDD8] bg-[#EFF6F4] p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#0E5A4E]" aria-hidden="true" />
        <div>
          <h3 className="text-sm font-semibold text-[#171918]">Rider profile required</h3>
          <p className="mt-0.5 text-xs text-[#3F4441]">
            {message ?? 'Create your rider profile to unlock safety check-ins, voice alerts, and trusted contacts.'}
          </p>
        </div>
      </div>
      <Link
        to="/onboarding"
        className="inline-flex min-h-[38px] shrink-0 items-center rounded-lg bg-[#0E5A4E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A463D]"
      >
        Create Profile
      </Link>
    </div>
  );
}
