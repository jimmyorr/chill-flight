#!/usr/bin/env node
/**
 * scripts/test-fishing.js
 *
 * Verifies fishing-logic.js across multiple world seeds:
 * - All three scenic spots (Pond, Pier, Fishing boat) are found deterministically
 *   with valid shoreline/open-water depth and clear of roads, rails, and airports.
 * - Breathing-pace cast charge (~2.2s rise), tap-cast forgiveness, distance-scaled
 *   flight arc, slow manual retrieve (never instant), rising-fish swirls,
 *   Cast n Chill-inspired push-and-pull reeling (zero line snaps), manual-dismiss
 *   catch showcase with Keep/Release & Catch log, and Chill auto-fishing mode.
 * - Catch catalog filtering, size bounds, night squid boost, ripple ring buffer,
 *   4-point swell buoyancy, and ambient underwater fish steering behave cleanly.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {
  BITE_WINDOW,
  CAST_RANGE,
  CATCH_DISMISS_GUARD,
  CATCH_DISPLAY_TIME,
  CHARGE_RISE_TIME,
  FISHING_CATCHES,
  LEGENDS,
  computeFightTier,
  kindsFound,
  legendOf,
  FISHING_SPOTS,
  MAX_RIPPLES,
  boatBuoyancy,
  createAmbientFish,
  createFishingState,
  createRipples,
  dismissCatch,
  findFishingSpots,
  makeFishingRng,
  maxWaterCastDist,
  FAIR_DAY,
  bitesNow,
  outNow,
  readJournal,
  recordCatch,
  pickCatch,
  pullLine,
  releaseCast,
  setActionHeld,
  spawnRipple,
  spawnSwirl,
  spotCastMax,
  startCharge,
  stepAmbientFish,
  stepFishing,
} from '../fishing-logic.js';
import {catchModel, deformCatchGeometry} from '../fishing-models.js';
import * as THREE from 'three';
import {DOG_POSES, DOG_REST, createDog, createDogMind} from '../fishing-dog.js';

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
const inTheWay = [];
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
    // Nothing but water in front of the pier, and all round the boat
    const ways = s.id === 'pond' ? 0 : s.id === 'pier' ? 7 : 24;
    const far = s.id === 'pier' ? 300 : 400;
    for (let i = 0; i < ways; i++) {
      const yaw =
        s.yaw + (s.id === 'pier' ? (i - 3) * 0.2 : (i / 24) * Math.PI * 2);
      for (let d = 80; d <= far; d += 20) {
        const h = height(s.x + Math.sin(yaw) * d, s.z + Math.cos(yaw) * d);
        if (h > WATER_LEVEL) inTheWay.push(`${seed} ${s.id} ${d}`);
      }
    }
    if (s.id === 'boat' && WATER_LEVEL - height(s.x, s.z) < 5.5) {
      boatDeepEnough = false;
    }
  }
}
check(allThree, `all 3 fishing spots found across ${SEEDS.length} world seeds`);
check(allClear, 'every fishing spot clears roads, railways, and airfields');
check(allCastOverWater, 'every fishing spot casts cleanly over water');
check(
  !inTheWay.length,
  `no land close ahead of the pier or round the boat (${inTheWay})`
);
check(boatDeepEnough, 'fishing boat spot sits in deep open water');

// 2. Breathing-pace cast charge, push-and-pull reeling, and user-dismissed catch showcase
{
  const fs = createFishingState('pond', 1234);
  check(fs.phase === 'idle', 'starts in idle phase');
  check(
    startCharge(fs) && fs.phase === 'charging' && fs.charge === 0,
    'startCharge enters charging smoothly from 0'
  );
  // Halfway through rise (~1.1s) should be near 0.5, NOT already maxed
  for (let i = 0; i < 22; i++) stepFishing(fs, 0.05);
  check(
    fs.charge > 0.42 && fs.charge < 0.58,
    `breathing-pace charge is mid-bar after 1.1s (${fs.charge.toFixed(2)})`
  );
  // At 2.2s full rise reaches ~1.0
  for (let i = 0; i < 22; i++) stepFishing(fs, 0.05);
  check(
    fs.charge > 0.96,
    `charge peaks gracefully at ${CHARGE_RISE_TIME}s (${fs.charge.toFixed(2)})`
  );
  check(
    releaseCast(fs, 0, 0, 0, WATER_LEVEL) &&
      fs.phase === 'casting' &&
      fs.castDuration > 1.0,
    'releaseCast launches bobber with distance-scaled arc duration'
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

  // Wait for next bite and hook
  let nextBite = false;
  for (let t = 0; t < 15 && !nextBite; t += 0.05) {
    if (stepFishing(fs, 0.05).includes('bite')) nextBite = true;
  }
  check(
    nextBite && pullLine(fs) === 'hooked' && fs.phase === 'reeling',
    'pullLine hooks on bite'
  );

  // Hold during resting, ease off during pulling (zero snap-off)
  let caught = false;
  let reelTime = 0;
  for (let t = 0; t < 20 && !caught; t += 0.05) {
    setActionHeld(fs, fs.fishEffort === 'resting');
    const evs = stepFishing(fs, 0.05);
    reelTime += 0.05;
    if (evs.includes('caught')) caught = true;
  }
  check(
    caught &&
      reelTime >= 2.2 &&
      fs.phase === 'caught' &&
      fs.caughtCount === 1 &&
      fs.lastCatch?.spot === 'pond' &&
      fs.lastCatchMeta?.isNewSpecies === true,
    `push-and-pull reeling lands a pond catch in ${reelTime.toFixed(1)}s and logs new species`
  );

  // Manual mode MUST wait indefinitely for user dismissal (never auto-disappears)
  for (let t = 0; t < 30; t += 0.25) stepFishing(fs, 0.25);
  check(
    fs.phase === 'caught',
    'catch showcase waits indefinitely for user dismissal in manual mode'
  );

  // Accidental skip guard prevents dismissing right at landing
  fs.phaseTime = 0.1;
  check(
    dismissCatch(fs, 'keep') === null && fs.phase === 'caught',
    `dismissCatch ignores accidental taps before ${CATCH_DISMISS_GUARD}s`
  );
  fs.phaseTime = 1.0;
  check(
    dismissCatch(fs, 'keep') === 'kept' &&
      fs.phase === 'idle' &&
      fs.log[fs.lastCatch.id]?.keptCount === 1,
    'dismissCatch(keep) logs kept catch and returns cleanly to idle'
  );
}

// 3. Slow manual retrieve glides in smoothly (never instantaneous) + tap forgiveness
{
  const fs = createFishingState('pier', 99);
  startCharge(fs);
  stepFishing(fs, 0.08);
  releaseCast(fs, 0, 0, 0, WATER_LEVEL);
  check(
    fs.charge === 0.52,
    'quick tap cast (<0.22s) launches relaxed medium cast'
  );
  for (let i = 0; i < 40 && fs.phase === 'casting'; i++) stepFishing(fs, 0.05);
  check(fs.phase === 'waiting', 'bobber settles into waiting');

  const startDist = Math.hypot(fs.bobber.x, fs.bobber.z);
  pullLine(fs);
  stepFishing(fs, 0.1);
  check(
    fs.phase === 'waiting' &&
      fs.isRetrieving &&
      Math.hypot(fs.bobber.x, fs.bobber.z) < startDist,
    'retrieve glides bobber smoothly across water instead of snapping instantly'
  );

  let retrieved = false;
  for (let t = 0; t < 8 && !retrieved; t += 0.05) {
    // Keep holding retrieve until lift completes (or a lure-tease strike hits)
    const evs = stepFishing(fs, 0.05);
    if (evs.includes('retrieved') || evs.includes('bite')) {
      retrieved = true;
    }
  }
  check(
    retrieved,
    'holding retrieve either lifts out cleanly or coaxes a lure-tease bite'
  );
}

// 4. Rising-fish swirl bonus, expanded water-clamped cast range, & Chill mode
{
  const fs = createFishingState('pond', 2026);
  const sw = spawnSwirl(fs, 0, 0, 0);
  const pondMax = spotCastMax('pond');
  fs.castAimOffset = sw.aimOffset;
  fs.charge = (sw.dist - CAST_RANGE.MIN) / (pondMax - CAST_RANGE.MIN);
  fs.phase = 'charging';
  fs.phaseTime = 0.5;
  releaseCast(fs, 0, 0, 0, WATER_LEVEL);
  let swirlHit = false;
  for (let i = 0; i < 60 && fs.phase === 'casting'; i++) {
    if (stepFishing(fs, 0.05).includes('swirl_hit')) swirlHit = true;
  }
  check(
    swirlHit && fs.inSwirl && fs.waitDuration < 5.0,
    'casting into a rising-fish swirl triggers swirl_hit and shortens wait'
  );

  // Full-strength cast reaches far out over open water and clamps cleanly short of a bank
  const boatFs = createFishingState('boat', 404);
  boatFs.phase = 'charging';
  boatFs.phaseTime = 2.2;
  boatFs.charge = 1.0;
  releaseCast(boatFs, 0, 0, 0, WATER_LEVEL);
  check(
    boatFs.castDist >= 150,
    `full-strength boat cast reaches open water (${boatFs.castDist.toFixed(0)} u)`
  );
  const clamped = maxWaterCastDist(
    0,
    0,
    0,
    (_x, z) => (z >= 84 ? WATER_LEVEL + 2 : WATER_LEVEL - 5),
    WATER_LEVEL,
    160
  );
  check(
    clamped >= 60 && clamped <= 78,
    `maxWaterCastDist stops cleanly short of a far bank (${clamped} u)`
  );

  // Reeling duration scales naturally with hooked cast distance
  const measureReel = (charge) => {
    const st = createFishingState('boat', 777);
    st.phase = 'charging';
    st.phaseTime = 2.2;
    st.charge = charge;
    releaseCast(st, 0, 0, 0, WATER_LEVEL);
    for (let i = 0; i < 400 && st.phase !== 'bite'; i++) {
      stepFishing(st, 0.05);
    }
    pullLine(st, false);
    let secs = 0;
    for (let i = 0; i < 400 && st.phase === 'reeling'; i++) {
      setActionHeld(st, st.fishEffort === 'resting');
      stepFishing(st, 0.05);
      secs += 0.05;
    }
    return secs;
  };
  const shortReel = measureReel(0.05);
  const longReel = measureReel(1.0);
  check(
    longReel > shortReel + 1.5,
    `reeling scales naturally with cast distance (${shortReel.toFixed(1)}s short vs ${longReel.toFixed(1)}s long)`
  );

  // Ignoring Ease off at sustained redline tension lets fighting fish slip the hook
  {
    const brute = createFishingState('boat', 888);
    brute.phase = 'reeling';
    brute.hookDist = 120;
    brute.fightTier = 2;
    brute.isInanimate = false;
    brute.fishEffort = 'pulling';
    brute.effortTimer = 4.0;
    brute.tension = 0.85;
    brute.reelProgress = 0.35;
    setActionHeld(brute, true);
    let escaped = false;
    for (let i = 0; i < 60 && !escaped; i++) {
      if (stepFishing(brute, 0.05).includes('escaped')) escaped = true;
    }
    check(
      escaped && brute.phase === 'idle',
      'ignoring Ease off at sustained redline lets fighting fish slip the hook'
    );
  }

  // All 15 sculpted catch models produce rich finite vertex/normal geometry + live tail swish
  let allModelsValid = true;
  let liveFishCount = 0;
  for (const item of FISHING_CATCHES) {
    const geo = catchModel(item.shape, item.colors);
    const pos = geo.attributes.position;
    if (!pos || pos.count < 60) allModelsValid = false;
    for (let i = 0; i < pos.array.length; i++) {
      if (!Number.isFinite(pos.array[i])) allModelsValid = false;
    }
    if (geo.userData.tailW) {
      liveFishCount++;
      deformCatchGeometry(geo, 1.5, 0.25);
      for (let i = 0; i < pos.array.length; i++) {
        if (!Number.isFinite(pos.array[i])) allModelsValid = false;
      }
    }
    geo.dispose();
  }
  check(
    allModelsValid && liveFishCount >= 10,
    `all ${FISHING_CATCHES.length} sculpted catch models build cleanly (${liveFishCount} with live tail swish)`
  );

  const chill = createFishingState('boat', 303);
  chill.chillMode = true;
  let sawAutoCast = false;
  let sawCaught = false;
  let sawAutoKept = false;
  for (let t = 0; t < 35 && !sawAutoKept; t += 0.05) {
    const evs = stepFishing(chill, 0.05, false, {x: 0, z: 0}, 0, WATER_LEVEL);
    if (evs.includes('auto_cast')) sawAutoCast = true;
    if (evs.includes('caught')) sawCaught = true;
    if (evs.includes('kept')) sawAutoKept = true;
  }
  check(
    sawAutoCast && sawCaught && sawAutoKept && chill.caughtCount >= 1,
    `Chill mode completes full auto-cast, reel, and ${CATCH_DISPLAY_TIME}s showcase cycle`
  );
}

// 5. Catch pools, size bounds, and night squid boost
{
  const rng = makeFishingRng(777);
  let validAll = true;
  for (const spot of ['pond', 'pier', 'boat']) {
    for (let i = 0; i < 40; i++) {
      const c = pickCatch(spot, FAIR_DAY, rng);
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
    if (pickCatch('boat', FAIR_DAY, rDay).id === 'lantern-squid') daySquid++;
    if (pickCatch('boat', outNow(-0.5), rNight).id === 'lantern-squid')
      nightSquid++;
  }
  check(
    nightSquid > daySquid,
    `lantern squid is more common at night (${nightSquid} vs ${daySquid})`
  );
  for (const item of FISHING_CATCHES.filter((c) => c.bites)) {
    const right =
      item.bites === 'rain'
        ? outNow(0.8, 1)
        : outNow({night: -0.5, low: 0.1, day: 0.8}[item.bites]);
    const wrong = item.bites === 'day' ? outNow(-0.5) : FAIR_DAY;
    const tally = (now) => {
      const r = makeFishingRng(99);
      let n = 0;
      for (let i = 0; i < 600; i++) {
        if (pickCatch(item.spot, now, r).id === item.id) n++;
      }
      return n;
    };
    const [often, seldom] = [tally(right), tally(wrong)];
    check(
      bitesNow(item, right) && often > seldom * 2 && seldom > 10,
      `${item.id} bites most at its own time (${often} against ${seldom}), but never only then`
    );
  }
  // The day's legend: one a day, each in its turn, and only at its own time
  const days = Array.from({length: 60}, (_, i) => legendOf(20270101 + i));
  check(
    LEGENDS.every((l) => days.filter((d) => d === l).length > 8) &&
      legendOf(42) === legendOf(42),
    'every day has its legend, and each of them gets its days'
  );
  for (const legend of LEGENDS) {
    const sun = {night: -0.5, low: 0.1, day: 0.8};
    const tally = (time, spot, about = legend) => {
      const r = makeFishingRng(5);
      const now = {...outNow(sun[time]), legend: about};
      let n = 0;
      for (let i = 0; i < 400; i++) {
        const c = pickCatch(spot, now, r);
        if (c.id !== legend.id) continue;
        n++;
        if (c.sizeCm < c.minCm || c.sizeCm > c.maxCm) n = -Infinity;
        if (computeFightTier(c).tier !== 2) n = -Infinity;
      }
      return n;
    };
    const own = tally(legend.bites, legend.spot);
    const other = tally(legend.bites === 'day' ? 'night' : 'day', legend.spot);
    const away = tally(legend.bites, legend.spot === 'pond' ? 'pier' : 'pond');
    const none = tally(legend.bites, legend.spot, null);
    check(
      own > 30 && own < 100 && !other && !away && !none,
      `${legend.id} takes the hook ${own} times in 400, at its own spot and time only`
    );
  }
  const big = {'king-tuna': {count: 1, bestCm: 170, keptCount: 0}};
  check(
    readJournal(big)['king-tuna'].bestCm === 170 && kindsFound(big) === 0,
    'a legend is kept in the journal, beside the usual kinds'
  );
  const journal = {};
  const caught = pickCatch('pond', FAIR_DAY, rDay);
  recordCatch(journal, caught, true);
  const back = readJournal(JSON.parse(JSON.stringify(journal)));
  check(
    back[caught.id]?.bestCm === caught.sizeCm && back[caught.id].count === 1,
    'the journal reads back what was saved'
  );
  check(
    [
      null,
      'x',
      [],
      {sunfish: {count: 'a'}},
      {sunfish: {count: 1, bestCm: 900}},
      {shark: {count: 1, bestCm: 9}},
    ].every((bad) => Object.keys(readJournal(bad)).length === 0),
    'a damaged journal reads as an empty one'
  );
  check(FISHING_CATCHES.length >= 12, 'catch catalog has rich cozy variety');
}

// 6. Ripple ring buffer wrapping & 4-point buoyancy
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

// 7. Ambient underwater fish approach bobber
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

// --- The dog ---
{
  const {mesh, apply} = createDog(new THREE.MeshBasicMaterial());
  const at = mesh.geometry.attributes.position;
  const corner = new THREE.Vector3();
  // Its lowest and highest corner as posed, and how far it reaches
  const extent = () => {
    mesh.updateMatrixWorld(true);
    mesh.skeleton.update();
    const box = new THREE.Box3();
    for (let i = 0; i < at.count; i++) {
      mesh.applyBoneTransform(i, corner.fromBufferAttribute(at, i));
      box.expandByPoint(corner);
    }
    return box;
  };
  const mind = createDogMind(makeFishingRng(7));
  const look = {yaw: -1.4, up: 0.5};
  const now = {
    float: {yaw: 0.2, up: -0.2},
    fish: look,
    you: {yaw: -2.9, up: 0.4},
  };
  let sound = true;
  let worst = 0;
  const seen = [];
  const run = (seconds, more) => {
    for (let t = 0; t < seconds; t += 1 / 30) {
      mind.step(1 / 30, {...now, phaseTime: t, ...more});
      if (seen.at(-1) !== mind.stance) seen.push(mind.stance);
      if (Math.round(t * 30) % 12) continue;
      apply(mind.pose);
      const box = extent();
      worst = Math.min(worst, box.min.y);
      sound &&=
        Number.isFinite(box.min.y) &&
        box.max.y < 2.7 &&
        box.max.y > 0.6 &&
        box.max.x - box.min.x < 2.4 &&
        box.max.z - box.min.z < 3.2;
    }
  };
  run(DOG_REST.DOZE + 8, {phase: 'waiting'});
  check(
    seen.join() === 'sit,lie,doze' && mind.pose.blink > 0.95,
    `The dog lies down and drops off when nothing bites (${seen.join(', ')})`
  );
  run(1, {phase: 'waiting', alert: 0.8});
  check(
    mind.stance === 'sit' || mind.stance === 'lie',
    'A nibble wakes the dog'
  );
  run(1.5, {phase: 'bite', alert: 2});
  check(mind.stance === 'stand', 'The dog is on its feet at a bite');
  run(4, {phase: 'reeling'});
  run(5, {phase: 'caught'});
  check(
    mind.stance === 'sit' && Math.abs(mind.facing + 1.1) < 0.1,
    `The dog turns round to the fish (${mind.facing.toFixed(2)})`
  );
  run(3, {phase: 'idle', petting: 2});
  run(3, {phase: 'idle'});
  check(Math.abs(mind.facing) < 0.05, 'and back to the water');
  check(
    sound && worst > -0.12,
    `The dog holds together in every pose (lowest ${worst.toFixed(2)})`
  );
  check(
    at.count / 3 < 2400 && Object.keys(DOG_POSES).length === 4,
    `The dog is ${at.count / 3} triangles`
  );
}

if (failed) process.exit(1);
console.log('All fishing tests passed.');
