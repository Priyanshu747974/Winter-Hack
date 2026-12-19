import { AlertTriangle, CloudFog, Mountain, Snowflake, ThermometerSnowflake, Wind } from 'lucide-react';
import type { HazardCategory, HazardScores, Language, RiskLevel } from '../../api/types';
import { HAZARD_CATEGORIES, HAZARD_META, RISK_COLORS } from '../../constants/hazards';
import { formatRiskLabel } from '../../utils/format';

const ICONS: Record<HazardCategory, React.ComponentType<{ className?: string }>> = {
  fog: CloudFog,
  chill: ThermometerSnowflake,
  ice: Snowflake,
  snow: Mountain,
  air: Wind,
};

function levelForScore(score: number): RiskLevel {
  if (score >= 70) return 'red';
  if (score >= 35) return 'amber';
  return 'green';
}

export function HazardBars({
  scores,
  dominant,
  lang = 'en',
  reasons,
}: {
  scores: HazardScores | null | undefined;
  dominant?: string | null;
  lang?: Language;
  reasons?: string[];
}) {
  if (!scores) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-[#DDDAD0] bg-[#FAF9F6] p-4 text-xs text-[#5A5E5B]">
        <AlertTriangle className="h-4 w-4 text-[#78716C]" aria-hidden="true" />
        Data unavailable
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {HAZARD_CATEGORIES.map((key) => {
        const score = scores[key];
        const level = levelForScore(score);
        const color = RISK_COLORS[level];
        const meta = HAZARD_META[key];
        const Icon = ICONS[key];
        const isMain = dominant === key && score > 0;

        return (
          <div key={key} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[#171918]">
                <Icon className="h-3.5 w-3.5 text-[#5A5E5B]" aria-hidden="true" />
                <span className="font-medium">{lang === 'hi' ? meta.labelHi : meta.labelEn}</span>
                {isMain && (
                  <span className="rounded bg-[#EFF6F4] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#0E5A4E]">
                    Main
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 tabular-nums">
                <span className="text-[11px] text-[#5A5E5B]">{formatRiskLabel(level, lang)}</span>
                <span className="w-7 text-right font-semibold text-[#171918]">{score}</span>
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECEAE3]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, score))}%`, backgroundColor: color }}
                role="progressbar"
                aria-valuenow={score}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${meta.labelEn}: ${score} out of 100`}
              />
            </div>
          </div>
        );
      })}
      {reasons && reasons.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg border border-[#E5E2D9] bg-[#FAF9F6] p-3 text-xs text-[#3F4441]">
          {reasons.map((r, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0E5A4E]" aria-hidden="true" />
              <span>{r}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
