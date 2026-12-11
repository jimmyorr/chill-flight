#!/usr/bin/env node
/**
 * scripts/test-marina.js
 *
 * Checks the marinas (#162, terrain-gen.js findMarina) on a pinned world:
 * the chunk by spawn has one, its boats lie in water deep enough for them,
 * apart from each other, its sailboats are moored (marina: true), and no
 * other boat or buoy is left in its water.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {generateChunkData} from '../terrain-gen.js';

let failed = false;
function check(ok, what) {
  console.log(`  ${ok ? 'Passed' : 'FAILED'}: ${what}`);
  if (!ok) failed = true;
}

const SEED = 20260101;
ChillFlightLogic.WORLD_SEED = SEED;
simplex.seed(SEED);
const elevParams = {
  WATER_LEVEL: 40,
  MOUNTAIN_LEVEL: 180,
  MAP_WORLD_SIZE: 10000,
  MAP_HEIGHT_SCALE: 400,
};
const chunk = (chunkX, chunkZ) =>
  generateChunkData({
    chunkX,
    chunkZ,
    chunkSize: 1500,
    segments: 30,
    elevParams,
    worldSeed: SEED,
    enableObjects: true,
  }).result;

console.log('Testing marinas...');
// South of spawn, by the village on the bay
const cx = 0;
const cz = 1;
const res = chunk(cx, cz);
const docks = res.instanceData.marinaDock;
check(
  docks && docks.count >= 8,
  `the bay has a marina (${docks?.count} docks)`
);

// Where each boat is, in the world
const boats = [];
for (const p of res.chunkProps.sailboatPositions.filter((p) => p.marina)) {
  boats.push({x: cx * 1500 + p.x, z: cz * 1500 + p.z, sail: true});
}
const small = ['fishingBoat', 'caique'];
for (const [type, d] of Object.entries(res.instanceData)) {
  if (!small.some((s) => type.startsWith(s))) continue;
  for (let i = 0; i < d.count; i++) {
    boats.push({x: d.matrices[i * 16 + 12], z: d.matrices[i * 16 + 14]});
  }
}
// The dock's middle, and how far its slips reach
let mx = 0;
let mz = 0;
for (let i = 0; i < docks.count; i++) {
  mx += docks.matrices[i * 16 + 12] / docks.count;
  mz += docks.matrices[i * 16 + 14] / docks.count;
}
const near = boats.filter((b) => Math.hypot(b.x - mx, b.z - mz) < 110);
check(near.length >= 4, `boats tied up in the slips (${near.length})`);
check(
  near.some((b) => b.sail),
  'some are sailboats (moored, sails down)'
);
const wl = elevParams.WATER_LEVEL;
const shallowest = Math.min(
  ...near.map(
    (b) => wl - ChillFlightLogic.getElevation(b.x, b.z, simplex, elevParams)
  )
);
check(
  shallowest >= 2,
  `every boat floats (shallowest ${shallowest.toFixed(1)})`
);
let closest = Infinity;
for (let i = 0; i < near.length; i++) {
  for (let j = i + 1; j < near.length; j++) {
    closest = Math.min(
      closest,
      Math.hypot(near[i].x - near[j].x, near[i].z - near[j].z)
    );
  }
}
check(closest >= 14, `boats keep apart (closest ${closest.toFixed(1)})`);
const strays = res.chunkProps.sailboatPositions.filter(
  (p) =>
    !p.marina && Math.hypot(cx * 1500 + p.x - mx, cz * 1500 + p.z - mz) < 100
);
check(strays.length === 0, 'no drifting sailboat in the marina');
const buoys = Object.entries(res.instanceData)
  .filter(([type]) => type.startsWith('buoy'))
  .flatMap(([, d]) =>
    Array.from({length: d.count}, (_, i) => [
      d.matrices[i * 16 + 12],
      d.matrices[i * 16 + 14],
    ])
  )
  .filter(([x, z]) => Math.hypot(x - mx, z - mz) < 100);
check(buoys.length === 0, 'no buoy in the marina');

if (failed) {
  console.log('Marina tests failed');
  process.exit(1);
}
console.log('All marina tests passed');
