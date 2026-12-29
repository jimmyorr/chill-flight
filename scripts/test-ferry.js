#!/usr/bin/env node
/**
 * scripts/test-ferry.js
 *
 * Checks the ferry's course (ferry-logic.js) on many days' worlds: there is
 * one, out to the golf island and back, it's deep enough all the way round,
 * never turns sharply, keeps clear of highways, the railway and airfields,
 * boats and piers keep clear of it, a worker given the course keeps the same
 * one, and the ferry calls at every landing and comes round again.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {generateChunkData} from '../terrain-gen.js';
import {FERRY, ferryAt, makeFerry, stepFerry} from '../ferry-logic.js';
import {FERRY_SEATS, awningLining, ferryDeck} from '../ferry-models.js';

let failed = false;
function check(ok, what) {
  console.log(`  ${ok ? 'Passed' : 'FAILED'}: ${what}`);
  if (!ok) failed = true;
}

const elevParams = {
  WATER_LEVEL: 40,
  MOUNTAIN_LEVEL: 180,
  MAP_WORLD_SIZE: 10000,
  MAP_HEIGHT_SCALE: 400,
};
const height = (x, z) =>
  ChillFlightLogic.getElevation(x, z, simplex, elevParams);
const world = (seed) => {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  return ChillFlightLogic.ferryCourse();
};

console.log('Testing the ferry...');
const SEEDS = [42, 7, 555];
for (let day = 0; day < 17; day++) {
  const date = new Date(Date.UTC(2026, 11, 20 + day * 11));
  SEEDS.push(Number(date.toISOString().slice(0, 10).replaceAll('-', '')));
}
{
  const none = [];
  const short = [];
  const shallow = [];
  const crossed = [];
  let turn = Infinity;
  const a = {};
  const b = {};
  for (const seed of SEEDS) {
    const course = world(seed);
    if (!course) {
      none.push(seed);
      continue;
    }
    if (course.calls.join() !== '0,1,2,1') short.push(seed);
    for (let i = 0; i < course.n; i++) {
      const x = course.x[i];
      const z = course.z[i];
      if (height(x, z) > elevParams.WATER_LEVEL - FERRY.DRAFT) {
        shallow.push(seed);
      }
      if (
        ChillFlightLogic.roadDistance(x, z) < 80 ||
        ChillFlightLogic.railDistance(x, z) < 60 ||
        ChillFlightLogic.isOnAirport(x, z, 40)
      ) {
        crossed.push(seed);
      }
      ferryAt(course, i * course.step, a);
      ferryAt(course, (i + 1) * course.step, b);
      const d = Math.abs(b.yaw - a.yaw);
      const angle = Math.min(d, Math.PI * 2 - d);
      turn = Math.min(turn, course.step / Math.max(angle, 1e-4));
    }
  }
  check(none.length === 0, `${SEEDS.length} worlds have a course ${none}`);
  check(
    short.length === 0,
    `by the lighthouse to the golf island and back ${short}`
  );
  check(shallow.length === 0, `never aground ${[...new Set(shallow)]}`);
  check(
    crossed.length === 0,
    `clear of highways, rails and airfields ${[...new Set(crossed)]}`
  );
  check(
    turn > 35,
    `no sharp turns (${Math.round(turn)} units at the tightest)`
  );
}

const course = world(20261225);
check(ChillFlightLogic.ferryCourse() === course, 'found once, then kept');
{
  const gift = structuredClone(ChillFlightLogic.railToGive());
  ChillFlightLogic.giveRailLine(gift);
  check(
    ChillFlightLogic.ferryCourse() === gift.ferry &&
      gift.ferry.total === course.total,
    'a worker is given the same one'
  );
}

// Things in the water keep out of its way
{
  const near = [];
  const chunks = new Set();
  for (let i = 0; i < course.n; i += 5) {
    chunks.add(
      `${Math.round(course.x[i] / 1500)},${Math.round(course.z[i] / 1500)}`
    );
  }
  const at = (x, z, r, what) => {
    if (ChillFlightLogic.ferryDistance(x, z) < r) near.push(what);
  };
  for (const key of chunks) {
    const [chunkX, chunkZ] = key.split(',').map(Number);
    const {result} = generateChunkData({
      chunkX,
      chunkZ,
      chunkSize: 1500,
      segments: 30,
      elevParams,
      worldSeed: 20261225,
      enableObjects: true,
    });
    for (let q = 0; q < result.breakwaters.length; q += 7) {
      at(result.breakwaters[q], result.breakwaters[q + 1], 40, 'breakwater');
    }
    for (const p of result.chunkProps.sailboatPositions) {
      at(chunkX * 1500 + p.x, chunkZ * 1500 + p.z, 40, 'sailboat');
    }
    for (const [type, d] of Object.entries(result.instanceData)) {
      if (!/boat|caique|pier|dock|buoy/i.test(type)) continue;
      for (let i = 0; i < d.count; i++) {
        at(d.matrices[i * 16 + 12], d.matrices[i * 16 + 14], 20, type);
      }
    }
  }
  check(near.length === 0, `nothing lies in its way ${near.slice(0, 5)}`);
}

// A trip round
for (const fps of [60, 20]) {
  const ferry = makeFerry(course.total * 0.1);
  const calls = [];
  const was = ferryAt(course, ferry.s);
  const now = {};
  let jump = 0;
  let jolt = 0;
  let speed = ferry.speed;
  const duration = Math.ceil(
    course.total / FERRY.SPEED + FERRY.STOP * course.stops.length + 120
  );
  for (let t = 0; t < duration; t += 1 / fps) {
    const event = stepFerry(ferry, course, 1 / fps);
    ferryAt(course, ferry.s, now);
    if (event) calls.push([event, now.x, now.z]);
    jump = Math.max(jump, Math.hypot(now.x - was.x, now.z - was.z) * fps);
    if (!event) jolt = Math.max(jolt, Math.abs(ferry.speed - speed) * fps);
    speed = ferry.speed;
    Object.assign(was, now);
  }
  const arrived = calls
    .filter(([what]) => what === 'arrive')
    .map(([, x, z]) =>
      course.landings.findIndex(
        (l) => Math.hypot(l.berth.x - x, l.berth.z - z) < 30
      )
    );
  check(
    arrived.slice(0, 4).join() === '1,2,1,0',
    `it calls at every landing in turn (${arrived.join(', ')})`
  );
  check(
    jump < FERRY.SPEED * 1.2 && jolt < 20,
    `smoothly, at ${fps} fps (${jump.toFixed(0)} units/s, ${jolt.toFixed(1)})`
  );
}

{
  // Frames are never all as long: it still calls at every landing, coming to
  // a stop before it rather than sailing past
  const ferry = makeFerry(course.total * 0.1);
  let calls = 0;
  let sailed = 0;
  for (let k = 0; sailed < course.total * 5; k++) {
    const dt = 1 / (120 - 85 * Math.abs(Math.sin(k * 0.37)));
    if (stepFerry(ferry, course, dt) === 'arrive') calls++;
    sailed += ferry.speed * dt;
  }
  check(
    Math.abs(calls - course.stops.length * 5) <= 1,
    `it calls at every landing at uneven frame rates (${calls} calls)`
  );
}

{
  // Sitting on deck (ferry-ride.js): your eyes clear of all that's there
  const nearest = [Infinity, Infinity];
  for (const geo of [ferryDeck(), awningLining()]) {
    const at = geo.attributes.position;
    for (let i = 0; i < at.count; i++) {
      FERRY_SEATS.forEach((seat, k) => {
        const far = Math.hypot(
          at.getX(i) - seat.x,
          at.getY(i) - seat.y,
          at.getZ(i) - seat.z
        );
        nearest[k] = Math.min(nearest[k], far);
      });
    }
    check(at.count / 3 < 4000, `${at.count / 3} triangles on deck`);
  }
  check(
    Math.min(...nearest) > 0.6,
    `room to sit (${nearest.map((n) => n.toFixed(1)).join(', ')} units)`
  );
}

if (failed) process.exit(1);
console.log('All ferry checks passed.');
