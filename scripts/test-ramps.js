#!/usr/bin/env node
/**
 * scripts/test-ramps.js
 *
 * Checks the wooden jump ramps (ramp-logic.js): the deck rises from the
 * ground at its front edge to its lip along the way it's turned (as
 * terrain-gen.js composeMatrix turns the drawn ramp), only a deck within a
 * step of the tyres is driven onto, its sides and tall end are walls while
 * its front edge isn't, and a buggy driven up it at speed leaves the lip
 * and flies well past it (ChillFlightLogic.stepBuggyVertical).
 */
import {
  RAMP,
  RAMP_STRIDE,
  rampBlocksIn,
  rampDeckIn,
  rampEnteredIn,
  rampProfile,
  rampTopIn,
} from '../ramp-logic.js';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {generateChunkData} from '../terrain-gen.js';

let failed = false;
function check(ok, what) {
  console.log(`  ${ok ? 'Passed' : 'FAILED'}: ${what}`);
  if (!ok) failed = true;
}

const BASE = 50;
const rot = 0.9;
const ramps = [100, 200, BASE, rot];
check(ramps.length === RAMP_STRIDE, 'ramps are 4 numbers each');
// A point along and across the ramp, in the world (a model's +z turned by
// rotY, its +x likewise)
const fx = Math.sin(rot);
const fz = Math.cos(rot);
const at = (along, across) => [
  100 + fx * along + fz * across,
  200 + fz * along - fx * across,
];
const top = (along, across = 0) => rampTopIn(ramps, ...at(along, across));
const L = RAMP.LENGTH;

check(rampProfile(0) === 0, 'the deck starts at the ground');
check(Math.abs(rampProfile(1) - 1) < 1e-9, 'the deck reaches the lip');
check(Math.abs(top(0.01) - BASE) < 0.01, 'its front edge is at the ground');
check(Math.abs(top(L - 0.01) - (BASE + RAMP.HEIGHT)) < 0.01, 'its lip');
check(top(L / 2) > BASE && top(L / 2) < BASE + RAMP.HEIGHT / 2, 'it curves up');
check(
  Math.abs(top(L / 2, RAMP.HALF_WIDTH - 0.5) - top(L / 2)) < 1e-6,
  'level across'
);
check(top(-1) === -Infinity && top(L + 1) === -Infinity, 'it ends');
check(top(L / 2, RAMP.HALF_WIDTH + 1) === -Infinity, 'it has sides');
check(rampTopIn(ramps, 100 - fx * 10, 200 - fz * 10) === -Infinity, 'facing');

const lipY = BASE + RAMP.HEIGHT;
check(
  rampDeckIn(ramps, ...at(L - 1, 0), BASE) === -Infinity,
  'a deck far above the tyres is no deck'
);
check(
  rampDeckIn(ramps, ...at(L - 1, 0), lipY - 0.3) > lipY - 1,
  'a deck at the tyres is driven on'
);
check(!rampBlocksIn(ramps, ...at(0.5, 0), BASE), 'its front edge is no wall');
check(
  rampBlocksIn(ramps, ...at(L * 0.8, RAMP.HALF_WIDTH + 1), BASE),
  'its high side is a wall'
);
check(rampBlocksIn(ramps, ...at(L + 1, 0), BASE), 'its tall end is a wall');
check(
  !rampBlocksIn(ramps, ...at(L * 0.8, 0), lipY),
  'no wall for one up on its deck'
);
check(
  !rampBlocksIn(ramps, ...at(L * 0.8, RAMP.HALF_WIDTH + 1), lipY + 5),
  'no wall for one flying over it'
);

// Front-entry crossing vs side/back/diagonal-cut barrier checks
{
  const [px, pz] = at(-2, 0);
  const [nx, nz] = at(13, 0);
  check(
    !rampBlocksIn(ramps, nx, nz, BASE, px, pz) &&
      rampEnteredIn(ramps, px, pz, nx, nz, BASE),
    'fast head-on crossing past front edge is not blocked and mounts the deck'
  );
  // Uphill run-up approach (tyres 1.8 below ramp base 10 units before front)
  const [ux, uz] = at(-10, 0);
  const [ux2, uz2] = at(5, 0);
  check(
    !rampBlocksIn(ramps, ux2, uz2, BASE - 1.8, ux, uz) &&
      rampEnteredIn(ramps, ux, uz, ux2, uz2, BASE - 1.8),
    'uphill run-up front entry is allowed and mounts the deck'
  );
  // Side wall hit
  const [sx, sz] = at(12, 12);
  const [sx2, sz2] = at(12, 8);
  check(
    rampBlocksIn(ramps, sx2, sz2, BASE, sx, sz) &&
      !rampEnteredIn(ramps, sx, sz, sx2, sz2, BASE),
    'side approach remains blocked'
  );
  // Back / tall end hit
  const [bx, bz] = at(28, 0);
  const [bx2, bz2] = at(23, 0);
  check(
    rampBlocksIn(ramps, bx2, bz2, BASE, bx, bz) &&
      !rampEnteredIn(ramps, bx, bz, bx2, bz2, BASE),
    'back approach remains blocked'
  );
  // Diagonal cut from outside front corner into side wall
  const [dx0, dz0] = at(-2, 14);
  const [dx1, dz1] = at(12, 2);
  check(
    rampBlocksIn(ramps, dx1, dz1, BASE, dx0, dz0) &&
      !rampEnteredIn(ramps, dx0, dz0, dx1, dz1, BASE),
    'diagonal cut through side wall remains blocked'
  );
}

// Drive up it at 60 fps (150), 30 fps (150), and 20 fps (300) mirroring buggy.js
for (const {label, speed, fps} of [
  {label: '60 fps at 150 units/s', speed: 150, fps: 60},
  {label: '30 fps at 150 units/s', speed: 150, fps: 30},
  {label: '20 fps at 300 units/s', speed: 300, fps: 20},
]) {
  const dt = 1 / fps;
  let along = -40;
  let y = BASE;
  let velY = 0;
  let airborne = false;
  let onRampDeck = false;
  let blocked = false;
  let rampTime = 0;
  let launchedAt = null;
  let landedAt = null;
  let peak = y;
  for (let f = 0; f < fps * 10 && landedAt === null; f++) {
    const oldAlong = along;
    const [oldX, oldZ] = at(oldAlong, 0);
    const nextAlong = oldAlong + speed * dt;
    const [nx, nz] = at(nextAlong, 0);
    if (
      !onRampDeck &&
      rampBlocksIn(ramps, nx, nz, y, oldX, oldZ) &&
      !rampBlocksIn(ramps, oldX, oldZ, y)
    ) {
      blocked = true;
      break;
    }
    along = nextAlong;
    const rampHere = rampTopIn(ramps, nx, nz);
    onRampDeck =
      rampHere > -Infinity &&
      (onRampDeck ||
        y >= rampHere - RAMP.STEP ||
        rampEnteredIn(ramps, oldX, oldZ, nx, nz, y));
    const deck = onRampDeck ? rampHere : rampDeckIn(ramps, nx, nz, y);
    const height = Math.max(BASE, deck);
    let slope = 0;
    if (deck > -Infinity) {
      const ahead = onRampDeck
        ? rampTopIn(ramps, ...at(along + 1, 0))
        : rampDeckIn(ramps, ...at(along + 1, 0), y);
      const behind = onRampDeck
        ? rampTopIn(ramps, ...at(along - 1, 0))
        : rampDeckIn(ramps, ...at(along - 1, 0), y);
      slope =
        ahead > -Infinity && behind > -Infinity
          ? (ahead - behind) / 2
          : ahead > -Infinity
            ? ahead - deck
            : deck - behind;
    }
    const res = ChillFlightLogic.stepBuggyVertical({
      y,
      velY,
      airborne,
      surfaceHeight: height,
      groundVelY: speed * slope,
      onWater: false,
      rampTime,
      dt,
    });
    if (res.airborne && !airborne && launchedAt === null) launchedAt = along;
    if (!res.airborne && airborne) landedAt = along;
    ({y, velY, airborne, rampTime} = res);
    peak = Math.max(peak, y);
  }
  console.log(
    `  (${label}: left at ${launchedAt?.toFixed(1)}, peak ${(peak - BASE).toFixed(1)} up, landed at ${landedAt?.toFixed(1)})`
  );
  check(!blocked, `${label}: front entry is never blocked`);
  check(
    launchedAt !== null && Math.abs(launchedAt - L) < speed * dt + 4,
    `${label}: it leaves the ground at the lip`
  );
  check(peak - BASE > 15, `${label}: it flies well up`);
  check(
    landedAt !== null && landedAt - L > 150,
    `${label}: and lands well past it`
  );
}

// Procedural drawn-mesh alignment sweep on pinned seed 20260101
{
  const SEED = 20260101;
  ChillFlightLogic.WORLD_SEED = SEED;
  simplex.seed(SEED);
  const chunkSize = 1500;
  const segments = 40;
  const step = chunkSize / segments;
  const half = chunkSize / 2;
  const elevParams = {
    WATER_LEVEL: 40,
    MOUNTAIN_LEVEL: 180,
    MAP_WORLD_SIZE: 10000,
    MAP_HEIGHT_SCALE: 400,
  };
  const meshGroundIn = (res, worldOffsetX, worldOffsetZ, wx, wz) => {
    const hg = res.buffers.heightGrid;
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

  let found = 0;
  let flushOk = true;
  let worstFloat = -Infinity;
  let worstBury = Infinity;
  for (let cx = -3; cx <= 3; cx++) {
    for (let cz = -3; cz <= 3; cz++) {
      const {result} = generateChunkData({
        chunkX: cx,
        chunkZ: cz,
        chunkSize,
        segments,
        elevParams,
        worldSeed: SEED,
        enableObjects: true,
      });
      for (
        let i = 0;
        i + RAMP_STRIDE <= result.ramps.length;
        i += RAMP_STRIDE
      ) {
        found++;
        const rx = result.ramps[i];
        const rz = result.ramps[i + 1];
        const ry = result.ramps[i + 2];
        const mesh = meshGroundIn(
          result,
          cx * chunkSize,
          cz * chunkSize,
          rx,
          rz
        );
        const diff = ry - mesh;
        worstFloat = Math.max(worstFloat, diff);
        worstBury = Math.min(worstBury, diff);
        if (diff > 0.01 || diff < -1.0) flushOk = false;
      }
    }
  }
  console.log(
    `  (seed 20260101 -3..3: ${found} ramps, ry - mesh in [${worstBury.toFixed(2)}, ${worstFloat.toFixed(2)}])`
  );
  check(
    found >= 4,
    `seed 20260101 -3..3 generates healthy ramp density (${found} ramps)`
  );
  check(
    flushOk,
    `every ramp sits flush on drawn terrain mesh (diff in [${worstBury.toFixed(2)}, ${worstFloat.toFixed(2)}])`
  );
}

if (failed) {
  console.error('\nRamp tests failed');
  process.exit(1);
}
console.log('\nRamp tests passed');
