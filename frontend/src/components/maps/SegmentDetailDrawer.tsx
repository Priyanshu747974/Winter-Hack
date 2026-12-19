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
    <div className="space-y-4 rounded-xl border border-[#C6DDD8] bg-white p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0E5A4E]">
            Segment #{segment.index + 1}
          </p>
          <p className="mt-0.5 text-sm font-bold text-[#171918]">
            {formatDistanceKm(segment.start_offset_m)} → {formatDistanceKm(segment.cumulative_distance_m)}{' '}
            <span className="font-normal text-[#5A5E5B]">({formatDistanceKm(segment.distance_m)})</span>
          </p>
          <p className="mt-0.5 text-xs text-[#5A5E5B]">
            ETA: {formatTimeIST(segment.eta_start)} – {formatTimeIST(segment.eta_end)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close segment details"
          className="rounded-md p-1.5 text-[#5A5E5B] hover:bg-[#ECEAE3] hover:text-[#171918] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <RiskBadge level={risk.level} score={risk.overall_risk} lang={lang} size="md" />
        {risk.main_hazard && (
          <span className="rounded-full border border-[#DDDAD0] bg-[#F4F3EF] px-2.5 py-1 text-[11px] font-medium uppercase text-[#171918]">
            Main: {risk.main_hazard}
          </span>
        )}
        {hill_mode.active && (
          <span className="inline-flex items-center gap-1 rounded-full border border-[#C6DDD8] bg-[#EFF6F4] px-2.5 py-1 text-[11px] font-medium text-[#0E5A4E]">
            <Mountain className="h-3 w-3" /> Hill Mode
          </span>
        )}
        {segment.closure && (
          <span className="inline-flex items-center gap-1 rounded-full border border-[#F4B4AE] bg-[#FEECEB] px-2.5 py-1 text-[11px] font-semibold text-[#A61B11]">
            <AlertTriangle className="h-3 w-3" /> Closure Reported
          </span>
        )}
      </div>

      {risk.status !== 'ok' && (
        <p className="rounded-lg border border-[#DDDAD0] bg-[#FAF9F6] p-2.5 text-xs text-[#3F4441]">
          Incomplete data for this segment — missing readings are never shown as zero risk.
        </p>
      )}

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
          <div key={lbl} className="rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] px-1.5 py-2">
            <p className="text-[10px] text-[#5A5E5B]">{lbl}</p>
            <p className="mt-0.5 text-sm font-bold tabular-nums text-[#171918]">{val === null ? '—' : val}</p>
          </div>
        ))}
      </div>

      {risk.reasons.length > 0 && (
        <ul className="space-y-1 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3 text-xs text-[#3F4441]">
          {risk.reasons.map((r, i) => (
            <li key={i}>• {r}</li>
          ))}
        </ul>
      )}

      <div className="grid gap-3 sm:grid-cols-2 text-xs">
        <div className="space-y-1 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
          <p className="font-semibold text-[#171918]">Weather</p>
          <p className="text-[#5A5E5B]">Temp: {formatNumber(weather.temp_c, 1, '°C')}</p>
          <p className="text-[#5A5E5B]">
            Visibility: {weather.visibility_m !== null ? `${Math.round(weather.visibility_m)} m` : '—'}
          </p>
          <p className="text-[#5A5E5B]">Wind: {formatNumber(weather.wind_kmh, 1, 'km/h')}</p>
          <p className="text-[#5A5E5B]">PM2.5: {formatNumber(weather.pm25, 0)}</p>
        </div>

        <div className="space-y-1 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3">
          <p className="font-semibold text-[#171918]">Elevation</p>
          <p className="text-[#5A5E5B]">
            Mean: {elevation.mean_m !== null ? `${Math.round(elevation.mean_m)} m` : '—'}
          </p>
          <p className="text-[#5A5E5B]">Slope: {formatNumber(elevation.slope_pct, 1, '%')}</p>
          <p className="text-[#5A5E5B]">Mountain Hazard: {hill_mode.mountain_hazard ? 'Yes' : 'No'}</p>
        </div>
      </div>

      {segment.hazard_reports.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#925400]">
            Active Nearby Hazard Reports ({segment.hazard_reports.length})
          </p>
          {segment.hazard_reports.map((hr) => (
            <div key={hr.id} className="rounded-lg border border-[#F3CE85] bg-[#FEF3DD] p-2.5 text-xs">
              <p className="font-semibold capitalize text-[#704000]">
                {hr.type.replace('_', ' ')} • Severity {hr.severity} • {Math.round(hr.distance_m)} m away
              </p>
              {hr.note && <p className="mt-0.5 text-[#704000]/85">{hr.note}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
