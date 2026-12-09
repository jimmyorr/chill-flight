#!/usr/bin/env node
/**
 * scripts/audit-birds.js
 *
 * Headless kinematic and biomechanical auditor for Chill Flight's bird system.
 * Simulates birds across real procedural terrain chunks (canyons, waterfalls,
 * coastlines, marshes, meadows, alpine ridges, open ocean) AND deterministic
 * synthetic stress scenarios, then flags:
 *   - Velocity-to-attitude mismatches (pitch slip / elevator-climbing cliffs,
 *     yaw crabbing / sideways flight)
 *   - 3D terrain & lateral wingspan cliff clipping
 *   - Vertical speed spikes, mid-air stalls, attitude snaps, inversions
 *   - Wing kinematics (sustained steep climbs without flapping, fold matrix
 *     degeneracy, standing/flying rig swap counts)
 *   - Inter-bird flock collisions
 *
 * Usage:
 *   npm run audit:birds
 *   node scripts/audit-birds.js --seed=20260928 --seconds=30
 *   node scripts/audit-birds.js --species=swallow,raven --strict
 *   node scripts/audit-birds.js --sweep=2 --json=scratch/bird-audit.json
 */

import fs from 'fs';
import path from 'path';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {generateChunkData, WIND_DIR_X, WIND_DIR_Z} from '../terrain-gen.js';
import {stepBirdState} from '../birds-logic.js';
import {
  BIRD_CATALOG,
  DEFAULT_WATER_LEVEL,
  checkFlockCollisions,
  createBirdAuditTracker,
  createBirdScenario,
  evaluateAircraftScript,
  formatWorldCoords,
  recordBirdAuditFrame,
  summarizeBirdTracker,
} from '../src/anim-audit-core.js';

const CHUNK_SIZE = 1500;
const ELEV_PARAMS = {
  WATER_LEVEL: DEFAULT_WATER_LEVEL,
  MOUNTAIN_LEVEL: 180,
  MAP_WORLD_SIZE: 10000 * ChillFlightLogic.SCALE,
  MAP_HEIGHT_SCALE: 400,
};

function parseArgs(argv) {
  const opts = {
    seed: 20260928,
    seconds: 28,
    species: null,
    sweep: 1,
    strict: false,
    jsonOut: null,
    scenariosOnly: false,
    worldOnly: false,
  };
  for (const arg of argv) {
    if (arg.startsWith('--seed='))
      opts.seed = Number(arg.slice(7)) || opts.seed;
    else if (arg.startsWith('--seconds='))
      opts.seconds = Math.max(5, Number(arg.slice(10)) || opts.seconds);
    else if (arg.startsWith('--species='))
      opts.species = new Set(
        arg
          .slice(10)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
    else if (arg.startsWith('--sweep='))
      opts.sweep = Math.max(0, Math.min(3, Number(arg.slice(8)) || 0));
    else if (arg === '--strict') opts.strict = true;
    else if (arg.startsWith('--json=')) opts.jsonOut = arg.slice(7);
    else if (arg === '--scenarios-only') opts.scenariosOnly = true;
    else if (arg === '--world-only') opts.worldOnly = true;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

// Pin deterministic world seed before sampling terrain or chunks.
ChillFlightLogic.WORLD_SEED = opts.seed;
simplex.seed(opts.seed);

const worldElev = (x, z) =>
  ChillFlightLogic.getElevation(x, z, simplex, ELEV_PARAMS);

function chunkCoord(v) {
  return Math.round(v / CHUNK_SIZE);
}

// Build a curated list of real-world habitat anchor chunks covering canyons,
// waterfalls, coastlines, marshes, meadows, alpine ridges, and open ocean.
function buildWorldHabitatChunks(sweepRadius) {
  const canyonMid = ChillFlightLogic.CANYON_PATH[2];
  const canyonEnd = ChillFlightLogic.CANYON_PATH[3] || canyonMid;
  const anchors = [
    {
      habitat: 'falls',
      cx: chunkCoord(ChillFlightLogic.FALLS_X),
      cz: chunkCoord(ChillFlightLogic.FALLS_Z),
    },
    {
      habitat: 'canyon_mid',
      cx: chunkCoord(canyonMid[0] * 5000),
      cz: chunkCoord(-canyonMid[1] * 5000),
    },
    {
      habitat: 'canyon_wall',
      cx: chunkCoord(canyonEnd[0] * 5000),
      cz: chunkCoord(-canyonEnd[1] * 5000),
    },
    {habitat: 'lighthouse_coast', cx: 5, cz: 2},
    {habitat: 'swamp_bayou', cx: chunkCoord(-9000), cz: chunkCoord(8000)},
    {habitat: 'meadow_farm', cx: 0, cz: 0},
    {habitat: 'alpine_ridge', cx: chunkCoord(-2000), cz: chunkCoord(-2500)},
    {habitat: 'volcano_crag', cx: chunkCoord(-5000), cz: chunkCoord(5000)},
    {habitat: 'deep_ocean', cx: chunkCoord(14000), cz: chunkCoord(4000)},
  ];

  const seen = new Set();
  const out = [];
  for (const a of anchors) {
    for (let dx = -sweepRadius; dx <= sweepRadius; dx++) {
      for (let dz = -sweepRadius; dz <= sweepRadius; dz++) {
        const cx = a.cx + dx;
        const cz = a.cz + dz;
        const key = `${cx},${cz}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          habitat: dx === 0 && dz === 0 ? a.habitat : `${a.habitat}_near`,
          cx,
          cz,
        });
      }
    }
  }
  return out;
}

function matchesSpeciesFilter(bird) {
  if (!opts.species) return true;
  if (opts.species.has(bird.type)) return true;
  if (bird.type === 'heron' && bird.variant === 1 && opts.species.has('egret'))
    return true;
  if (
    bird.type === 'duck' &&
    bird.variant === 1 &&
    opts.species.has('duck_hen')
  )
    return true;
  return false;
}

function simulateBirdGroup({
  birds,
  getElev,
  waterLevel,
  seconds,
  sourceLabel,
  aircraftScript = null,
}) {
  const dt = 1 / 60;
  const totalFrames = Math.round(seconds / dt);
  const trackers = birds.map((b) =>
    createBirdAuditTracker(b, {source: sourceLabel})
  );
  const poses = birds.map(() => ({
    x: 0,
    y: 0,
    z: 0,
    pitch: 0,
    yaw: 0,
    bank: 0,
    flap: 0,
    wingFold: 0,
    splash: false,
    flushed: false,
    gooseStartled: false,
    visible: true,
  }));
  const aircraft = {
    active: false,
    x: 0,
    y: 0,
    z: 0,
    fx: 1,
    fy: 0,
    fz: 0,
    speed: 0,
    isJet: false,
  };
  const env = {
    elapsed: 0,
    dayFactor: 1,
    rain: 0,
    windDirX: WIND_DIR_X,
    windDirZ: WIND_DIR_Z,
    windStrength: 1.0,
    waterLevel,
    getElev,
    aircraft,
    checkAircraft: false,
    floorProbeInterval: 0.12,
  };

  let flockCollisions = 0;
  let worstFlockDist = Infinity;

  for (let f = 0; f < totalFrames; f++) {
    const elapsed = f * dt;
    env.elapsed = elapsed;

    if (aircraftScript) {
      env.checkAircraft = evaluateAircraftScript(
        aircraftScript,
        elapsed,
        birds[0],
        aircraft
      );
    } else {
      env.checkAircraft = false;
      aircraft.active = false;
    }

    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      const pose = poses[i];
      stepBirdState(b, b.x, b.y, b.z, env, dt, pose);
      b.x = pose.x;
      b.y = pose.y;
      b.z = pose.z;
      recordBirdAuditFrame(
        trackers[i],
        b,
        pose,
        dt,
        elapsed,
        getElev,
        waterLevel
      );
    }

    if (birds.length > 1 && f > 20 && f % 6 === 0) {
      const col = checkFlockCollisions(birds, poses);
      flockCollisions += col.collisions;
      if (col.worstDist < worstFlockDist) worstFlockDist = col.worstDist;
    }
  }

  return {
    summaries: trackers.map((tr) => ({
      ...summarizeBirdTracker(tr),
      source: sourceLabel,
    })),
    flockCollisions,
    worstFlockDist,
  };
}

const tStart = Date.now();
const allSummaries = [];
const habitatBreakdown = new Map();
let totalWorldChunks = 0;
let totalWorldBirds = 0;
let totalFlockCollisions = 0;

// --- SUITE A: REAL PROCEDURAL WORLD CHUNKS ---
if (!opts.scenariosOnly) {
  const chunks = buildWorldHabitatChunks(opts.sweep);
  for (const ch of chunks) {
    const {result} = generateChunkData({
      chunkX: ch.cx,
      chunkZ: ch.cz,
      chunkSize: CHUNK_SIZE,
      segments: 32,
      elevParams: ELEV_PARAMS,
      worldSeed: opts.seed,
      enableObjects: true,
    });
    totalWorldChunks++;
    const birds = (result.chunkProps?.birds || []).filter(matchesSpeciesFilter);
    if (birds.length === 0) continue;
    totalWorldBirds += birds.length;

    const label = `world:${ch.habitat}[${ch.cx},${ch.cz}]`;
    // Mid-run low aircraft pass across chunk center so roosts & evades are exercised
    const worldX = ch.cx * CHUNK_SIZE;
    const worldZ = ch.cz * CHUNK_SIZE;
    const centerGround = Math.max(
      DEFAULT_WATER_LEVEL,
      worldElev(worldX, worldZ)
    );
    const flyby = {
      triggerAt: opts.seconds * 0.45,
      duration: 4.5,
      startX: worldX - 500,
      startY: centerGround + 45,
      startZ: worldZ,
      vx: 220,
      vy: 0,
      vz: 0,
      isJet: false,
    };

    const {summaries, flockCollisions} = simulateBirdGroup({
      birds,
      getElev: worldElev,
      waterLevel: DEFAULT_WATER_LEVEL,
      seconds: opts.seconds,
      sourceLabel: label,
      aircraftScript: flyby,
    });
    totalFlockCollisions += flockCollisions;

    const baseHab = ch.habitat.replace(/_near$/, '');
    if (!habitatBreakdown.has(baseHab)) {
      habitatBreakdown.set(baseHab, {
        chunks: 0,
        birds: 0,
        errors: 0,
        warns: 0,
        wingtipClipBirds: 0,
        pitchSlipBirds: 0,
        worstClear: Infinity,
        worstPitchSlip: 0,
      });
    }
    const hb = habitatBreakdown.get(baseHab);
    hb.chunks++;
    hb.birds += summaries.length;
    for (const s of summaries) {
      allSummaries.push(s);
      for (const a of s.anomalies) {
        if (a.severity === 'error') hb.errors++;
        else if (a.severity === 'warn') hb.warns++;
      }
      if (s.wingtipClipFrames > 0) hb.wingtipClipBirds++;
      if (s.pitchSlipFrames > 0) hb.pitchSlipBirds++;
      if (s.minWingtipClear < hb.worstClear) hb.worstClear = s.minWingtipClear;
      if (s.maxPitchSlipDeg > hb.worstPitchSlip)
        hb.worstPitchSlip = s.maxPitchSlipDeg;
    }
  }
}

// --- SUITE B: SYNTHETIC FULL-COVERAGE STRESS SCENARIOS ---
let totalScenarioRuns = 0;
if (!opts.worldOnly) {
  for (const entry of BIRD_CATALOG) {
    if (
      opts.species &&
      !opts.species.has(entry.key) &&
      !opts.species.has(entry.type)
    ) {
      continue;
    }
    for (const scenarioId of entry.scenarios) {
      const scenario = createBirdScenario(entry.key, scenarioId);
      const label = `scenario:${entry.key}/${scenarioId}`;
      const {summaries, flockCollisions} = simulateBirdGroup({
        birds: scenario.birds,
        getElev: scenario.terrain.getElev,
        waterLevel: scenario.terrain.waterLevel,
        seconds: Math.min(opts.seconds, 22),
        sourceLabel: label,
        aircraftScript: scenario.aircraftScript,
      });
      totalScenarioRuns++;
      totalFlockCollisions += flockCollisions;
      for (const s of summaries) allSummaries.push(s);
    }
  }
}

// --- AGGREGATE PER-SPECIES SCORECARD ---
const bySpecies = new Map();
const allAnomalies = [];

for (const s of allSummaries) {
  if (!bySpecies.has(s.key)) {
    bySpecies.set(s.key, {
      birds: 0,
      minSpd: Infinity,
      maxSpd: 0,
      maxVy: 0,
      maxPitchSlip: 0,
      maxYawSlip: 0,
      minAgl: Infinity,
      minTipClr: Infinity,
      clipFrames: 0,
      pitchSlipFrames: 0,
      errors: 0,
      warns: 0,
      scoreSum: 0,
    });
  }
  const agg = bySpecies.get(s.key);
  agg.birds++;
  if (s.minAirspeed > 0) agg.minSpd = Math.min(agg.minSpd, s.minAirspeed);
  agg.maxSpd = Math.max(agg.maxSpd, s.maxAirspeed);
  agg.maxVy = Math.max(agg.maxVy, s.maxClimbRate, s.maxSinkRate);
  agg.maxPitchSlip = Math.max(agg.maxPitchSlip, s.maxPitchSlipDeg);
  agg.maxYawSlip = Math.max(agg.maxYawSlip, s.maxYawSlipDeg);
  agg.minAgl = Math.min(agg.minAgl, s.minAgl);
  agg.minTipClr = Math.min(agg.minTipClr, s.minWingtipClear);
  agg.clipFrames += s.groundClipFrames + s.wingtipClipFrames;
  agg.pitchSlipFrames += s.pitchSlipFrames;
  agg.scoreSum += s.score;

  for (const a of s.anomalies) {
    if (a.severity === 'error') agg.errors++;
    else if (a.severity === 'warn') agg.warns++;
    allAnomalies.push({...a, source: s.source});
  }
}

const tableRows = {};
let totalErrors = 0;
let totalWarns = 0;
let scoreTotal = 0;
let scoreCount = 0;

for (const entry of BIRD_CATALOG) {
  const agg = bySpecies.get(entry.key);
  if (!agg) continue;
  const avgScore = Math.round(agg.scoreSum / agg.birds);
  totalErrors += agg.errors;
  totalWarns += agg.warns;
  scoreTotal += agg.scoreSum;
  scoreCount += agg.birds;

  tableRows[entry.key] = {
    birds: agg.birds,
    speed: `${Number.isFinite(agg.minSpd) ? agg.minSpd.toFixed(0) : '0'}-${agg.maxSpd.toFixed(0)}`,
    maxVy: Number(agg.maxVy.toFixed(1)),
    pitchSlip: `${agg.maxPitchSlip.toFixed(1)} deg`,
    yawSlip: `${agg.maxYawSlip.toFixed(1)} deg`,
    minAGL: Number(agg.minAgl.toFixed(1)),
    minTipClr: Number(agg.minTipClr.toFixed(1)),
    clipF: agg.clipFrames,
    err: agg.errors,
    warn: agg.warns,
    score: avgScore,
  };
}

const elapsedMs = Date.now() - tStart;
const overallScore = scoreCount > 0 ? Math.round(scoreTotal / scoreCount) : 100;

console.log(
  `\nChill Flight Bird Animation Audit (seed=${opts.seed}, ${opts.seconds}s/bird, ${(elapsedMs / 1000).toFixed(2)}s)`
);
console.log(
  `Audited ${allSummaries.length} birds (${totalWorldBirds} across ${totalWorldChunks} real terrain chunks + ${totalScenarioRuns} synthetic scenarios) | Overall score: ${overallScore}/100 | Errors: ${totalErrors}, Warnings: ${totalWarns}, Flock collisions: ${totalFlockCollisions}\n`
);

console.log('Per-species kinematic summary:');
console.table(tableRows);

if (habitatBreakdown.size > 0) {
  const habRows = {};
  for (const [hab, h] of habitatBreakdown.entries()) {
    habRows[hab] = {
      chunks: h.chunks,
      birds: h.birds,
      tipClipBirds: h.wingtipClipBirds,
      pitchSlipBirds: h.pitchSlipBirds,
      worstTipClr: Number(
        (Number.isFinite(h.worstClear) ? h.worstClear : 0).toFixed(1)
      ),
      worstPitchSlip: `${h.worstPitchSlip.toFixed(1)} deg`,
      err: h.errors,
      warn: h.warns,
    };
  }
  console.log('\nReal-world habitat breakdown:');
  console.table(habRows);
}

// Group anomaly counts by code
const byCode = new Map();
for (const a of allAnomalies) {
  const cur = byCode.get(a.code) || {error: 0, warn: 0, info: 0};
  cur[a.severity]++;
  byCode.set(a.code, cur);
}
if (byCode.size > 0) {
  console.log('\nAnomaly counts by type:');
  console.table(Object.fromEntries(byCode));
}

// Print top 15 worst anomalies with dual coordinate formatting
const sevRank = {error: 3, warn: 2, info: 1};
allAnomalies.sort(
  (a, b) => sevRank[b.severity] - sevRank[a.severity] || b.score - a.score
);
const topAnomalies = allAnomalies.slice(0, 15);
if (topAnomalies.length > 0) {
  console.log('\nTop ranked anomalies:');
  for (let i = 0; i < topAnomalies.length; i++) {
    const a = topAnomalies[i];
    const where = a.source.startsWith('world:')
      ? formatWorldCoords(a.x, a.z)
      : `local (${a.x.toFixed(1)}, ${a.y.toFixed(1)}, ${a.z.toFixed(1)})`;
    console.log(
      `  ${String(i + 1).padStart(2, ' ')}. [${a.severity.toUpperCase()}] ${a.code} | ${a.species} (${a.state}) @ t=${a.t.toFixed(2)}s | ${a.source}`
    );
    console.log(`      ${a.detail} | ${where}`);
  }
}

if (opts.jsonOut) {
  const payload = {
    seed: opts.seed,
    seconds: opts.seconds,
    overallScore,
    totalBirds: allSummaries.length,
    totalWorldChunks,
    totalWorldBirds,
    totalScenarioRuns,
    totalErrors,
    totalWarns,
    totalFlockCollisions,
    speciesSummary: tableRows,
    habitats: Object.fromEntries(habitatBreakdown),
    anomaliesByCode: Object.fromEntries(byCode),
    topAnomalies: allAnomalies.slice(0, 40),
  };
  fs.mkdirSync(path.dirname(path.resolve(opts.jsonOut)), {recursive: true});
  fs.writeFileSync(opts.jsonOut, JSON.stringify(payload, null, 2));
  console.log(`\nWrote JSON audit report to ${opts.jsonOut}`);
}

if (opts.strict && totalErrors > 0) {
  console.error(`\nStrict audit failed with ${totalErrors} error(s).`);
  process.exit(1);
}
