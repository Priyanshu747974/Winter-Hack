import type { AnalysedRoute, Coordinates } from '../api/types';

/** The route the rider chose, kept on this device so a reload does not lose it. */
export interface ActiveRoute {
  route: AnalysedRoute;
  pickup: Coordinates;
  destination: Coordinates;
  destinationName: string;
  savedAt: string;
}

const KEY = 'nr_active_route';
const MAX_AGE_MS = 24 * 60 * 60_000;

export function saveActiveRoute(active: ActiveRoute): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(active));
    return true;
  } catch {
    return false;
  }
}

export function loadActiveRoute(): ActiveRoute | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<ActiveRoute>;
    const fresh = Date.now() - new Date(saved.savedAt ?? 0).getTime() < MAX_AGE_MS;
    const usable =
      Array.isArray(saved.route?.geometry?.coordinates) &&
      saved.route.geometry.coordinates.length >= 2 &&
      Array.isArray(saved.route.steps) &&
      Array.isArray(saved.route.segments) &&
      typeof saved.destination?.lat === 'number';
    if (fresh && usable) return saved as ActiveRoute;
    localStorage.removeItem(KEY);
  } catch {
    // unreadable or blocked storage: behave as if nothing was saved
  }
  return null;
}

export function clearActiveRoute(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore storage errors
  }
}
