#!/usr/bin/env node
/**
 * scripts/test-weather.js
 *
 * Flies a plane for hours through ChillFlightLogic.weatherAt() (with the
 * same easing as weather-manager.js) and checks how often it rains or
 * snows, how long storms last, and that they build up and clear gradually.
 * Pass --report to print the numbers.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';

const SEED = 20261018;
ChillFlightLogic.WORLD_SEED = SEED;
const {simplex} = await import('../noise.js');
simplex.seed(SEED);

const {weatherAt, WEATHER} = ChillFlightLogic;
const report = process.argv.includes('--report');

console.log('Testing weather...');

let failed = false;
function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  Passed: ${name}`);
  } else {
    failed = true;
    console.error(`FAIL: ${name} ${detail}`);
  }
}

// Same easing as weather-manager.js (RAIN_EASE_SECONDS, SNOW_EASE_SECONDS)
const EASE = {rain: 6, snow: 8};
const FULL = {rain: WEATHER.RAIN_FULL, snow: WEATHER.SNOW_STORM};

// Flies at `kts` (a unit per second) near latitude `lat`, wandering in
// heading every few minutes, and times the episodes of `kind` above
// `threshold` (a fraction of FULL).
function fly({lat, kts, hours, kind, threshold = 0.1}) {
  const rand = ChillFlightLogic.mulberry32(7);
  const dt = 0.5;
  let x = -5000;
  let z = -lat * 5000;
  let heading = 0.7;
  let clock = Date.UTC(2026, 9, 18, 8);
  let level = 0;
  let maxStep = 0;
  let episodeStart = null;
  const episodes = [];
  let wet = 0;
  const steps = (hours * 3600) / dt;
  for (let i = 0; i < steps; i++) {
    clock += dt * 1000;
    if (i % (240 / dt) === 0) heading += (rand() - 0.5) * 1.5;
    x += Math.sin(heading) * kts * dt;
    z += Math.cos(heading) * kts * dt;
    // Stay within half a degree of the latitude
    if (Math.abs(-z / 5000 - lat) > 0.5) {
      heading = Math.PI - heading;
      z = Math.max(-(lat + 0.5) * 5000, Math.min(-(lat - 0.5) * 5000, z));
    }
    const target = weatherAt(x, z, clock, simplex)[kind];
    const next = level + (target - level) * (1 - Math.exp(-dt / EASE[kind]));
    maxStep = Math.max(maxStep, Math.abs(next - level) / FULL[kind] / dt);
    level = next;
    const on = level / FULL[kind] > threshold;
    if (on) wet += dt;
    if (on && episodeStart === null) episodeStart = i * dt;
    if (!on && episodeStart !== null) {
      episodes.push(i * dt - episodeStart);
      episodeStart = null;
    }
  }
  episodes.sort((a, b) => a - b);
  return {
    perHour: episodes.length / hours,
    share: wet / (hours * 3600),
    median: episodes[episodes.length >> 1] || 0,
    p90: episodes[Math.floor(episodes.length * 0.9)] || 0,
    maxStep,
  };
}

function show(label, r) {
  if (!report) return;
  console.log(
    `    ${label}: ${r.perHour.toFixed(1)}/h, ${(r.share * 100).toFixed(1)}% of ` +
      `the time, median ${r.median.toFixed(0)} s, 90% under ` +
      `${r.p90.toFixed(0)} s, fastest change ` +
      `${(r.maxStep * 100).toFixed(1)}%/s`
  );
}

const cruise = fly({lat: 0, kts: 150, hours: 40, kind: 'rain'});
show('rain at 150 kts', cruise);
check(
  'it rains now and then at cruise (2 to 6 storms an hour)',
  cruise.perHour >= 2 && cruise.perHour <= 6,
  `(${cruise.perHour.toFixed(1)}/h)`
);
check(
  'it rains 4% to 12% of the time',
  cruise.share >= 0.04 && cruise.share <= 0.12,
  `(${(cruise.share * 100).toFixed(1)}%)`
);
check(
  'a storm lasts 40 seconds or more at cruise',
  cruise.median >= 40,
  `(median ${cruise.median.toFixed(0)} s)`
);
check(
  'nine storms in ten are over within 2.5 minutes at cruise',
  cruise.p90 <= 150,
  `(${cruise.p90.toFixed(0)} s)`
);
check(
  'rain builds and clears gradually (under 10% of full a second)',
  cruise.maxStep < 0.1,
  `(${(cruise.maxStep * 100).toFixed(1)}%/s)`
);

const fast = fly({lat: 0, kts: 300, hours: 40, kind: 'rain'});
show('rain at 300 kts', fast);
check(
  'a storm still lasts 25 seconds at 300 kts',
  fast.median >= 25,
  `(median ${fast.median.toFixed(0)} s)`
);

const parked = fly({lat: 0, kts: 0, hours: 40, kind: 'rain'});
show('rain parked', parked);
check(
  'a storm passes over a parked plane in under 4 minutes',
  parked.median > 0 && parked.median < 240,
  `(median ${parked.median.toFixed(0)} s)`
);

const desert = fly({lat: -4.5, kts: 150, hours: 20, kind: 'rain'});
check('it never rains deep in the desert', desert.share === 0);

// Storms and cloud patches still drift over the desert, but deep in it they
// thin to a veil, against a heavy overcast in the heartland
function mostCloud(lat) {
  let most = 0;
  for (let i = 0; i < 4000; i++) {
    const clock = Date.UTC(2026, 9, 18, 8) + i * 15000;
    const x = -40000 + (i % 80) * 1000;
    const w = weatherAt(x, -lat * 5000, clock, simplex);
    most = Math.max(most, w.cloud);
  }
  return most;
}
const desertCloud = mostCloud(-4.5);
const heartlandCloud = mostCloud(0);
if (report) {
  console.log(
    `  most cloud: desert ${desertCloud.toFixed(2)}, heartland ${heartlandCloud.toFixed(2)}`
  );
}
check(
  'the sky stays mostly clear deep in the desert',
  desertCloud < 0.4 && heartlandCloud > 0.9,
  `(desert ${desertCloud.toFixed(2)}, heartland ${heartlandCloud.toFixed(2)})`
);

const north = fly({lat: 3, kts: 150, hours: 40, kind: 'snow', threshold: 0.2});
show('snow at 150 kts', north);
check(
  'it snows often in the snow country (30% to 75% of the time)',
  north.share >= 0.3 && north.share <= 0.75,
  `(${(north.share * 100).toFixed(1)}%)`
);
check(
  'snow comes and goes gradually (under 10% of a storm a second)',
  north.maxStep < 0.1,
  `(${(north.maxStep * 100).toFixed(1)}%/s)`
);
const northRain = fly({lat: 4, kts: 150, hours: 10, kind: 'rain'});
check('it never rains in the snow country', northRain.share === 0);

// Snow only falls from cloud, and gets heavier farther north
let snowFromClearSky = 0;
let edge = 0;
let deep = 0;
for (let i = 0; i < 4000; i++) {
  const x = (i % 200) * 3000 - 300000;
  const clock = Date.UTC(2026, 9, 18) + Math.floor(i / 200) * 600000;
  const w = weatherAt(x, -2.6 * 5000, clock, simplex);
  if (w.snow > 0.05 && w.cloud < 0.5) snowFromClearSky++;
  edge += weatherAt(x, -1.8 * 5000, clock, simplex).snow;
  deep += weatherAt(x, -4.5 * 5000, clock, simplex).snow;
}
check(
  'snow never falls from a clear sky',
  snowFromClearSky === 0,
  `(${snowFromClearSky} samples)`
);
check('snow gets heavier farther north', deep > edge * 1.3);

// Snow settling on the roads (settleRoadSnow): builds while it snows,
// lighter snow only so far, and clears once it stops
{
  const {settleRoadSnow} = ChillFlightLogic;
  const run = (start, snow, seconds) => {
    let road = start;
    for (let t = 0; t < seconds; t += 0.1)
      road = settleRoadSnow(road, snow, 0.1);
    return road;
  };
  check('roads stay bare with no snow', run(0, 0, 60) === 0);
  check(
    'full snow whitens the roads gradually (under half in 15 s, full by 40 s)',
    run(0, 1, 15) < 0.5 && run(0, 1, 40) === 1
  );
  check(
    'light snow only dusts them, slowly',
    run(0, 0.2, 30) < 0.2 && run(0, 0.2, 600) <= 0.5 + 1e-9
  );
  check(
    'snowy roads clear within a couple of minutes of the snow stopping',
    run(1, 0, 30) > 0.4 && run(1, 0, 75) === 0
  );
}

// Rain wetting the roads (settleRoadWet): builds during rain, drizzle only
// dampens them partway, and puddles linger while drying once rain stops
{
  const {settleRoadWet} = ChillFlightLogic;
  const run = (start, rain, seconds) => {
    let wet = start;
    for (let t = 0; t < seconds; t += 0.1) wet = settleRoadWet(wet, rain, 0.1);
    return wet;
  };
  check('roads stay dry with no rain', run(0, 0, 60) === 0);
  check(
    'full rain soaks the roads gradually (under half in 6 s, full by 18 s)',
    run(0, 1, 6) < 0.5 && run(0, 1, 18) === 1
  );
  check(
    'light drizzle only dampens them partway, slowly',
    run(0, 0.2, 15) < 0.25 && run(0, 0.2, 600) <= 0.52 + 1e-9
  );
  check(
    'wet roads linger after rain stops and dry within about a minute',
    run(1, 0, 25) > 0.5 && run(1, 0, 65) === 0
  );
}

// It always snows around the skeleton, easing off at the edge
{
  const site = ChillFlightLogic.dragonSite(simplex, {WATER_LEVEL: 40});
  if (site) {
    let least = Infinity;
    let most = 0;
    let rainy = 0;
    for (let clock = 0; clock < 4 * 3600 * 1000; clock += 37000) {
      const w = weatherAt(site.x + 1500, site.z - 1000, clock, simplex);
      least = Math.min(least, w.snow);
      rainy = Math.max(rainy, w.rain);
      const far = weatherAt(site.x + 12000, site.z, clock, simplex);
      most = Math.max(most, far.skeleton);
    }
    check(
      `always snowing near the skeleton (least ${least.toFixed(2)})`,
      least >= WEATHER.SKELETON_SNOW - 1e-9 && rainy === 0
    );
    check('the skeleton snow stops by its edge', most === 0);
    const half = ChillFlightLogic.skeletonSnowAt(
      site.x + (WEATHER.SKELETON_SNOW_FULL + WEATHER.SKELETON_SNOW_EDGE) / 2,
      site.z,
      simplex
    );
    check(
      `the skeleton snow fades smoothly (${half.toFixed(2)} halfway out)`,
      half > 0.3 && half < 0.7
    );
  } else {
    console.log('  (no skeleton on this world)');
  }
}

// Lightning (lightning-logic.js): strokes, not a random strobe
{
  const {
    BOLT,
    boltRange,
    lightningTimeline,
    lightningBrightness,
    buildLightningBolt,
  } = await import('../lightning-logic.js');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  let ok = true;
  let missed = 0;
  let groundCount = 0;
  let cloudCount = 0;
  for (let i = 0; i < 200; i++) {
    const tl = lightningTimeline(rnd);
    if (tl.strokes.length < 1 || tl.strokes.length > 6) ok = false;
    if (lightningBrightness(tl, tl.dur) > 0.05) ok = false;
    if (tl.ground) groundCount++;
    else cloudCount++;
    // At 10 fps every stroke still shows at full strength in some frame
    for (const st of tl.strokes) {
      const frame = Math.ceil(st.t / 0.1) * 0.1;
      if (lightningBrightness(tl, frame, 0.1) < st.peak - 1e-9) missed++;
    }
  }
  check('lightning flashes are 1-6 strokes that fade out', ok);
  check('no stroke is skipped at a low frame rate', missed === 0, missed);
  check(
    'storm flashes include both cloud-to-ground strikes and in-cloud pulses',
    groundCount > 60 && cloudCount > 50,
    `(ground ${groundCount}, cloud ${cloudCount})`
  );
  let farOk = true;
  for (let i = 0; i < 100; i++) {
    const tl = lightningTimeline(rnd, false, true);
    if (tl.ground || tl.strokes.some((st) => st.peak > 0.7 || st.cc))
      farOk = false;
  }
  check('a far storm only flashes softly inside its cloud', farOk);
  const soft = lightningTimeline(rnd, true);
  check(
    'reduced motion gives one soft pulse',
    !soft.ground && soft.strokes.length === 1 && soft.strokes[0].peak <= 0.5
  );

  // Forked 3D bolt geometry (buildLightningBolt): deterministic, bounded, spans topY..botY
  const makeRnd = (s) => () =>
    ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const boltA = buildLightningBolt(makeRnd(42), {
    topY: 1350,
    botY: 40,
    maxSegs: 192,
  });
  const boltB = buildLightningBolt(makeRnd(42), {
    topY: 1350,
    botY: 40,
    maxSegs: 192,
  });
  const trunk = boltA.filter((s) => s.fork === 0);
  const forks = boltA.filter((s) => s.fork > 0);
  const finite = boltA.every(
    (s) =>
      Number.isFinite(s.x0) &&
      Number.isFinite(s.y0) &&
      Number.isFinite(s.z0) &&
      Number.isFinite(s.x1) &&
      Number.isFinite(s.y1) &&
      Number.isFinite(s.z1) &&
      s.width > 0 &&
      s.prog0 >= 0 &&
      s.prog1 <= 1
  );
  check(
    'lightning bolt is deterministic and capped to maxSegs',
    boltA.length === boltB.length &&
      boltA.length <= 192 &&
      boltA[0].x1 === boltB[0].x1
  );
  check(
    'lightning bolt connects cloud top to ground with forked branches',
    finite &&
      trunk.length === 64 &&
      trunk[0].y0 === 1350 &&
      trunk[trunk.length - 1].y1 === 40 &&
      forks.length >= 12
  );
  // Each segment starts where the last ended, or on a channel it forks from
  const ends = new Set(trunk.map((s) => `${s.x1},${s.y1}`));
  let joined = true;
  for (const s of forks) {
    if (!ends.has(`${s.x0},${s.y0}`)) joined = false;
    ends.add(`${s.x1},${s.y1}`);
  }
  check('every fork grows out of the bolt', joined);
  check(
    'bolts are far across the land, and a close one is very rare',
    boltRange(0, false) >= 3000 &&
      boltRange(1, true) < 2000 &&
      BOLT.CLOSE_ONE_IN >= 30
  );
  const capped = buildLightningBolt(makeRnd(99), {maxSegs: 24});
  check('lightning bolt honors a lower segment cap', capped.length <= 24);
}

process.exit(failed ? 1 : 0);
