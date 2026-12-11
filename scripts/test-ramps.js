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
  rampProfile,
  rampTopIn,
} from '../ramp-logic.js';
import {ChillFlightLogic} from '../chill-flight-logic.js';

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

// Drive up it at 150 units/s (about 80 km/h) from 40 back, 60 fps
{
  const speed = 150;
  const dt = 1 / 60;
  let along = -40;
  let y = BASE;
  let velY = 0;
  let airborne = false;
  let rampTime = 0;
  let launchedAt = null;
  let landedAt = null;
  let peak = y;
  for (let f = 0; f < 600 && landedAt === null; f++) {
    along += speed * dt;
    const deck = rampDeckIn(ramps, ...at(along, 0), y);
    const height = Math.max(BASE, deck);
    let slope = 0;
    if (deck > -Infinity) {
      const ahead = rampDeckIn(ramps, ...at(along + 1, 0), y);
      const behind = rampDeckIn(ramps, ...at(along - 1, 0), y);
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
    `  (left at ${launchedAt?.toFixed(1)}, peak ${(peak - BASE).toFixed(1)} up, landed at ${landedAt?.toFixed(1)})`
  );
  check(
    launchedAt !== null && Math.abs(launchedAt - L) < 4,
    'it leaves the ground at the lip'
  );
  check(peak - BASE > 15, 'it flies well up');
  check(landedAt !== null && landedAt - L > 150, 'and lands well past it');
}

if (failed) {
  console.error('\nRamp tests failed');
  process.exit(1);
}
console.log('\nRamp tests passed');
