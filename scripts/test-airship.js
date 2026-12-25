#!/usr/bin/env node
/**
 * scripts/test-airship.js
 *
 * Checks the airship's tour (airship-logic.js) on pinned worlds: it passes
 * the sights, never comes near the ground, climbs and turns gently, and is
 * in one place at one time on the world clock.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {
  AIRSHIP,
  climbTour,
  layTour,
  tourAt,
  tourClock,
  tourStops,
} from '../airship-logic.js';
import {peakShoulder} from '../peak-logic.js';

let failed = false;
function check(ok, what) {
  console.log(`  ${ok ? 'Passed' : 'FAILED'}: ${what}`);
  if (!ok) failed = true;
}

const CONSTANTS = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
const height = (x, z) =>
  Math.max(40, ChillFlightLogic.getElevation(x, z, simplex, CONSTANTS));
const {FALLS_X, FALLS_Z, CANYON_PATH} = ChillFlightLogic;
const canyon = {x: CANYON_PATH[2][0] * 5000, z: -CANYON_PATH[2][1] * 5000};
const way = layTour(tourStops({x: FALLS_X, z: FALLS_Z}, canyon));

console.log('Testing the airship...');
let tour;
for (const seed of [20261225, 20261226, 42]) {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  const work = climbTour(way, height);
  let step;
  do step = work.next();
  while (!step.done);
  tour = step.value;
  let clear = Infinity;
  let climb = 0;
  let turn = Infinity;
  const a = tourAt(tour, 0);
  const b = {};
  for (let s = 50; s < tour.total; s += 50) {
    tourAt(tour, s, b);
    clear = Math.min(clear, b.y - height(b.x, b.z));
    climb = Math.max(climb, Math.abs(b.climb));
    const d = Math.abs(b.yaw - a.yaw);
    const angle = Math.min(d, Math.PI * 2 - d);
    turn = Math.min(turn, 50 / Math.max(angle, 1e-4));
    Object.assign(a, b);
  }
  check(clear > 140, `world ${seed}: well over the land (${clear.toFixed(0)})`);
  check(climb < 0.5, `climbing gently (${climb.toFixed(2)} radians)`);
  check(turn > 450, `turning gently (${Math.round(turn)} units)`);
}
const lodge = peakShoulder();
for (const [name, x, z, near] of [
  ['the lighthouse', 7500, 3000, 1600],
  ['the falls', FALLS_X, FALLS_Z, 1600],
  ['the lodge', lodge.x, lodge.z, 2600],
  ['the volcano', -5000, 5000, 3300],
  ['the canyon', canyon.x, canyon.z, 1800],
]) {
  let least = Infinity;
  for (let i = 0; i < tour.n; i++) {
    least = Math.min(least, Math.hypot(tour.x[i] - x, tour.z[i] - z));
  }
  check(least < near, `it passes ${name} (${Math.round(least)} units off)`);
}
const now = 1798000000000;
const gone = tourClock(tour, now + 10000) - tourClock(tour, now);
check(
  Math.abs(gone - AIRSHIP.SPEED * 10) < 1,
  `by the world clock, once round in ${Math.round(tour.total / AIRSHIP.SPEED / 60)} minutes`
);

if (failed) process.exit(1);
console.log('All airship checks passed.');
