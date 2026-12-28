#!/usr/bin/env node
/**
 * scripts/test-fishing.js
 *
 * Verifies fishing-logic.js across multiple world seeds:
 * - All three scenic spots (Pond, Pier, Fishing boat) are found deterministically
 *   with valid shoreline/open-water depth and clear of roads, rails, and airports.
 * - Full chill cast/wait/nibble/bite/reel/catch state machine works without fail states.
 * - Catch catalog filtering, size bounds, night squid boost, ripple ring buffer,
 *   4-point swell buoyancy, and ambient underwater fish steering behave cleanly.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {
  BITE_WINDOW,
  CAST_FLIGHT_TIME,
  CATCH_DISPLAY_TIME,
  FISHING_CATCHES,
  FISHING_SPOTS,
  MAX_RIPPLES,
  REEL_TIME,
  boatBuoyancy,
  createAmbientFish,
  createFishingState,
  createRipples,
  findFishingSpots,
  makeFishingRng,
  pickCatch,
  pullLine,
  releaseCast,
  spawnRipple,
  startCharge,
  stepAmbientFish,
  stepFishing,
} from '../fishing-logic.js';

let failed = false;
function check(ok, what) {
  console.log(`  ${ok ? 'Passed' : 'FAILED'}: ${what}`);
  if (!ok) failed = true;
}

const WATER_LEVEL = 40;
const elevParams = {
  WATER_LEVEL,
  MOUNTAIN_LEVEL: 180,
  MAP_WORLD_SIZE: 10000,
  MAP_HEIGHT_SCALE: 400,
};
const height = (x, z) =>
  ChillFlightLogic.getElevation(x, z, simplex, elevParams);
const blocked = (x, z) =>
  ChillFlightLogic.roadDistance(x, z) < 55 ||
  ChillFlightLogic.railDistance(x, z) < 55 ||
  ChillFlightLogic.isOnAirport(x, z, 65);

console.log('Testing fishing...');

// 1. Multi-seed scenic spot placement
const SEEDS = [
  42, 7, 20260914, 20261227, 20270101, 20270415, 20270704, 20271031,
];
let allThree = true;
let allClear = true;
let allCastOverWater = true;
let boatDeepEnough = true;
for (const seed of SEEDS) {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  const spots = findFishingSpots(height, blocked, seed, WATER_LEVEL);
  if (
    spots.length !== 3 ||
    spots.map((s) => s.id).join(',') !==
      FISHING_SPOTS.map((s) => s.id).join(',')
  ) {
    allThree = false;
  }
  for (const s of spots) {
    if (blocked(s.x, s.z)) allClear = false;
    const castX = s.x + Math.sin(s.yaw) * 45;
    const castZ = s.z + Math.cos(s.yaw) * 45;
    if (height(castX, castZ) >= WATER_LEVEL) allCastOverWater = false;
    if (s.id === 'boat' && WATER_LEVEL - height(s.x, s.z) < 5.5) {
      boatDeepEnough = false;
    }
  }
}
check(allThree, `all 3 fishing spots found across ${SEEDS.length} world seeds`);
check(allClear, 'every fishing spot clears roads, railways, and airfields');
check(allCastOverWater, 'every fishing spot casts cleanly over water');
check(boatDeepEnough, 'fishing boat spot sits in deep open water');

// 2. Full chill cast -> wait -> nibble -> bite -> reel -> catch loop
{
  const fs = createFishingState('pond', 1234);
  check(fs.phase === 'idle', 'starts in idle phase');
  check(
    startCharge(fs) && fs.phase === 'charging',
    'startCharge enters charging'
  );
  for (let i = 0; i < 12; i++) stepFishing(fs, 0.05);
  check(
    fs.charge >= 0.2 && fs.charge <= 1.0,
    'cast charge stays in [0.2, 1.0]'
  );
  check(
    releaseCast(fs, 0, 0, 0, WATER_LEVEL) && fs.phase === 'casting',
    'releaseCast launches bobber'
  );

  let landed = false;
  let sawNibble = false;
  let sawBite = false;
  for (let t = 0; t < 20 && !sawBite; t += 0.05) {
    const evs = stepFishing(fs, 0.05, false);
    if (evs.includes('landed')) landed = true;
    if (evs.includes('nibble')) sawNibble = true;
    if (evs.includes('bite')) sawBite = true;
  }
  check(landed, 'bobber emits landed event after flight');
  check(sawNibble, 'waiting phase produces at least one gentle nibble');
  check(sawBite && fs.phase === 'bite', 'transitions cleanly to bite phase');

  // Missed bite is chill: swims away gently back to waiting (no failure)
  let swamAway = false;
  for (let t = 0; t < BITE_WINDOW + 0.5 && !swamAway; t += 0.05) {
    if (stepFishing(fs, 0.05).includes('swam_away')) swamAway = true;
  }
  check(
    swamAway && fs.phase === 'waiting',
    'missed bite gently returns to waiting with no fail state'
  );

  // Wait for next bite and reel it in
  let nextBite = false;
  for (let t = 0; t < 15 && !nextBite; t += 0.05) {
    if (stepFishing(fs, 0.05).includes('bite')) nextBite = true;
  }
  check(
    nextBite && pullLine(fs) === 'hooked' && fs.phase === 'reeling',
    'pullLine hooks on bite'
  );

  let caught = false;
  for (let t = 0; t < REEL_TIME + 0.5 && !caught; t += 0.05) {
    if (stepFishing(fs, 0.05).includes('caught')) caught = true;
  }
  check(
    caught &&
      fs.phase === 'caught' &&
      fs.caughtCount === 1 &&
      fs.lastCatch?.spot === 'pond',
    'reeling lands a pond catch and increments counter'
  );

  let cleared = false;
  for (let t = 0; t < CATCH_DISPLAY_TIME + 0.5 && !cleared; t += 0.05) {
    if (stepFishing(fs, 0.05).includes('cleared')) cleared = true;
  }
  check(
    cleared && fs.phase === 'idle',
    'catch reveal auto-clears back to idle'
  );
}

// 3. Early retrieve during waiting returns peacefully to idle
{
  const fs = createFishingState('pier', 99);
  releaseCast(fs, 0, 0, 0, WATER_LEVEL);
  stepFishing(fs, CAST_FLIGHT_TIME + 0.1);
  check(
    fs.phase === 'waiting' &&
      pullLine(fs) === 'retrieved' &&
      fs.phase === 'idle',
    'early retrieve during waiting returns smoothly to idle'
  );
}

// 4. Catch pools, size bounds, and night squid boost
{
  const rng = makeFishingRng(777);
  let validAll = true;
  for (const spot of ['pond', 'pier', 'boat']) {
    for (let i = 0; i < 40; i++) {
      const c = pickCatch(spot, false, rng);
      if (c.spot !== spot || c.sizeCm < c.minCm || c.sizeCm > c.maxCm) {
        validAll = false;
      }
    }
  }
  check(validAll, 'pickCatch returns spot-matched catches within size bounds');

  let daySquid = 0;
  let nightSquid = 0;
  const rDay = makeFishingRng(2026);
  const rNight = makeFishingRng(2026);
  for (let i = 0; i < 400; i++) {
    if (pickCatch('boat', false, rDay).id === 'lantern-squid') daySquid++;
    if (pickCatch('boat', true, rNight).id === 'lantern-squid') nightSquid++;
  }
  check(
    nightSquid > daySquid,
    `lantern squid is more common at night (${nightSquid} vs ${daySquid})`
  );
  check(FISHING_CATCHES.length >= 12, 'catch catalog has rich cozy variety');
}

// 5. Ripple ring buffer wrapping & 4-point buoyancy
{
  const rip = createRipples();
  for (let i = 0; i < MAX_RIPPLES + 5; i++) {
    spawnRipple(rip, i * 2, i * 3, i * 0.5, 1.0);
  }
  check(
    rip.items.length === MAX_RIPPLES && rip.next === 5,
    'ripple ring buffer wraps cleanly at MAX_RIPPLES'
  );

  const flat = boatBuoyancy(0, 0, 0, 0, 7, 3, () => 0);
  const tilted = boatBuoyancy(0, 0, 0, 0, 7, 3, (x, z) => 0.1 * z + 0.05 * x);
  check(
    flat.y === 0 && flat.pitch === 0 && flat.roll === 0,
    '4-point buoyancy is level on calm water'
  );
  check(
    tilted.pitch > 0 && tilted.roll > 0,
    '4-point buoyancy pitches and rolls with wave slope'
  );
}

// 6. Ambient underwater fish approach bobber
{
  const rng = makeFishingRng(55);
  const fish = createAmbientFish(6, rng);
  stepAmbientFish(fish, 0.016, 0, 0, 0, 1, null);
  const bobber = {active: true, x: 0, z: 32, biting: false};
  for (let i = 0; i < 80; i++) {
    stepAmbientFish(fish, 0.05, 0, 0, 0, 1, bobber);
  }
  const curious = fish.find((f) => f.curious);
  const dist = curious
    ? Math.hypot(curious.x - bobber.x, curious.z - bobber.z)
    : Infinity;
  check(
    Boolean(curious) && dist < 8,
    `curious underwater fish approaches bobber (${dist.toFixed(1)} u)`
  );
}

if (failed) process.exit(1);
console.log('All fishing tests passed.');
