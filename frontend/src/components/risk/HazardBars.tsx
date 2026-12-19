import { AlertTriangle, CloudFog, Snowflake, ThermometerSnowflake, Wind, Mountain } from 'lucide-react';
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
      <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-400">
        <AlertTriangle className="h-4 w-4 text-slate-500" aria-hidden="true" />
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
              <div className="flex items-center gap-2 text-slate-200">
                <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
                <span className="font-medium">{lang === 'hi' ? meta.labelHi : meta.labelEn}</span>
                {isMain && (
                  <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cyan-300">
                    Main
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 tabular-nums">
                <span className="text-[11px] text-slate-400">{formatRiskLabel(level, lang)}</span>
                <span className="w-9 text-right font-semibold text-slate-100">{score}</span>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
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
        <ul className="mt-3 space-y-1 rounded-xl border border-slate-800/80 bg-[#081526] p-3 text-xs text-slate-300">
          {reasons.map((r, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" aria-hidden="true" />
              <span>{r}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
