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
  BOIL_COUNT,
  CAST_RANGE,
  CATCH_DISMISS_GUARD,
  CATCH_DISPLAY_TIME,
  CHARGE_RISE_TIME,
  FISHING_CATCHES,
  LEGENDS,
  PELICANS_PER_BOIL,
  SHARP_HOOK_WINDOW,
  WATER_FISH_COUNT,
  computeFightTier,
  isTrophyCatch,
  kindsFound,
  legendOf,
  FISHING_SPOTS,
  MAX_RIPPLES,
  boatBuoyancy,
  cancelCharge,
  createAmbientFish,
  createBoatState,
  createBoils,
  createFishingState,
  createRipples,
  createWaterFish,
  dismissCatch,
  findFishingSpots,
  findNearBoil,
  findNearFish,
  makeFishingRng,
  maxWaterCastDist,
  pelicanPose,
  FAIR_DAY,
  bitesNow,
  outNow,
  readJournal,
  recordCatch,
  pickCatch,
  pullLine,
  releaseCast,
  setActionHeld,
  setDirectCharge,
  setRodLean,
  spawnRipple,
  spawnSwirl,
  spotCastMax,
  startCharge,
  stepAmbientFish,
  stepBoat,
  stepBoils,
  stepFishing,
  stepWaterFish,
  twitchLine,
} from '../fishing-logic.js';
import {
  catchModel,
  deformCatchGeometry,
  fishingOarModel,
} from '../fishing-models.js';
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
  for (let t = 0; t < 25 && !sawBite; t += 0.05) {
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
  for (let t = 0; t < 20 && !nextBite; t += 0.05) {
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
    swirlHit && fs.inSwirl && fs.waitDuration >= 5.0 && fs.waitDuration <= 8.5,
    `casting into a rising-fish swirl triggers swirl_hit with meditative shortened wait (${fs.waitDuration.toFixed(1)}s)`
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
    for (let i = 0; i < 500 && st.phase !== 'bite'; i++) {
      stepFishing(st, 0.05);
    }
    pullLine(st, false);
    let secs = 0;
    for (let i = 0; i < 500 && st.phase === 'reeling'; i++) {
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

  // Holding straight down without leaning or easing off strips line and stalls (zero fail state)
  {
    const brute = createFishingState('pond', 888);
    brute.phase = 'bite';
    brute.phaseTime = 0.2;
    brute.bobber.startX = 0;
    brute.bobber.startZ = 0;
    brute.bobber.x = 0;
    brute.bobber.z = 55;
    const trout = FISHING_CATCHES.find((c) => c.id === 'rainbow-trout');
    brute.waterFish = [
      {
        id: 501,
        item: {...trout, sizeCm: 36},
        x: 0,
        z: 55,
      },
    ];
    brute.targetFishId = 501;
    pullLine(brute, FAIR_DAY);
    setActionHeld(brute, true);
    setRodLean(brute, 0);
    let sawLineSlip = false;
    for (let i = 0; i < 240; i++) {
      const evs = stepFishing(brute, 0.05, FAIR_DAY);
      if (evs.includes('line_slip')) sawLineSlip = true;
    }
    const stalled =
      brute.phase === 'reeling' && sawLineSlip && brute.reelProgress < 0.2;
    // Once the player starts easing off or counter-leaning, the same fish lands cleanly
    for (let i = 0; i < 300 && brute.phase !== 'caught'; i++) {
      setActionHeld(brute, brute.fishEffort !== 'leaping');
      setRodLean(brute, brute.fishRunDir ? -brute.fishRunDir : 0);
      stepFishing(brute, 0.05, FAIR_DAY);
    }
    check(
      stalled && brute.phase === 'caught',
      'holding blindly strips line and stalls indefinitely without losing the fish, then lands once you lean/ease off'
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

// 8. Sight-fishing, direct drag cast, lure twitch, directional rod fight, leaps, rowable boat, boils, trophies, and oar model
{
  // Direct golf-style cast charge & cancel
  const fs = createFishingState('pond', 501);
  check(
    startCharge(fs, true) &&
      fs.directCharge === true &&
      fs.phase === 'charging',
    'direct charge enters charging without auto-oscillation'
  );
  setDirectCharge(fs, 0.72);
  stepFishing(fs, 0.4);
  check(
    Math.abs(fs.charge - 0.72) < 0.001,
    `direct drag charge holds exact distance (${fs.charge.toFixed(2)})`
  );
  check(
    cancelCharge(fs) && fs.phase === 'idle' && fs.charge === 0,
    'cancelCharge aborts cleanly back to idle'
  );

  // Sight-fishing: real catchable fish shadows + sight_cast hooks that exact fish
  const legend = LEGENDS.find((l) => l.spot === 'pond');
  const duskWithLegend = {...outNow(0.1), legend};
  let sawLegendShadow = false;
  for (let s = 1; s <= 12 && !sawLegendShadow; s++) {
    const school = createWaterFish(
      'pond',
      0,
      0,
      0,
      duskWithLegend,
      makeFishingRng(s)
    );
    if (school.some((f) => f.item.id === legend.id)) sawLegendShadow = true;
  }
  check(
    sawLegendShadow,
    'sight-fishing spawns Today’s legend as a visible fish when active'
  );

  const sightFs = createFishingState('pond', 612);
  sightFs.waterFish = createWaterFish(
    'pond',
    0,
    0,
    0,
    FAIR_DAY,
    makeFishingRng(612)
  );
  check(
    sightFs.waterFish.length === WATER_FISH_COUNT &&
      sightFs.waterFish.every((f) => f.item && f.item.spot === 'pond'),
    `createWaterFish populates ${WATER_FISH_COUNT} real spot-matched fish`
  );
  // Place a known fish straight ahead at 60 u and cast onto it
  const target = sightFs.waterFish[0];
  target.x = 0;
  target.z = 60;
  target.homeX = 0;
  target.homeZ = 60;
  const near = findNearFish(sightFs.waterFish, 2, 61);
  check(
    near?.id === target.id,
    'findNearFish locates the closest visible fish'
  );
  startCharge(sightFs, true);
  setDirectCharge(
    sightFs,
    (60 - CAST_RANGE.MIN) / (spotCastMax('pond') - CAST_RANGE.MIN)
  );
  releaseCast(sightFs, 0, 0, 0, WATER_LEVEL);
  let sawSight = false;
  let sawRise = false;
  for (let i = 0; i < 60 && sightFs.phase === 'casting'; i++) {
    if (stepFishing(sightFs, 0.05, FAIR_DAY).includes('sight_cast')) {
      sawSight = true;
    }
    const rises = stepWaterFish(sightFs, 0.05, 0, 0, 0, FAIR_DAY);
    if (rises.length) sawRise = true;
  }
  check(
    sawSight &&
      sightFs.targetFishId === target.id &&
      sightFs.waitDuration >= 5.0 &&
      sightFs.waitDuration <= 8.0,
    `sight-casting onto a visible fish emits sight_cast and locks that fish (${sightFs.waitDuration.toFixed(1)}s wait)`
  );

  // Active lure twitch hops bobber closer and attracts the fish
  const beforeZ = sightFs.bobber.z;
  const elapsedBefore = sightFs.waitElapsed;
  check(
    twitchLine(sightFs) === 'twitch' &&
      sightFs.bobber.z < beforeZ &&
      sightFs.waitElapsed > elapsedBefore,
    'twitchLine hops bobber inward and speeds up nearby fish interest'
  );
  check(
    twitchLine(sightFs) === null,
    'twitchLine enforces cooldown between rapid taps'
  );

  // Step until bite (also exercising stepWaterFish rise events)
  for (let i = 0; i < 160 && sightFs.phase !== 'bite'; i++) {
    stepFishing(sightFs, 0.05, FAIR_DAY);
    const rises = stepWaterFish(sightFs, 0.05, 0, 0, 0, FAIR_DAY);
    if (rises.length) sawRise = true;
  }
  // Run a few extra seconds on a separate school to verify rise events fire reliably
  if (!sawRise) {
    for (let i = 0; i < 200 && !sawRise; i++) {
      if (stepWaterFish(sightFs, 0.05, 0, 0, 0, FAIR_DAY).length)
        sawRise = true;
    }
  }
  check(sawRise, 'stepWaterFish emits surface rise events from real fish');

  // Hook immediately within SHARP_HOOK_WINDOW -> sharp hook-set bonus + exact species
  const hookRes = pullLine(sightFs, FAIR_DAY);
  check(
    hookRes === 'hooked' &&
      sightFs.sharpHook === true &&
      sightFs.reelProgress >= 0.13 &&
      sightFs.hookedCatch?.id === target.item.id &&
      sightFs.hookedCatch?.sizeCm === target.item.sizeCm,
    `sharp hook-set (<=${SHARP_HOOK_WINDOW}s) grants bonus and hooks the exact sight-fished species (${target.item.id})`
  );

  // Directional rod fight countering + airborne leaps on a blue marlin
  const marlin = FISHING_CATCHES.find((c) => c.id === 'blue-marlin');
  check(
    Boolean(marlin) &&
      isTrophyCatch({...marlin, sizeCm: marlin.maxCm}) &&
      !isTrophyCatch({...marlin, sizeCm: marlin.minCm}),
    'isTrophyCatch marks top-15% catches as Trophy'
  );
  const runFight = (counterMode) => {
    const f = createFishingState('boat', 909);
    f.phase = 'bite';
    f.phaseTime = SHARP_HOOK_WINDOW + 0.5; // no sharp bonus, pure fight test
    f.bobber.startX = 0;
    f.bobber.startZ = 0;
    f.bobber.x = 0;
    f.bobber.z = 95;
    f.hookDist = 95;
    f.waterFish = [
      {
        id: 99,
        item: {...marlin, sizeCm: 175},
        x: 0,
        z: 95,
        homeX: 0,
        homeZ: 95,
        homeR: 10,
        angle: 0,
        orbitSpeed: 0.2,
        depth: 2,
        size: 1.4,
        heading: 0,
        wiggle: 0,
        mood: 'strike',
        riseTimer: 5,
        boilId: null,
      },
    ];
    f.targetFishId = 99;
    pullLine(f, FAIR_DAY);
    let secs = 0;
    let sawCounter = false;
    let sawLeap = false;
    let sawSplashdown = false;
    let maxLeapH = 0;
    for (
      let i = 0;
      i < 420 && (f.phase === 'reeling' || f.phase === 'landing');
      i++
    ) {
      if (f.phase === 'reeling') {
        if (counterMode === 'counter') {
          // Hold reel and lean rod opposite the fish's run; ease off while airborne
          setActionHeld(f, f.fishEffort !== 'leaping');
          setRodLean(f, f.fishRunDir ? -f.fishRunDir : 0);
        } else {
          // Passive push-and-pull (no leaning)
          setActionHeld(f, f.fishEffort === 'resting');
          setRodLean(f, 0);
        }
        secs += 0.05;
      }
      const evs = stepFishing(f, 0.05, FAIR_DAY);
      if (f.countering) sawCounter = true;
      if (evs.includes('fish_leap')) sawLeap = true;
      if (evs.includes('fish_splashdown')) sawSplashdown = true;
      if (f.fishLeapHeight > maxLeapH) maxLeapH = f.fishLeapHeight;
    }
    return {
      caught: f.phase === 'caught',
      secs,
      sawCounter,
      sawLeap,
      sawSplashdown,
      maxLeapH,
      sharp: f.sharpHook,
    };
  };
  const countered = runFight('counter');
  const passive = runFight('passive');
  check(
    !countered.sharp &&
      countered.caught &&
      countered.sawCounter &&
      countered.secs < passive.secs,
    `counter-leaning opposite the fish run lands a marlin faster (${countered.secs.toFixed(1)}s vs ${passive.secs.toFixed(1)}s passive)`
  );
  check(
    countered.sawLeap && countered.sawSplashdown && countered.maxLeapH > 3,
    `marlin leaps clear of the water mid-fight (peak ${countered.maxLeapH.toFixed(1)} u)`
  );

  // Rowable boat physics, oar cycles, and shoreline cushion
  const boat = createBoatState({x: 0, z: 0, yaw: 0, waterDepth: 12});
  boat.rowingMode = true;
  let oarDips = 0;
  let wakes = 0;
  for (let i = 0; i < 120; i++) {
    const evs = stepBoat(
      boat,
      0.05,
      {throttle: 1, steer: 0.4},
      null,
      WATER_LEVEL
    );
    if (evs.includes('oar_dip')) oarDips++;
    if (evs.includes('wake')) wakes++;
  }
  const movedDist = Math.hypot(boat.x, boat.z);
  check(
    movedDist > 40 &&
      boat.yaw > 0.5 &&
      boat.oarBlend > 0.95 &&
      oarDips >= 2 &&
      wakes >= 4,
    `rowing moves and steers skiff cleanly (${movedDist.toFixed(0)} u, ${oarDips} strokes)`
  );

  // Shoreline cushion keeps rowboat safely off shallow banks
  const shoreBoat = createBoatState({x: 0, z: 0, yaw: 0, waterDepth: 10});
  shoreBoat.rowingMode = true;
  const shoreElev = (_x, z) => (z > 30 ? WATER_LEVEL - 0.5 : WATER_LEVEL - 10);
  for (let i = 0; i < 160; i++) {
    stepBoat(shoreBoat, 0.05, {throttle: 1, steer: 0}, shoreElev, WATER_LEVEL);
  }
  check(
    shoreBoat.nearShore && shoreBoat.z < 36,
    `shoreline cushion keeps rowboat off dry banks (stopped at z=${shoreBoat.z.toFixed(1)})`
  );

  // Pelican feeding boils & pelican dive pose
  const boils = createBoils(
    0,
    0,
    () => WATER_LEVEL - 12,
    WATER_LEVEL,
    makeFishingRng(77)
  );
  check(
    boils.length === BOIL_COUNT &&
      boils.every((b) => Math.hypot(b.x, b.z) >= 80 && b.radius > 0),
    `createBoils places ${BOIL_COUNT} deep-water feeding boils`
  );
  let sawDive = false;
  let sawPulse = false;
  let minDiveY = Infinity;
  const boilRng = makeFishingRng(77);
  for (let t = 0; t < 12; t += 0.1) {
    const pulsed = stepBoils(
      boils,
      0.1,
      0,
      0,
      () => WATER_LEVEL - 12,
      WATER_LEVEL,
      boilRng
    );
    if (pulsed.length) sawPulse = true;
    for (const b of boils) {
      for (let i = 0; i < PELICANS_PER_BOIL; i++) {
        const p = pelicanPose(b, i, t, WATER_LEVEL);
        if (p.swoop > 0.5) {
          sawDive = true;
          minDiveY = Math.min(minDiveY, p.y);
        }
      }
    }
  }
  check(
    sawDive &&
      sawPulse &&
      Number.isFinite(minDiveY) &&
      minDiveY < WATER_LEVEL + 10 &&
      Boolean(findNearBoil(boils, boils[0].x + 5, boils[0].z - 5)),
    `pelicans circle and dive cleanly into feeding boils (lowest ${minDiveY.toFixed(1)} u)`
  );

  // Oar model builds valid finite geometry
  const oarGeo = fishingOarModel();
  const oarPos = oarGeo.attributes.position;
  let oarOk = Boolean(oarPos && oarPos.count > 20);
  if (oarOk) {
    for (let i = 0; i < oarPos.array.length; i++) {
      if (!Number.isFinite(oarPos.array[i])) oarOk = false;
    }
  }
  oarGeo.dispose();
  check(oarOk, 'fishingOarModel builds clean finite geometry');
}

if (failed) process.exit(1);
console.log('All fishing tests passed.');
