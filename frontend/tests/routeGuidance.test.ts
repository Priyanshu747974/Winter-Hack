import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RouteStepOut } from '../src/api/types.ts';
import {
  aheadOnRoute,
  announcementKey,
  buildRouteLine,
  distanceM,
  isOffRoute,
  nextStep,
  placeSteps,
  routeLabel,
  stepAnnouncement,
  stepText,
  trackOnRoute,
  withRouteLabels,
} from '../src/utils/routeGuidance.ts';

// 2 km east, then 1 km north, near Delhi
const LAT = 28.6;
const LON = 77.2;
const M_LAT = 1 / 111_195;
const M_LON = M_LAT / Math.cos((LAT * Math.PI) / 180);
const at = (eastM: number, northM: number) => ({ lat: LAT + northM * M_LAT, lon: LON + eastM * M_LON });
const coord = (eastM: number, northM: number): [number, number] => {
  const p = at(eastM, northM);
  return [p.lon, p.lat];
};
const line = buildRouteLine({
  type: 'LineString',
  coordinates: [coord(0, 0), coord(1000, 0), coord(2000, 0), coord(2000, 1000)],
});
const step = (maneuver: string, modifier: string | null, location: RouteStepOut['location'], m: number) => ({
  instruction: '',
  maneuver,
  modifier,
  road_name: maneuver === 'turn' ? 'Ring Road' : '',
  distance_m: m,
  duration_s: 60,
  location,
});
const steps = placeSteps(line, [
  step('depart', null, at(0, 0), 2000),
  step('turn', 'left', at(2000, 0), 1000),
  step('arrive', null, at(2000, 1000), 0),
]);
const near = (actual: number, expected: number, tolerance = 5) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`);

test('measures distance and route length', () => {
  near(distanceM(at(0, 0), at(1000, 0)), 1000);
  near(line.lengthM, 3000, 10);
});

test('finds the rider on the route', () => {
  const pos = trackOnRoute(line, at(500, 20), null)!;
  near(pos.alongM, 500);
  near(pos.offsetM, 20);
});

test('reports off route, allowing for poor GPS', () => {
  const pos = trackOnRoute(line, at(500, 150), 480)!;
  assert.equal(isOffRoute(pos, 10), true);
  assert.equal(isOffRoute(pos, 120), false);
  assert.equal(isOffRoute(trackOnRoute(line, at(500, 20), 480)!, 10), false);
});

test('keeps its place where a route doubles back', () => {
  const there = buildRouteLine({
    type: 'LineString',
    coordinates: [coord(0, 0), coord(3000, 0), coord(0, 0)],
  });
  near(trackOnRoute(there, at(1000, 0), 900)!.alongM, 1000);
  near(trackOnRoute(there, at(1000, 0), 4900)!.alongM, 5000);
});

test('picks the next manoeuvre and skips the ones behind', () => {
  assert.equal(nextStep(steps, 100)!.step.maneuver, 'turn');
  near(nextStep(steps, 100)!.distanceM, 1900, 10);
  assert.equal(nextStep(steps, 2100)!.step.maneuver, 'arrive');
});

test('announces a turn at two distances only', () => {
  assert.equal(announcementKey(nextStep(steps, 1000)!), null);
  assert.equal(announcementKey(nextStep(steps, 1800)!), '1:250');
  assert.equal(announcementKey(nextStep(steps, 1960)!), '1:50');
  assert.equal(stepAnnouncement(nextStep(steps, 1800)!, 'en'), 'In 200 metres, turn left onto Ring Road.');
  assert.match(stepAnnouncement(nextStep(steps, 1800)!, 'hi'), /200 मीटर बाद बाएं मुड़ें/);
});

test('warns about hazards ahead on the route, not behind it or away from it', () => {
  const found = aheadOnRoute(line, 1000, [
    { id: 'far', ...at(2000, 500) },
    { id: 'near', ...at(1400, 10) },
    { id: 'behind', ...at(600, 0) },
    { id: 'other-road', ...at(1500, 400) },
  ]);
  assert.deepEqual(
    found.map((f) => f.item.id),
    ['near', 'far'],
  );
  near(found[0].aheadM, 400);
});

test('hides internal route names from riders', () => {
  assert.equal(routeLabel('route-0'), 'Route 1');
  assert.equal(withRouteLabels('route-1 is safer than route-0.'), 'Route 2 is safer than Route 1.');
});

test('tells entering and leaving a roundabout apart', () => {
  assert.equal(stepText(step('rotary', 'left', at(0, 0), 90), 'en'), 'enter the roundabout');
  assert.equal(stepText(step('exit rotary', 'left', at(0, 0), 90), 'en'), 'leave the roundabout');
});
