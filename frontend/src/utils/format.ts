import type { Language, RiskLevel } from '../api/types';
import { TRANSLATIONS } from '../constants/i18n';

export function formatTimeIST(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
}

export function formatHourShortIST(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
}

export function formatDateTimeIST(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
}

export function formatDistanceKm(meters: number | null | undefined): string {
  if (meters === null || meters === undefined || Number.isNaN(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export function formatDurationMin(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) return '—';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${h}h ${m}m`;
}

export function formatRiskLabel(level: RiskLevel | null | undefined, lang: Language = 'en'): string {
  const t = TRANSLATIONS[lang].risk;
  if (level === 'green') return t.low;
  if (level === 'amber') return t.moderate;
  if (level === 'red') return t.high;
  return t.unassessed;
}

/**
 * Convert an HTML datetime-local string ("YYYY-MM-DDTHH:mm") into an ISO-8601
 * string carrying the explicit browser timezone offset (e.g. "+05:30").
 */
export function localDateTimeInputToIsoWithOffset(value: string): string {
  const date = value ? new Date(value) : new Date();
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  const offsetMin = -safe.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const tzOffset = `${sign}${pad(offsetMin / 60)}:${pad(offsetMin % 60)}`;
  return (
    `${safe.getFullYear()}-${pad(safe.getMonth() + 1)}-${pad(safe.getDate())}` +
    `T${pad(safe.getHours())}:${pad(safe.getMinutes())}:00${tzOffset}`
  );
}

/** Returns default datetime-local string representing ~now. */
export function nowAsDateTimeLocalInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

export function formatNumber(val: number | null | undefined, digits = 1, unit = ''): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `${val.toFixed(digits)}${unit ? ` ${unit}` : ''}`;
}
