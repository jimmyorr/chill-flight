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
import {breakwaterTopIn, DOCK_TOP} from '../breakwater-logic.js';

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
    segments: 40,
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

// The dock is solid ground for the car (breakwater-logic.js): its deck top
// along the walkway, nothing just off its side
const m = docks.matrices;
const [wx0, wz0] = [m[12], m[14]];
const across = Math.hypot(m[0], m[2]);
const top = breakwaterTopIn(res.breakwaters, wx0, wz0);
check(
  Math.abs(top - (wl + DOCK_TOP)) < 0.01,
  `the walkway is a deck to drive on (top ${top.toFixed(2)})`
);
// Off to the side of the walkway's inner half (no fingers there)
const ax = m[0] / across;
const az = m[2] / across;
const along = Math.hypot(m[8], m[10]);
const bx = wx0 - (m[8] / along) * (along * 0.4);
const bz = wz0 - (m[10] / along) * (along * 0.4);
check(
  breakwaterTopIn(res.breakwaters, bx, bz) > wl &&
    breakwaterTopIn(res.breakwaters, bx + ax * 6, bz + az * 6) === -Infinity,
  'only the deck itself is solid'
);
// The walkway's inner end reaches the drawn shore, not far up the beach
const ix = wx0 - (m[8] / along) * (along / 2);
const iz = wz0 - (m[10] / along) * (along / 2);
const innerGround = ChillFlightLogic.getElevation(ix, iz, simplex, elevParams);
check(
  innerGround > wl - 1 && innerGround < wl + 4,
  `the walkway starts at the water's edge (ground ${(innerGround - wl).toFixed(1)} over the water)`
);

// Sweep -4..4 x -4..4 on seed 20260101 (covering (3, -3) at X = 4444.3, Z = -4330.7 /
// 0.89 East, 0.87 North) to verify every marina starts on dry drawn ground and clears roads
{
  const chunkSize = 1500;
  const segments = 40;
  const step = chunkSize / segments;
  const half = chunkSize / 2;
  const meshGroundIn = (cRes, worldOffsetX, worldOffsetZ, wx, wz) => {
    const hg = cRes.buffers.heightGrid;
    const gridX1 = segments + 1;
    const fx = (wx - worldOffsetX + half) / step;
    const fz = (wz - worldOffsetZ + half) / step;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const u = fx - ix;
    const v = fz - iz;
    const gAt = (gx, gz) =>
      gx >= 0 && gx <= segments && gz >= 0 && gz <= segments
        ? hg[gz * gridX1 + gx]
        : ChillFlightLogic.getElevation(
            worldOffsetX - half + gx * step,
            worldOffsetZ - half + gz * step,
            simplex,
            elevParams
          );
    const b = gAt(ix, iz + 1);
    const d = gAt(ix + 1, iz);
    if (u + v <= 1) {
      const a = gAt(ix, iz);
      return a + (d - a) * u + (b - a) * v;
    }
    const c = gAt(ix + 1, iz + 1);
    return c + (b - c) * (1 - u) + (d - c) * (1 - v);
  };
  const offRoad = (wx, wz) =>
    ChillFlightLogic.highwayDistance(wx, wz) >=
      ChillFlightLogic.ROAD_WIDTH + 15 &&
    !ChillFlightLogic.isOnAccessRoad(wx, wz, 15, simplex, elevParams) &&
    !ChillFlightLogic.isOnSlipRoad(wx, wz, 15, simplex, elevParams);

  let marinasFound = 0;
  let allDry = true;
  let allOffRoads = true;
  let worstInner = Infinity;
  for (let gx = -4; gx <= 4; gx++) {
    for (let gz = -4; gz <= 4; gz++) {
      const cRes = chunk(gx, gz);
      const md = cRes.instanceData.marinaDock;
      if (!md || md.count < 2) continue;
      marinasFound++;
      const mat = md.matrices;
      // First dock piece is the main walkway; second is the T-head
      const wcx = mat[12];
      const wcz = mat[14];
      const wLen = Math.hypot(mat[8], mat[10]);
      const dx = mat[8] / wLen;
      const dz = mat[10] / wLen;
      const innerX = wcx - dx * (wLen / 2);
      const innerZ = wcz - dz * (wLen / 2);
      const meshH = meshGroundIn(
        cRes,
        gx * chunkSize,
        gz * chunkSize,
        innerX,
        innerZ
      );
      worstInner = Math.min(worstInner, meshH - wl);
      if (meshH <= wl) allDry = false;
      for (let f = -0.5; f <= 0.5; f += 0.25) {
        if (!offRoad(wcx + dx * wLen * f, wcz + dz * wLen * f)) {
          allOffRoads = false;
        }
      }
      // T-head ends
      const tx = mat[16 + 12];
      const tz = mat[16 + 14];
      const tSpan = Math.hypot(mat[16 + 0], mat[16 + 2]);
      const tax = mat[16 + 0] / tSpan;
      const taz = mat[16 + 2] / tSpan;
      for (const side of [-0.5, 0.5]) {
        if (!offRoad(tx + tax * tSpan * side, tz + taz * tSpan * side)) {
          allOffRoads = false;
        }
      }
    }
  }
  check(
    marinasFound >= 3,
    `seed 20260101 -4..4 sweep found coastal marinas (${marinasFound})`
  );
  check(
    allDry,
    `every marina walkway inner end sits on dry drawn ground (lowest +${worstInner.toFixed(2)})`
  );
  check(
    allOffRoads,
    'every marina walkway and T-head clears highways, access roads, and slip roads'
  );
}

if (failed) {
  console.log('Marina tests failed');
  process.exit(1);
}
console.log('All marina tests passed');
