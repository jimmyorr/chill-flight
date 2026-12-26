#!/usr/bin/env node
/**
 * scripts/test-cable.js
 *
 * Checks the great peaks (peak-logic.js) and their cable cars (cable-logic.js)
 * on many days' worlds: each mountain stands clear of the highways and is
 * snowy, there's a line up it from dry, level ground, the cabins clear the
 * land, they go round without a jump, trees keep off the ropes and the ski
 * run, the run goes downhill all the way, and a worker given the line keeps
 * the same one.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {peakShoulder} from '../peak-logic.js';
import {INSIDE, LIFT_SEATS, liftRoom} from '../lift-models.js';
import {CABLE, cabinAt, ropeAt, runAt, runLength} from '../cable-logic.js';

let failed = false;
function check(ok, what) {
  console.log(`  ${ok ? 'Passed' : 'FAILED'}: ${what}`);
  if (!ok) failed = true;
}

const CONSTANTS = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
const height = (x, z) =>
  ChillFlightLogic.getElevation(x, z, simplex, CONSTANTS);
const world = (seed) => {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  return ChillFlightLogic.cableLines();
};

console.log('Testing the great peaks and their cable cars...');
const SEEDS = [42, 7, 555];
for (let day = 0; day < 30; day++) {
  const date = new Date(Date.UTC(2026, 11, 20 + day * 7));
  SEEDS.push(Number(date.toISOString().slice(0, 10).replaceAll('-', '')));
}
for (const which of [0, 1, 2]) {
  const none = [];
  const places = new Set();
  let name;
  let top = Infinity;
  let level = 0;
  let road = Infinity;
  let snow = 1;
  let clear = Infinity;
  let wet = Infinity;
  let up = 0;
  let steep = 0;
  const p = {};
  for (const seed of SEEDS) {
    const lines = world(seed);
    const peak = ChillFlightLogic.worldPeaks()[which];
    name = peak.NAME;
    const line = lines.find((l) => l.name === name);
    places.add(`${Math.round(peak.Z / 100)}`);
    top = Math.min(top, height(peak.X, peak.Z));
    const lodge = peakShoulder(peak);
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      level = Math.max(
        level,
        Math.abs(
          height(lodge.x + Math.cos(a) * 55, lodge.z + Math.sin(a) * 55) -
            lodge.y
        )
      );
    }
    for (let z = peak.Z - 3000; z <= peak.Z + 3000; z += 250) {
      for (const n of [which, which + 1]) {
        const x = ChillFlightLogic.getRoadCenterX(z, n);
        road = Math.min(road, Math.hypot(x - peak.X, z - peak.Z));
      }
    }
    if (!line) {
      none.push(seed);
      continue;
    }
    for (const [x, z] of [
      [line.x0, line.z0],
      [line.x1, line.z1],
    ]) {
      snow = Math.min(
        snow,
        ChillFlightLogic.snowFactorAt(
          z,
          ChillFlightLogic.snowNoiseShift(x, z, simplex)
        )
      );
    }
    wet = Math.min(wet, line.y0);
    for (let s = 60; s < line.length - 60; s += 20) {
      for (const side of [-CABLE.WHEEL, CABLE.WHEEL]) {
        const x = line.x0 + line.dx * s - line.dz * side;
        const z = line.z0 + line.dz * s + line.dx * side;
        clear = Math.min(clear, ropeAt(line, s) - CABLE.HANG - height(x, z));
      }
    }
    let was = null;
    for (let d = 40; d < runLength(line); d += 25) {
      runAt(line, d, 0, p);
      const y = height(p.x, p.z);
      if (was !== null) {
        up = Math.max(up, y - was);
        steep = Math.max(steep, was - y);
      }
      was = y;
    }
  }
  check(top > 2000, `${name} is at least ${Math.round(top)} high`);
  check(
    which ? places.size > 15 : places.size === 1,
    which ? 'somewhere else each day' : 'always in the same place'
  );
  check(level < 8, `with a level shoulder for the lodge (${level.toFixed(1)})`);
  check(road > 3300, `clear of the highways (${Math.round(road)} units)`);
  check(none.length === 0, `${SEEDS.length} worlds have a cable car ${none}`);
  check(snow > 0.9, `in deep snow (${snow.toFixed(2)})`);
  check(wet > 45, `its valley station on dry land (${Math.round(wet)})`);
  check(clear > 3, `cabins clear the ground (${clear.toFixed(1)} units)`);
  check(
    up < 14 && steep < 60,
    `the ski run is skiable (up ${up.toFixed(1)}, down ${steep.toFixed(1)} in 25)`
  );
}

const [line] = world(20261225);
check(ChillFlightLogic.cableLines()[0] === line, 'found once, then kept');
{
  const at = {};
  const was = cabinAt(line, 0);
  let jump = 0;
  for (let d = 1; d <= line.total + 1; d++) {
    cabinAt(line, d, at);
    jump = Math.max(jump, Math.hypot(at.x - was.x, at.y - was.y, at.z - was.z));
    Object.assign(was, at);
  }
  check(jump < 1.8, `cabins go round without a jump (${jump.toFixed(2)})`);
}
{
  const half = line.length / 2;
  const at = (s, side) => [
    line.x0 + line.dx * s - line.dz * side,
    line.z0 + line.dz * s + line.dx * side,
  ];
  const p = runAt(line, runLength(line) / 2, 0);
  check(
    ChillFlightLogic.highwayDistance(...at(half, 0)) < 20 &&
      ChillFlightLogic.highwayDistance(p.x, p.z) < 20 &&
      ChillFlightLogic.highwayDistance(...at(half, -80)) > 60,
    'trees keep off the ropes and the ski run'
  );
}
{
  const gift = structuredClone(ChillFlightLogic.railToGive());
  ChillFlightLogic.giveRailLine(gift);
  check(
    ChillFlightLogic.cableLines() === gift.cables &&
      gift.cables[0].length === line.length,
    'a worker is given the same ones'
  );
}

{
  // The cabin from inside (lift-ride.js)
  const at = liftRoom().attributes.position;
  let near = Infinity;
  for (let i = 0; i < at.count; i++) {
    for (const eye of LIFT_SEATS) {
      near = Math.min(
        near,
        Math.hypot(at.getX(i) - eye.x, at.getY(i) - eye.y, at.getZ(i) - eye.z)
      );
    }
  }
  check(
    LIFT_SEATS.every(({y}) => y > INSIDE.SILL + 1 && y < INSIDE.HEAD - 1),
    'you sit level with the windows'
  );
  check(near > 1.8, `with room round your head (${near.toFixed(1)})`);
  check(at.count / 3 < 3500, `${at.count / 3} triangles in the cabin`);
}
if (failed) process.exit(1);
console.log('All cable car checks passed.');
