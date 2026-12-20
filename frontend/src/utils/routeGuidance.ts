import type { Coordinates, Language, LineString, RouteStepOut } from '../api/types';

/**
 * Geometry and wording for live route guidance. Pure functions, no browser APIs.
 * GeoJSON lines are [lon, lat]; everything else here is { lat, lon } and metres.
 */

const EARTH_RADIUS_M = 6_371_000;
const RAD = Math.PI / 180;

export const CORRIDOR_M = 120;
const OFF_ROUTE_M = 60;
/** Distances at which a turn is announced, far one first. */
const ANNOUNCE_AT_M = [250, 50];
/** A turn this close behind the rider still counts as the current one. */
const STEP_PASSED_M = 15;

export interface RoutePosition {
  /** Metres from the start of the route to the closest point on it. */
  alongM: number;
  /** Metres between the rider and that closest point. */
  offsetM: number;
}

export interface RouteLine {
  points: Coordinates[];
  /** Metres from the start to each point. */
  cumulativeM: number[];
  lengthM: number;
}

export function distanceM(a: Coordinates, b: Coordinates): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function buildRouteLine(geometry: LineString): RouteLine {
  const points = geometry.coordinates.map(([lon, lat]) => ({ lat, lon }));
  const cumulativeM = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumulativeM.push(cumulativeM[i - 1] + distanceM(points[i - 1], points[i]));
  }
  return { points, cumulativeM, lengthM: cumulativeM[cumulativeM.length - 1] ?? 0 };
}

/**
 * Closest point on the route. `from`/`to` limit the search to a stretch of the route, which
 * matters where it passes the same place twice.
 */
export function locateOnRoute(
  line: RouteLine,
  p: Coordinates,
  from = 0,
  to = Number.POSITIVE_INFINITY,
): RoutePosition | null {
  const kx = EARTH_RADIUS_M * RAD * Math.cos(p.lat * RAD);
  const ky = EARTH_RADIUS_M * RAD;
  let best: RoutePosition | null = null;
  for (let i = 1; i < line.points.length; i += 1) {
    if (line.cumulativeM[i] < from || line.cumulativeM[i - 1] > to) continue;
    const a = line.points[i - 1];
    const b = line.points[i];
    const ax = (a.lon - p.lon) * kx;
    const ay = (a.lat - p.lat) * ky;
    const dx = (b.lon - a.lon) * kx;
    const dy = (b.lat - a.lat) * ky;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2));
    const offsetM = Math.hypot(ax + t * dx, ay + t * dy);
    if (best === null || offsetM < best.offsetM) {
      const alongM = line.cumulativeM[i - 1] + t * (line.cumulativeM[i] - line.cumulativeM[i - 1]);
      best = { alongM, offsetM };
    }
  }
  return best;
}

/** Follow the rider: look near the last known place first, then on the whole route. */
export function trackOnRoute(
  line: RouteLine,
  p: Coordinates,
  lastAlongM: number | null,
): RoutePosition | null {
  if (lastAlongM !== null) {
    const near = locateOnRoute(line, p, lastAlongM - 200, lastAlongM + 2000);
    if (near && near.offsetM <= OFF_ROUTE_M) return near;
  }
  return locateOnRoute(line, p);
}

export function isOffRoute(position: RoutePosition, accuracyM: number | null): boolean {
  return position.offsetM > Math.max(OFF_ROUTE_M, (accuracyM ?? 0) * 1.5);
}

export interface PlacedStep {
  step: RouteStepOut;
  index: number;
  alongM: number;
}

/** Where each manoeuvre is along the route. Steps are in riding order. */
export function placeSteps(line: RouteLine, steps: RouteStepOut[]): PlacedStep[] {
  let from = 0;
  return steps.map((step, index) => {
    const isLast = index === steps.length - 1;
    // The provider's step lengths say roughly where to look; that keeps loops in order.
    const at = isLast
      ? { alongM: line.lengthM }
      : locateOnRoute(line, step.location, from - 50, from + 50 + (steps[index - 1]?.distance_m ?? 0));
    const alongM = Math.max(from, at?.alongM ?? from);
    from = alongM;
    return { step, index, alongM };
  });
}

export interface UpcomingStep extends PlacedStep {
  distanceM: number;
}

export function nextStep(placed: PlacedStep[], alongM: number): UpcomingStep | null {
  const found = placed.find((s) => s.step.maneuver !== 'depart' && s.alongM > alongM - STEP_PASSED_M);
  return found ? { ...found, distanceM: Math.max(0, found.alongM - alongM) } : null;
}

/** A key when the turn should be spoken now, so that each distance is announced once. */
export function announcementKey(step: UpcomingStep): string | null {
  const due = ANNOUNCE_AT_M.filter((m) => step.distanceM <= m);
  return due.length ? `${step.index}:${due[due.length - 1]}` : null;
}

export interface Ahead<T> {
  item: T;
  aheadM: number;
}

/** Only things close to the route and still in front of the rider, nearest first. */
export function aheadOnRoute<T extends Coordinates>(
  line: RouteLine,
  alongM: number,
  items: T[],
  maxAheadM = 5000,
): Ahead<T>[] {
  return items
    .map((item) => ({ item, at: locateOnRoute(line, item, alongM, alongM + maxAheadM) }))
    .filter(({ at }) => at !== null && at.offsetM <= CORRIDOR_M && at.alongM > alongM)
    .map(({ item, at }) => ({ item, aheadM: at!.alongM - alongM }))
    .filter((x) => x.aheadM <= maxAheadM)
    .sort((a, b) => a.aheadM - b.aheadM);
}

export function roundDistance(m: number): number {
  if (m < 100) return Math.max(10, Math.round(m / 10) * 10);
  if (m < 1000) return Math.round(m / 50) * 50;
  return Math.round(m / 100) * 100;
}

const TURNS: Record<string, { en: string; hi: string }> = {
  left: { en: 'turn left', hi: 'बाएं मुड़ें' },
  right: { en: 'turn right', hi: 'दाएं मुड़ें' },
  'slight left': { en: 'keep slightly left', hi: 'हल्का बाएं रहें' },
  'slight right': { en: 'keep slightly right', hi: 'हल्का दाएं रहें' },
  'sharp left': { en: 'take a sharp left', hi: 'तेज़ बाएं मुड़ें' },
  'sharp right': { en: 'take a sharp right', hi: 'तेज़ दाएं मुड़ें' },
  uturn: { en: 'make a U-turn', hi: 'यू-टर्न लें' },
  straight: { en: 'continue straight', hi: 'सीधे चलते रहें' },
};

export function stepText(step: RouteStepOut, language: Language): string {
  if (step.maneuver === 'arrive') {
    return language === 'hi' ? 'आप अपनी मंज़िल पर पहुंच रहे हैं' : 'you will reach your destination';
  }
  if (/^exit (roundabout|rotary)/.test(step.maneuver)) {
    if (language === 'hi') return 'गोल चक्कर से बाहर निकलें';
    return step.road_name ? `leave the roundabout onto ${step.road_name}` : 'leave the roundabout';
  }
  if (/roundabout|rotary/.test(step.maneuver)) {
    return language === 'hi' ? 'गोल चक्कर पर सावधानी से आगे बढ़ें' : 'enter the roundabout';
  }
  const turn = TURNS[step.modifier ?? 'straight'] ?? TURNS.straight;
  if (language === 'hi') return turn.hi;
  return step.road_name ? `${turn.en} onto ${step.road_name}` : turn.en;
}

export function stepAnnouncement(step: UpcomingStep, language: Language): string {
  const text = stepText(step.step, language);
  if (step.distanceM < 30) return language === 'hi' ? `अब ${text}।` : `Now, ${text}.`;
  const m = roundDistance(step.distanceM);
  return language === 'hi' ? `${m} मीटर बाद ${text}।` : `In ${m} metres, ${text}.`;
}

/** Riders see "Route 1", never the identifier used between the app and the server. */
export function routeLabel(routeId: string): string {
  const n = /^route-(\d+)$/.exec(routeId);
  return n ? `Route ${Number(n[1]) + 1}` : 'Route';
}

export function withRouteLabels(text: string): string {
  return text.replace(/\broute-\d+\b/g, (id) => routeLabel(id));
}
