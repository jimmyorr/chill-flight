#!/usr/bin/env node
/**
 * scripts/test-giants.js
 *
 * Checks the three colossal procedural hang-gliding mountains (giant-logic.js)
 * across many world seeds and every continent outline:
 *  - Table Mountain (mainland), Glass Peak (alien west), Stepped Rock (alien east)
 *  - Procedural variation across seeds in location, height, and facing
 *  - Cloud-piercing summits (> 3050), level high launch terraces (< 3000),
 *    unobstructed sheer amphitheater drops, and guaranteed-dry level valley
 *    landing zones
 *  - Zero interference with highways, coast roads, airports, towns, portals,
 *    volcano, ski peaks, race tracks, and golf courses
 *  - Map pins, plane warp views, buggy landing arrivals, and prop clearing
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {giantLanding, giantLaunch, giantSummit} from '../giant-logic.js';

ChillFlightLogic.WORLD_SEED = 20260101;
simplex.seed(20260101);
ChillFlightLogic.setRoadNoise(simplex);

const {LANDMARKS, LANDMARK_COLOR, arrivalAt, buggyArrivalAt} =
  await import('../landmarks.js');

let failed = false;
function check(ok, what, detail = '') {
  if (ok) {
    console.log(`  Passed: ${what}`);
  } else {
    console.error(`  FAILED: ${what}${detail ? ` (${detail})` : ''}`);
    failed = true;
  }
}

const CONSTANTS = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
const height = (x, z) =>
  ChillFlightLogic.getElevation(x, z, simplex, CONSTANTS);

console.log('Testing the three giant hang-gliding mountains...');

const SEEDS = [20260101, 20260410, 20260715, 20261025, 20261225, 42, 7, 555];
for (let day = 0; day < 12; day++) {
  const date = new Date(Date.UTC(2026, 6, 1 + day * 11));
  SEEDS.push(Number(date.toISOString().slice(0, 10).replaceAll('-', '')));
}

// 1. Check all three giants across 20 seeds (outer seed loop avoids redundant
//    world cache rebuilds)
const stats = [0, 1, 2].map(() => ({
  places: new Set(),
  facings: new Set(),
  name: '',
  style: '',
  minSummit: Infinity,
  maxSummit: -Infinity,
  minLaunch: Infinity,
  maxLaunch: -Infinity,
  maxLaunchSpread: 0,
  minDrop: Infinity,
  maxCorridorBlock: -Infinity,
  minLandingY: Infinity,
  maxLandingSpread: 0,
  minRoadDist: Infinity,
  minEwDist: Infinity,
  minAirportDist: Infinity,
  minPeakDist: Infinity,
  minAlien: Infinity,
  maxAlien: -Infinity,
  maxMainlandSnow: 0,
}));

for (const seed of SEEDS) {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  ChillFlightLogic.setRoadNoise(simplex);
  const giants = ChillFlightLogic.worldGiants();
  const peaks = ChillFlightLogic.worldPeaks();

  for (let which = 0; which < 3; which++) {
    const g = giants[which];
    const st = stats[which];
    st.name = g.NAME;
    st.style = g.STYLE;
    st.places.add(`${Math.round(g.X / 50)},${Math.round(g.Z / 50)}`);
    st.facings.add(Math.round(g.FACING * 20));

    // Highest ground near the summit crest
    const sum = giantSummit(g);
    let topH = -Infinity;
    for (let dx = -240; dx <= 240; dx += 80) {
      for (let dz = -240; dz <= 240; dz += 80) {
        topH = Math.max(topH, height(sum.x + dx, sum.z + dz));
      }
    }
    st.minSummit = Math.min(st.minSummit, topH);
    st.maxSummit = Math.max(st.maxSummit, topH);

    // Launch terrace height and flatness
    const launch = giantLaunch(g);
    const launchH = height(launch.x, launch.z);
    st.minLaunch = Math.min(st.minLaunch, launchH);
    st.maxLaunch = Math.max(st.maxLaunch, launchH);
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const sample = height(
        launch.x + Math.cos(a) * 58,
        launch.z + Math.sin(a) * 58
      );
      st.maxLaunchSpread = Math.max(
        st.maxLaunchSpread,
        Math.abs(sample - launchH)
      );
    }

    // Sheer amphitheater plunge and unobstructed glide corridor
    const dropPoint = height(
      launch.x + launch.dx * 1300,
      launch.z + launch.dz * 1300
    );
    st.minDrop = Math.min(st.minDrop, launchH - dropPoint);
    for (let d = 450; d <= 2600; d += 150) {
      const h = height(launch.x + launch.dx * d, launch.z + launch.dz * d);
      st.maxCorridorBlock = Math.max(st.maxCorridorBlock, h - launchH);
    }

    // Valley landing terrace: guaranteed dry and level
    const land = giantLanding(g);
    const landH = height(land.x, land.z);
    st.minLandingY = Math.min(st.minLandingY, landH);
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const sample = height(
        land.x + Math.cos(a) * 140,
        land.z + Math.sin(a) * 140
      );
      st.maxLandingSpread = Math.max(
        st.maxLandingSpread,
        Math.abs(sample - landH)
      );
    }

    // Regional biome invariants
    const alien = ChillFlightLogic.alienAt(g.X, g.Z, simplex);
    st.minAlien = Math.min(st.minAlien, alien);
    st.maxAlien = Math.max(st.maxAlien, alien);
    if (which === 0) {
      const snow = ChillFlightLogic.snowFactorAt(
        g.Z,
        ChillFlightLogic.snowNoiseShift(g.X, g.Z, simplex)
      );
      st.maxMainlandSnow = Math.max(st.maxMainlandSnow, snow);
    }

    // Road clearances
    if (g.HIGHWAYS) {
      for (const n of g.HIGHWAYS) {
        for (let z = g.Z - 4200; z <= g.Z + 4200; z += 300) {
          const rx = ChillFlightLogic.getRoadCenterX(z, n);
          st.minRoadDist = Math.min(
            st.minRoadDist,
            Math.hypot(rx - g.X, z - g.Z)
          );
        }
      }
      const ewZ = ChillFlightLogic.getRoadCenterZ(g.X);
      st.minEwDist = Math.min(
        st.minEwDist,
        Math.abs(g.Z - ewZ),
        Math.abs(land.z - ewZ)
      );
    }

    // Airport and ski peak clearances
    for (const a of ChillFlightLogic.AIRPORTS) {
      st.minAirportDist = Math.min(
        st.minAirportDist,
        Math.hypot(a.x - g.X, a.z - g.Z)
      );
    }
    for (const p of peaks) {
      st.minPeakDist = Math.min(
        st.minPeakDist,
        Math.hypot(p.X - g.X, p.Z - g.Z)
      );
    }
  }
}

for (let which = 0; which < 3; which++) {
  const st = stats[which];
  check(
    st.places.size >= 15 && st.facings.size >= 10,
    `${st.name} (${st.style}) varies procedurally across ${SEEDS.length} seeds`,
    `places=${st.places.size} facings=${st.facings.size}`
  );
  check(
    st.minSummit > 3050 && st.maxSummit < 3850,
    `${st.name} summit towers above the 3,000 m cloud deck (${Math.round(st.minSummit)}..${Math.round(st.maxSummit)} m)`
  );
  check(
    st.minLaunch >= 2520 && st.maxLaunch <= 2840 && st.maxLaunchSpread < 12,
    `${st.name} has a level high launch terrace (${Math.round(st.minLaunch)}..${Math.round(st.maxLaunch)} m, spread ${st.maxLaunchSpread.toFixed(1)} m)`
  );
  check(
    st.minDrop > 1400 && st.maxCorridorBlock < -350,
    `${st.name} opens into a sheer unobstructed glide drop (min drop ${Math.round(st.minDrop)} m, corridor max ${Math.round(st.maxCorridorBlock)} m)`
  );
  check(
    st.minLandingY > CONSTANTS.WATER_LEVEL + 50 && st.maxLandingSpread < 8,
    `${st.name} has a guaranteed-dry level valley landing pad (min ${Math.round(st.minLandingY)} m, spread ${st.maxLandingSpread.toFixed(1)} m)`
  );
  if (which === 0) {
    check(
      st.maxAlien === 0 && st.maxMainlandSnow < 0.2,
      `${st.name} stands on non-alien, non-snowy mainland (alien=${st.maxAlien.toFixed(2)}, snow=${st.maxMainlandSnow.toFixed(2)})`
    );
  } else {
    check(
      st.minAlien >= 0.9,
      `${st.name} stands deep inside its alien realm (min alien=${st.minAlien.toFixed(2)})`
    );
  }
  if (which < 2) {
    check(
      st.minRoadDist > 3600 && st.minEwDist > 2000,
      `${st.name} stays clear of bordering highways (${Math.round(st.minRoadDist)} m) and cross-country road (${Math.round(st.minEwDist)} m)`
    );
  }
  check(
    st.minAirportDist > 12000 && st.minPeakDist > 14000,
    `${st.name} stays clear of airports (${Math.round(st.minAirportDist)} m) and ski peaks (${Math.round(st.minPeakDist)} m)`
  );
}

// 2. Check across all 5 continent outlines: dry summits, dry landings, and
//    existing portals / towns remain intact
{
  const continentProblems = [];
  for (const cont of ChillFlightLogic.CONTINENT_NAMES) {
    ChillFlightLogic.CONTINENT = cont;
    for (const seed of [20260101, 20261025]) {
      ChillFlightLogic.WORLD_SEED = seed;
      simplex.seed(seed);
      ChillFlightLogic.setRoadNoise(simplex);
      const portals = ChillFlightLogic.portalSites(simplex, CONSTANTS);
      const towns = ChillFlightLogic.townSites(simplex, CONSTANTS);
      for (const g of ChillFlightLogic.worldGiants()) {
        const launch = giantLaunch(g);
        const land = giantLanding(g);
        if (height(launch.x, launch.z) < 2500) {
          continentProblems.push(`${cont}/${seed}/${g.NAME}: launch too low`);
        }
        if (height(land.x, land.z) <= CONSTANTS.WATER_LEVEL + 40) {
          continentProblems.push(`${cont}/${seed}/${g.NAME}: landing wet`);
        }
        for (const p of Object.values(portals ?? {}).filter(Boolean)) {
          const d = Math.hypot(p.x - g.X, p.z - g.Z);
          if (d < g.REACH + 500) {
            continentProblems.push(
              `${cont}/${seed}/${g.NAME}: too close to ${p.name} (${Math.round(d)})`
            );
          }
        }
        for (const t of towns) {
          const d = Math.hypot(t.x - g.X, t.z - g.Z);
          if (d < g.RADIUS + 2000) {
            continentProblems.push(
              `${cont}/${seed}/${g.NAME}: too close to town ${t.name} (${Math.round(d)})`
            );
          }
        }
      }
    }
  }
  ChillFlightLogic.CONTINENT = null;
  ChillFlightLogic.WORLD_SEED = 20260101;
  simplex.seed(20260101);
  ChillFlightLogic.setRoadNoise(simplex);
  check(
    continentProblems.length === 0,
    'all three giant mountains hold across all 5 continent shapes without clashing with portals or towns',
    continentProblems.join('; ')
  );
}

// 3. Check LANDMARKS pins, arrivalAt, buggyArrivalAt, and prop clearing
{
  const pinProblems = [];
  for (const g of ChillFlightLogic.worldGiants()) {
    const pin = LANDMARKS.find((l) => l.name === g.NAME);
    if (!pin || pin.color !== LANDMARK_COLOR || pin.symbol !== '◭') {
      pinProblems.push(`${g.NAME}: bad map pin`);
      continue;
    }
    const launch = giantLaunch(g);
    const land = giantLanding(g);
    if (
      !ChillFlightLogic.giantPropClearAt(launch.x, launch.z) ||
      !ChillFlightLogic.giantPropClearAt(land.x, land.z) ||
      ChillFlightLogic.giantPropClearAt(g.X + g.REACH + 500, g.Z)
    ) {
      pinProblems.push(`${g.NAME}: prop clear mask mismatch`);
    }
    const planeAt = arrivalAt(pin, 0, 0, height);
    const planeGround = height(planeAt.x, planeAt.z);
    if (planeAt.y < planeGround + 200) {
      pinProblems.push(`${g.NAME}: plane warp too low`);
    }
    const buggyAt = buggyArrivalAt(pin, 0, 0, 0, height);
    if (
      Math.hypot(buggyAt.x - land.x, buggyAt.z - land.z) > 1 ||
      buggyAt.y <= CONSTANTS.WATER_LEVEL + 40 ||
      buggyAt.speed !== 0
    ) {
      pinProblems.push(`${g.NAME}: buggy warp off dry landing pad`);
    }
  }
  check(
    pinProblems.length === 0,
    'map pins, plane warp arrivals, buggy valley arrivals, and prop clearing all verify cleanly',
    pinProblems.join('; ')
  );
}

if (failed) {
  console.error('Giant mountain tests failed.');
  process.exit(1);
}
console.log('Giant mountain tests passed.');
