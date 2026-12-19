import { AlertTriangle, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getErrorMessage } from '../../api/errors';
import { Button } from './Card';

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-800/70 bg-[#0c1c31]/60 py-12 text-slate-400">
      <Loader2 className="h-6 w-6 animate-spin text-cyan-400" aria-hidden="true" />
      <p className="text-sm">{label}</p>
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
      className="flex flex-col gap-3 rounded-2xl border border-red-500/35 bg-red-950/30 p-4 text-sm text-red-100 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" aria-hidden="true" />
        <div>
          <p className="font-semibold text-red-200">{title}</p>
          <p className="mt-0.5 text-xs text-red-200/80">{getErrorMessage(error)}</p>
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
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-700/80 bg-[#0c1c31]/40 px-6 py-10 text-center">
      <p className="text-sm font-medium text-slate-200">{title}</p>
      <p className="max-w-md text-xs text-slate-400">{description}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function AuthRequiredCard({ message }: { message?: string }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-2xl border border-cyan-500/30 bg-cyan-950/20 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-cyan-400" aria-hidden="true" />
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Rider registration required</h3>
          <p className="mt-1 text-xs text-slate-300">
            {message ??
              'This v0.3 feature requires a rider access token (issued once during registration and stored in your browser session).'}
          </p>
        </div>
      </div>
      <Link
        to="/onboarding"
        className="inline-flex min-h-[42px] shrink-0 items-center rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
      >
        Register / Add Token
      </Link>
    </div>
  );
}
