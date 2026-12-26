#!/usr/bin/env node
/**
 * scripts/test-hot-air.js
 *
 * Checks the hot air balloons' flight maths (hot-air-logic.js): flights set
 * out from open land ahead, keep apart, hold their height with short burns,
 * climb over hills in good time, swing back upright, and are let go once
 * they're far behind.
 */
import {BASKET, BASKET_SEATS, basketModel} from '../basket-model.js';
import {
  HOT_AIR,
  driftsBy,
  findField,
  flightSize,
  goodField,
  hourKind,
  isBalloonGone,
  nextWait,
  rock,
  spawnFlight,
  stepBalloon,
} from '../hot-air-logic.js';

console.log('Testing hot air balloons...');

let failed = false;
function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  Passed: ${name}`);
  } else {
    failed = true;
    console.log(`FAIL: ${name} ${detail}`);
  }
}

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wind = {x: 0.8, z: 0.6};
const flat = () => 40;
const rng = mulberry32(7);

check(
  'golden hours are round sunrise and sunset',
  hourKind(0) === 'golden' &&
    hourKind(0.9) === 'day' &&
    hourKind(-1) === 'night'
);
let sizes = true;
let waits = true;
for (const kind of ['golden', 'day', 'night']) {
  const [lo, hi] = HOT_AIR[kind.toUpperCase()];
  for (let i = 0; i < 100; i++) {
    const n = flightSize(rng, kind);
    if (n < lo || n > hi || n > HOT_AIR.MAX) sizes = false;
    if (!(nextWait(rng, kind) > 0)) waits = false;
  }
}
check('flights are the size for the hour', sizes);
check('there is a wait between flights', waits);

const WATER = 30;
check('sets out from flat, dry land', goodField(0, 0, flat, WATER));
check('not from the sea', !goodField(0, 0, () => 10, WATER));
check('not from a hillside', !goodField(0, 0, (x) => 200 + x * 0.6, WATER));

{
  let ahead = true;
  for (let i = 0; i < 200; i++) {
    const at = {x: 500, z: -300, vx: 0, vz: -150};
    const site = findField(rng, at, wind, () => true);
    const d = Math.hypot(site.x - at.x, site.z - at.z);
    if (site.z > at.z - d * 0.7) ahead = false;
    if (d < HOT_AIR.AHEAD[0] - 1 || d > HOT_AIR.AHEAD[1] + 1) ahead = false;
  }
  check('a flight appears far off, the way the player is going', ahead);
  const still = findField(rng, {x: 0, z: 0, vx: 0, vz: 0}, wind, () => true);
  check(
    'upwind of a parked player, so it drifts by',
    still.x * wind.x + still.z * wind.z < 0
  );
  const start = findField(rng, {x: 0, z: 0, vx: 0, vz: 0}, wind, () => true, {
    first: HOT_AIR.START,
    heading: {x: 0, z: -1},
  });
  check(
    'one there at the start is ahead, too far to be offered a ride in',
    start.z < 0 && Math.hypot(start.x, start.z) > 800 + HOT_AIR.SPREAD
  );
  check(
    'knows what it would drift over, and what is upwind or to the side',
    driftsBy(0, 0, wind, {x: 2400, z: 1800}, 500) &&
      !driftsBy(0, 0, wind, {x: -2400, z: -1800}, 500) &&
      !driftsBy(0, 0, wind, {x: -1800, z: 2400}, 500)
  );
  const none = findField(rng, {x: 0, z: 0, vx: 0, vz: 0}, wind, () => false);
  check('nowhere, over the open sea', none === null);
}

{
  let apart = Infinity;
  let low = Infinity;
  for (let i = 0; i < 50; i++) {
    const f = spawnFlight(rng, 0, 0, HOT_AIR.GOLDEN[1], flat, 300, 4);
    for (const a of f) {
      low = Math.min(low, a.y - 40);
      for (const b of f) {
        if (a !== b) apart = Math.min(apart, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
    const paints = new Set(f.map((b) => b.paint));
    if (paints.size !== f.length) apart = -1;
  }
  check('balloons keep apart', apart > HOT_AIR.RADIUS * 2, `(${apart})`);
  check('and off the ground', low >= HOT_AIR.CLEAR, `(${low})`);
}

function fly(land, seconds, dt, set = {}, blow = wind) {
  const r = mulberry32(3);
  const [b] = spawnFlight(r, 0, 0, 1, land, 300, 4);
  Object.assign(b, set);
  const log = {burning: 0, lit: 0, least: Infinity, high: 0, low: Infinity};
  for (let t = 0; t < seconds; t += dt) {
    if (stepBalloon(b, dt, blow, land, r)) log.lit++;
    if (b.burning > 0) log.burning += dt;
    log.least = Math.min(log.least, b.y - land(b.x, b.z));
    if (t > seconds / 2) {
      log.high = Math.max(log.high, b.y);
      log.low = Math.min(log.low, b.y);
    }
  }
  return {b, log};
}

for (const dt of [1 / 120, 1 / 60, 1 / 15]) {
  const {b, log} = fly(flat, 600, dt);
  const off = Math.max(
    Math.abs(log.high - 40 - b.cruise),
    Math.abs(log.low - 40 - b.cruise)
  );
  check(
    `holds its height on level ground at ${Math.round(1 / dt)} fps`,
    off < 60,
    `(${off.toFixed(0)} off)`
  );
  const share = log.burning / 600;
  check(
    '  with short burns now and then',
    log.lit > 15 && share > 0.03 && share < 0.35,
    `(${log.lit} burns, ${(share * 100).toFixed(0)}% of the time)`
  );
}

{
  // A 400-unit ridge across the wind, 1500 to 2700 units off
  const ridge = (x, z) => {
    const d = (x * wind.x + z * wind.z - 2100) / 600;
    return (
      40 + (Math.abs(d) < 1 ? 400 * (0.5 + 0.5 * Math.cos(d * Math.PI)) : 0)
    );
  };
  const k = HOT_AIR.RIDE_WIND;
  for (const [what, blow] of [
    ['', wind],
    [' in the wind of a ride', {x: wind.x * k, z: wind.z * k}],
  ]) {
    const low = {cruise: HOT_AIR.CRUISE[0]};
    const {log} = fly(ridge, 420, 1 / 30, low, blow);
    check(
      `climbs over a ridge in good time${what}`,
      log.least > HOT_AIR.BASKET + HOT_AIR.BASKET_RADIUS + 10,
      `(${log.least.toFixed(0)} clear)`
    );
  }
}

{
  const r = mulberry32(5);
  const [b] = spawnFlight(r, 0, 0, 1, flat, 300, 4);
  rock(b, 5, -5);
  let most = 0;
  for (let i = 0; i < 60 * 20; i++) {
    stepBalloon(b, 1 / 60, wind, flat, r);
    most = Math.max(most, Math.hypot(b.leanX, b.leanZ));
  }
  check('a knock swings it, but never over', most > 0.1 && most < 0.8, most);
  check('then it hangs straight', Math.hypot(b.leanX, b.leanZ) < 0.02);
}

check(
  'let go once far behind',
  isBalloonGone({x: HOT_AIR.GONE + 1, z: 0}, 0, 0) &&
    !isBalloonGone({x: HOT_AIR.AHEAD[1], z: 0}, 0, 0)
);

{
  // The basket you ride in: your eyes over its rim and inside its sides
  const {position} = basketModel().attributes;
  check(
    'its basket is a light model',
    position.count / 3 < 9000,
    `(${position.count / 3} triangles)`
  );
  check(
    'you see out over its rim from both sides',
    BASKET_SEATS.every(
      (s) => s.y > BASKET.RIM + 1 && Math.abs(s.z) < BASKET.LOW
    )
  );
}

if (failed) process.exit(1);
console.log('All hot air balloon tests passed.');
