#!/usr/bin/env node
/**
 * scripts/test-fireworks.js
 *
 * Deterministic unit tests for Chill Flight's world-scheduled night fireworks
 * system (fireworks-logic.js): holiday date detection, URL overrides, noon-
 * anchored unbroken night clock, curated 8-venue world roster, fair shuffle-bag
 * nightly rotation (zero back-to-back repeats), multiplayer-identical show
 * plans, exact drag+gravity ballistics, and achievement canopy checks.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {
  COMET_DRAG,
  COMET_GRAVITY,
  DAY_CYCLE_MS,
  FIREWORK_MODES,
  SHELL_TYPES,
  SPARK_EFFECT,
  buildFireworkVenues,
  canRunFireworks,
  cometCurveAmp,
  emitBurstSparks,
  emitLaunchSparks,
  isFireworksHoliday,
  isInsideFireworkShow,
  mulberry32,
  nightClockState,
  planFireworkShow,
  resolveFireworksMode,
  scheduledVenuesForNight,
  shellAudioStyle,
  showDetail,
  solveLaunchVelocity,
} from '../fireworks-logic.js';

console.log(
  'Testing world-scheduled night fireworks venues, rotation, and ballistics...'
);

let failed = false;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  Passed: ${name}`);
  } else {
    console.error(`  FAIL: ${name}${detail ? ` (${detail})` : ''}`);
    failed = true;
  }
}

// 1. Holiday seed detection & URL parameter mode resolution
{
  check(
    'Dec 31, Jan 1, and Jul 4 seeds trigger holiday fireworks mode',
    isFireworksHoliday(20261231) &&
      isFireworksHoliday(20270101) &&
      isFireworksHoliday(20260704) &&
      !isFireworksHoliday(20261121) &&
      !isFireworksHoliday(42)
  );
  check(
    'resolveFireworksMode defaults to SCHEDULED and honors ?fireworks=0/1 and ?traffic=0',
    resolveFireworksMode(20261121, null, null) === FIREWORK_MODES.SCHEDULED &&
      resolveFireworksMode(20260704, null, null) === FIREWORK_MODES.HOLIDAY &&
      resolveFireworksMode(20261121, true, false) === FIREWORK_MODES.FORCED &&
      resolveFireworksMode(20260704, false, null) === FIREWORK_MODES.OFF &&
      resolveFireworksMode(20260704, null, false) === FIREWORK_MODES.OFF
  );
}

// 2. Noon-anchored nightClockState continuity across midnight
{
  const midnight = 10 * DAY_CYCLE_MS;
  const evening = midnight - 35000; // 35 s before midnight
  const afterMidnight = midnight + 25000; // 25 s after midnight
  const nextNoon = midnight + 185000; // past noon next day

  const sEve = nightClockState(evening);
  const sMid = nightClockState(midnight);
  const sLate = nightClockState(afterMidnight);
  const sNext = nightClockState(nextNoon);

  check(
    'nightClockState keeps one unbroken nightIndex across midnight and flips at noon',
    sEve.nightIndex === sMid.nightIndex &&
      sMid.nightIndex === sLate.nightIndex &&
      sNext.nightIndex === sMid.nightIndex + 1 &&
      sEve.inWindow &&
      sMid.inWindow &&
      sLate.inWindow &&
      !sNext.inWindow,
    `eve=${sEve.nightIndex}, mid=${sMid.nightIndex}, late=${sLate.nightIndex}, next=${sNext.nightIndex}`
  );
}

// 3. Night & weather gating
{
  check(
    'Fireworks run only at night outside heavy storms (unless forced)',
    !canRunFireworks({mode: FIREWORK_MODES.SCHEDULED, sunY: 0.25, rain: 0}) &&
      canRunFireworks({mode: FIREWORK_MODES.SCHEDULED, sunY: -0.35, rain: 0}) &&
      !canRunFireworks({
        mode: FIREWORK_MODES.SCHEDULED,
        sunY: -0.4,
        rain: 0.25,
      }) &&
      canRunFireworks({mode: FIREWORK_MODES.FORCED, sunY: -0.2, rain: 0.3}) &&
      !canRunFireworks({mode: FIREWORK_MODES.OFF, sunY: -0.5, rain: 0})
  );
}

// 4. Deterministic 8-venue world roster, runway clearance & fair nightly shuffle-bag
{
  const venues = buildFireworkVenues(20261121, {
    waterLevel: 40,
    getElev: () => 55,
    highwayCrossing: (n) => ({x: -3200 - n * 10000, z: 1800}),
    fallsX: 0,
    fallsLipZ: -2750,
  });

  // Ensure every venue stays >= 450 units clear of every airport center
  const clearOfRunways = venues.every((v) =>
    ChillFlightLogic.AIRPORTS.every(
      (ap) => Math.hypot(v.x - ap.x, v.z - ap.z) >= 450
    )
  );
  check(
    `buildFireworkVenues creates ${venues.length} deterministic regional venues clear of airport runways`,
    venues.length === 8 && clearOfRunways
  );

  // Check 96 consecutive nights: the fireworks' 32 of them (one in three:
  // night-calendar.js) are 4 full epochs of 8 venues
  const counts = {};
  let prevId = null;
  let oneInThree = true;
  let anyBackToBack = false;
  for (let night = 96; night < 192; night++) {
    const tonight = scheduledVenuesForNight(
      venues,
      20261121,
      night,
      FIREWORK_MODES.SCHEDULED
    );
    if (tonight.length !== (night % 3 === 0 ? 1 : 0)) oneInThree = false;
    if (tonight.length === 0) continue;
    const id = tonight[0].venue.id;
    counts[id] = (counts[id] || 0) + 1;
    if (id === prevId) anyBackToBack = true;
    prevId = id;
  }
  const everyVenueFourTimes = venues.every((v) => counts[v.id] === 4);
  check(
    'One show every third night, visiting every venue equally and never twice running',
    oneInThree && everyVenueFourTimes && !anyBackToBack,
    `counts=${JSON.stringify(counts)}, backToBack=${anyBackToBack}`
  );

  const holidayTonight = scheduledVenuesForNight(
    venues,
    20261231,
    100,
    FIREWORK_MODES.HOLIDAY
  );
  check(
    'Holiday nights light up all 8 world venues simultaneously',
    holidayTonight.length === venues.length
  );
}

// 5. Exact drag + gravity mortar launch ballistics
{
  const pad = {x: 100, y: 42, z: -200};
  const target = {x: 135, y: 365, z: -165};
  const dur = 1.42;
  const v0 = solveLaunchVelocity(pad, target, dur, COMET_DRAG, COMET_GRAVITY);
  const c = (1 - Math.exp(-COMET_DRAG * dur)) / COMET_DRAG;
  const endX = pad.x + v0.vx * c;
  const endY = pad.y + v0.vy * c - 0.5 * COMET_GRAVITY * dur * dur;
  const endZ = pad.z + v0.vz * c;
  const err = Math.hypot(endX - target.x, endY - target.y, endZ - target.z);
  check(
    'solveLaunchVelocity hits burst apex with < 1e-6 ballistic error under drag and gravity',
    err < 1e-6,
    `err=${err}`
  );
}

// 6. Multiplayer-deterministic show plan, all 5 shell types, & Grand finale zone
{
  const site = {
    id: 'town_0',
    idHash: 0x11223344,
    name: 'Midway town',
    x: -3201,
    y: 55,
    z: 2071,
    kind: 'town',
  };
  const showA = planFireworkShow(site, FIREWORK_MODES.SCHEDULED, 20261121, 42);
  const showB = planFireworkShow(site, FIREWORK_MODES.SCHEDULED, 20261121, 42);

  const finaleShells = showA.shells.filter(
    (s) => s.launchAt >= showA.finaleStart - 1e-3
  );
  check(
    'planFireworkShow is 100% deterministic per (seed, nightIndex, venue) for multiplayer sync',
    JSON.stringify(showA) === JSON.stringify(showB) &&
      showA.shells.length >= 28 &&
      finaleShells.length >= 10
  );

  const rng = mulberry32(77);
  const sampleAerial = showA.shells.find((s) => !s.groundOnly);
  let totalSparks = 0;
  let allFinite = true;
  let crossetteDelayed = 0;
  let clusterDelayed = 0;
  let ghostStars = 0;
  let fishStars = 0;
  let curvedComets = 0;
  let lowDensitySparks = 0;
  for (const type of SHELL_TYPES) {
    const sampleShell = {...sampleAerial, type};
    emitLaunchSparks(sampleShell, 10, rng, (...args) => {
      totalSparks++;
      if (!args.every(Number.isFinite)) allFinite = false;
      if (args[18] >= SPARK_EFFECT.COMET && args[18] < SPARK_EFFECT.COMET + 1) {
        curvedComets++;
      }
    });
    emitBurstSparks(sampleShell, 11.4, rng, (...args) => {
      totalSparks++;
      if (!args.every(Number.isFinite)) allFinite = false;
      if (type === 'crossette' && args[7] > 11.4 + 0.3) crossetteDelayed++;
      if (type === 'cluster' && args[7] > 11.4 + 0.3) clusterDelayed++;
      if (
        type === 'ghost' &&
        args[18] >= SPARK_EFFECT.GHOST &&
        args[18] < SPARK_EFFECT.GHOST + 1
      ) {
        ghostStars++;
      }
      if (type === 'fish' && args[18] === SPARK_EFFECT.FISH) fishStars++;
    });
    emitBurstSparks(
      sampleShell,
      11.4,
      rng,
      (...args) => {
        lowDensitySparks++;
        if (!args.every(Number.isFinite)) allFinite = false;
      },
      0.72
    );
  }
  const padShells = showA.shells.filter((s) => s.groundOnly);
  let padSparks = 0;
  for (const ps of padShells) {
    emitBurstSparks(ps, 12, rng, (...args) => {
      padSparks++;
      if (!args.every(Number.isFinite)) allFinite = false;
    });
  }
  check(
    `All ${SHELL_TYPES.length} shell archetypes & ${padShells.length} waterfront accents emit finite sparks (${totalSparks} aerial, ${padSparks} pad, ${clusterDelayed} cluster petals, ${ghostStars} ghost, ${fishStars} fish, ${curvedComets} curved comets)`,
    allFinite &&
      SHELL_TYPES.length === 11 &&
      totalSparks > 1800 &&
      crossetteDelayed >= 40 &&
      clusterDelayed >= 120 &&
      ghostStars >= 120 &&
      fishStars >= 70 &&
      curvedComets === 11 &&
      padShells.length >= 4 &&
      padSparks >= 120 &&
      lowDensitySparks > 1000 &&
      lowDensitySparks < totalSparks &&
      cometCurveAmp(0, 320, 0) > 4 &&
      shellAudioStyle('willow') === 'sizzle' &&
      shellAudioStyle('cluster') === 'splits' &&
      shellAudioStyle('fish') === 'swarm' &&
      shellAudioStyle('mine') === 'pad'
  );

  check(
    'isInsideFireworkShow triggers Grand finale only inside the active burst canopy',
    !isInsideFireworkShow(showA, 0.2, site.x, site.y + 300, site.z) &&
      isInsideFireworkShow(
        showA,
        showA.firstBurstAt + 2.0,
        site.x + 120,
        site.y + 290,
        site.z - 80
      ) &&
      !isInsideFireworkShow(
        showA,
        showA.firstBurstAt + 2.0,
        site.x + 900,
        site.y + 290,
        site.z
      )
  );
}

// 7. A holiday's eight shows fit in the pool (fireworks.js) from beside any of
//    them, so no star is overwritten while it's still in the sky
{
  const POOL = {low: [5120, 0.72], mid: [6144, 0.9], high: [6144, 1]};
  const venues = buildFireworkVenues(20261231, {fallsLipZ: -4500});
  const shows = scheduledVenuesForNight(
    venues,
    20261231,
    99,
    FIREWORK_MODES.HOLIDAY
  ).map(({venue, timeOffset}) =>
    planFireworkShow(venue, FIREWORK_MODES.HOLIDAY, 20261231, 99, timeOffset)
  );
  for (const [preset, [pool, share]] of Object.entries(POOL)) {
    let most = 0;
    let biggest = 0;
    for (const {x, z} of venues) {
      const spawned = [];
      for (const {site, shells} of shows) {
        const density = share * showDetail(Math.hypot(site.x - x, site.z - z));
        shells.forEach((shell, i) => {
          for (const [emitAll, at] of [
            [emitLaunchSparks, shell.launchAt],
            [emitBurstSparks, shell.burstAt],
          ]) {
            const ends = [];
            emitAll(
              shell,
              at,
              mulberry32(i),
              (...args) => ends.push(args[7] + args[8]),
              density
            );
            biggest = Math.max(biggest, ends.length);
            spawned.push({at, ends});
          }
        });
      }
      spawned.sort((a, b) => a.at - b.at);
      let live = [];
      for (const {at, ends} of spawned) {
        live = live.filter((end) => end > at).concat(ends);
        most = Math.max(most, live.length);
      }
    }
    check(
      `Holiday stars fit the ${preset} pool (${most} of ${pool}, at most ${biggest} a shell)`,
      most < pool * 0.85 && biggest <= 300
    );
  }
}

if (failed) {
  console.error('\nFireworks tests failed!');
  process.exit(1);
}
console.log('\nAll fireworks tests passed!');
