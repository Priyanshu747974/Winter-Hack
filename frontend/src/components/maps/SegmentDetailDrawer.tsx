import { AlertTriangle, Mountain, X } from 'lucide-react';
import type { Language, RouteSegmentOut } from '../../api/types';
import { formatDistanceKm, formatNumber, formatTimeIST } from '../../utils/format';
import { RiskBadge } from '../common/RiskBadge';

export function SegmentDetailDrawer({
  segment,
  lang,
  onClose,
}: {
  segment: RouteSegmentOut;
  lang: Language;
  onClose: () => void;
}) {
  const { risk, weather, elevation, hill_mode } = segment;

  return (
    <div className="rounded-2xl border border-cyan-500/35 bg-[#0b192c] p-5 shadow-xl space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-cyan-400">
            Segment #{segment.index + 1}
          </p>
          <p className="mt-0.5 text-sm font-bold text-white">
            {formatDistanceKm(segment.start_offset_m)} → {formatDistanceKm(segment.cumulative_distance_m)}{' '}
            <span className="font-normal text-slate-400">({formatDistanceKm(segment.distance_m)})</span>
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            ETA: {formatTimeIST(segment.eta_start)} – {formatTimeIST(segment.eta_end)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close segment details"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <RiskBadge level={risk.level} score={risk.overall_risk} lang={lang} size="md" />
        {risk.main_hazard && (
          <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium uppercase text-slate-200">
            Main: {risk.main_hazard}
          </span>
        )}
        {hill_mode.active && (
          <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/35 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-300">
            <Mountain className="h-3 w-3" /> Hill Mode ({hill_mode.source})
          </span>
        )}
        {segment.closure && (
          <span className="inline-flex items-center gap-1 rounded-full border border-red-500/50 bg-red-500/20 px-2.5 py-1 text-[11px] font-bold text-red-300">
            <AlertTriangle className="h-3 w-3" /> Closure Reported
          </span>
        )}
      </div>

      {risk.status !== 'ok' && (
        <p className="rounded-xl border border-slate-700 bg-slate-900/80 p-2.5 text-xs text-slate-300">
          Risk status: <strong className="uppercase">{risk.status}</strong>. Missing weather or elevation data
          is never shown as zero risk.
        </p>
      )}

      {/* Five risk scores */}
      <div className="grid grid-cols-5 gap-2 text-center">
        {(
          [
            ['Fog', risk.fog],
            ['Chill', risk.chill],
            ['Ice', risk.ice],
            ['Snow', risk.snow],
            ['Air', risk.air],
          ] as const
        ).map(([lbl, val]) => (
          <div key={lbl} className="rounded-xl border border-slate-800 bg-[#07111f] px-1.5 py-2">
            <p className="text-[10px] text-slate-400">{lbl}</p>
            <p className="mt-0.5 text-sm font-bold tabular-nums text-white">{val === null ? '—' : val}</p>
          </div>
        ))}
      </div>

      {risk.reasons.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-slate-800 bg-[#081526] p-3 text-xs text-slate-300">
          {risk.reasons.map((r, i) => (
            <li key={i}>• {r}</li>
          ))}
        </ul>
      )}

      <div className="grid gap-3 sm:grid-cols-2 text-xs">
        <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3 space-y-1">
          <p className="font-semibold text-slate-200">Weather ({weather.status})</p>
          <p className="text-slate-400">Temp: {formatNumber(weather.temp_c, 1, '°C')}</p>
          <p className="text-slate-400">Visibility: {weather.visibility_m !== null ? `${Math.round(weather.visibility_m)} m` : '—'}</p>
          <p className="text-slate-400">Wind: {formatNumber(weather.wind_kmh, 1, 'km/h')}</p>
          <p className="text-slate-400">PM2.5: {formatNumber(weather.pm25, 0)}</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#07111f] p-3 space-y-1">
          <p className="font-semibold text-slate-200">Elevation ({elevation.status})</p>
          <p className="text-slate-400">Mean: {elevation.mean_m !== null ? `${Math.round(elevation.mean_m)} m` : '—'}</p>
          <p className="text-slate-400">Slope: {formatNumber(elevation.slope_pct, 1, '%')}</p>
          <p className="text-slate-400">
            Mountain Hazard: {hill_mode.mountain_hazard ? 'Yes' : 'No'}
          </p>
        </div>
      </div>

      {segment.hazard_reports.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-amber-300">
            Active Nearby Hazard Reports ({segment.hazard_reports.length})
          </p>
          {segment.hazard_reports.map((hr) => (
            <div key={hr.id} className="rounded-lg border border-amber-500/30 bg-amber-950/25 p-2.5 text-xs">
              <p className="font-semibold capitalize text-amber-200">
                {hr.type.replace('_', ' ')} • Severity {hr.severity} • {Math.round(hr.distance_m)} m away
              </p>
              {hr.note && <p className="mt-0.5 text-amber-100/80">{hr.note}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
