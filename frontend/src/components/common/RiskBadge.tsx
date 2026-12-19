import type { Language, RiskLevel } from '../../api/types';
import { RISK_BADGE_CLASSES, RISK_COLORS } from '../../constants/hazards';
import { formatRiskLabel } from '../../utils/format';

export function RiskBadge({
  level,
  score,
  lang = 'en',
  size = 'sm',
}: {
  level: RiskLevel | null | undefined;
  score?: number | null;
  lang?: Language;
  size?: 'sm' | 'md' | 'lg';
}) {
  const key = level ?? 'unknown';
  const classes = RISK_BADGE_CLASSES[key];
  const dotColor = RISK_COLORS[key];
  const label = formatRiskLabel(level, lang);
  const sizeClass =
    size === 'lg'
      ? 'px-3.5 py-1.5 text-sm font-semibold'
      : size === 'md'
        ? 'px-2.5 py-1 text-xs font-semibold'
        : 'px-2 py-0.5 text-[11px] font-medium';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border whitespace-nowrap ${classes} ${sizeClass}`}
    >
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: dotColor }} aria-hidden="true" />
      <span>{label}</span>
      {score !== null && score !== undefined && <span className="tabular-nums opacity-90">{score}/100</span>}
    </span>
  );
}
