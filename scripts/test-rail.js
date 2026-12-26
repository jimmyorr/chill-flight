#!/usr/bin/env node
/**
 * scripts/test-rail.js
 *
 * Checks the coast railway (rail-logic.js) on pinned worlds: there's a line
 * with a station at each end, it never climbs steeply, bends sharply or
 * meets a highway or airfield, the ground is cut and filled for it, boats
 * and the like keep off it, its viaducts can be flown under and driven
 * over, a worker given the line makes the same ground, and the train runs
 * from station to station and back.
 */
import * as THREE from 'three';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {RIDER, ROOM, carriageRoom} from '../ride-models.js';
import {generateChunkData} from '../terrain-gen.js';
import {
  RAIL,
  TRAIN,
  makeTrain,
  railAt,
  railNear,
  railXAt,
  stepTrain,
  viaductSpans,
} from '../rail-logic.js';
import {
  ARCH,
  archBlocks,
  archCeiling,
  archGround,
  archTop,
  railSolid,
} from '../arches-logic.js';

let failed = false;
function check(ok, what) {
  console.log(`  ${ok ? 'Passed' : 'FAILED'}: ${what}`);
  if (!ok) failed = true;
}

const elevParams = {
  WATER_LEVEL: 40,
  MOUNTAIN_LEVEL: 180,
  MAP_WORLD_SIZE: 10000,
  MAP_HEIGHT_SCALE: 400,
};
const world = (seed) => {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  return ChillFlightLogic.railLine();
};

console.log('Testing the coast railway...');
const SEEDS = [20261225, 20261224, 20260928, 42, 7];
for (const seed of SEEDS) {
  const line = world(seed);
  check(line !== null, `world ${seed} has a line`);
  if (!line) continue;
  let grade = 0;
  let bend = 0;
  let road = Infinity;
  let airfield = false;
  let volcano = Infinity;
  let north = true;
  const a = {};
  const b = {};
  for (let i = 1; i < line.n - 1; i++) {
    grade = Math.max(grade, Math.abs(line.y[i] - line.y[i - 1]) / RAIL.STEP);
    railAt(line, i - 0.5, a);
    railAt(line, i + 0.5, b);
    bend = Math.max(bend, Math.acos(Math.min(1, a.tx * b.tx + a.tz * b.tz)));
    road = Math.min(road, ChillFlightLogic.roadDistance(line.x[i], line.z[i]));
    if (ChillFlightLogic.isOnAirport(line.x[i], line.z[i], 40)) airfield = true;
    if (line.z[i] >= line.z[i - 1]) north = false;
    volcano = Math.min(volcano, Math.hypot(line.x[i] + 5000, line.z[i] - 5000));
  }
  check(
    line.length > 15000 && north,
    `it runs north all the way (${(line.length / 1000).toFixed(1)} km)`
  );
  check(grade < 0.025, `never steep (${(grade * 100).toFixed(1)}%)`);
  check(
    RAIL.STEP / bend > 350,
    `no sharp bends (${Math.round(RAIL.STEP / bend)} units at the tightest)`
  );
  check(road > 60 && !airfield, 'clear of the highways and airfields');
  // (the train's headlight is the volcano's light, borrowed: train.js)
  check(
    volcano > 5200,
    `far from the volcano (${(volcano / 1000).toFixed(1)} km)`
  );
  let missed = 0;
  for (let i = 0; i < line.n - 1; i++) {
    for (const t of [0, 0.25, 0.5, 0.75]) {
      const x = line.x[i] + (line.x[i + 1] - line.x[i]) * t;
      const z = line.z[i] + (line.z[i + 1] - line.z[i]) * t;
      if (!railNear(line, x, z, 1)) missed++;
    }
  }
  check(missed === 0, `found from anywhere along it (${missed} gaps)`);
  const ends = [
    ...line.kinds.slice(0, RAIL.STATION_ROOM),
    ...line.kinds.slice(-RAIL.STATION_ROOM),
  ];
  check(
    ends.every((k) => k === 'land'),
    'room for a station at each end'
  );
}

const line = world(20261225);
check(ChillFlightLogic.railLine() === line, 'found once, then kept');

// The ground
{
  let worst = -Infinity;
  let through = 0;
  for (let i = 0; i < line.n; i += 3) {
    if (line.kinds[i] === 'tunnel') continue;
    const h = ChillFlightLogic.getElevation(
      line.x[i],
      line.z[i],
      simplex,
      elevParams
    );
    worst = Math.max(worst, h - line.y[i]);
    if (line.kinds[i] === 'land' && line.kinds[i - 3] === 'land') {
      through = Math.max(through, line.y[i] - h);
    }
  }
  check(worst < -1, `the ground stays under the rails (${worst.toFixed(1)})`);
  check(through < 13, `and carries them on land (${through.toFixed(1)})`);
}

// Another thread, given the line, gets the same ground
{
  const gift = structuredClone(ChillFlightLogic.railToGive());
  const spots = [100, 300, 500].map((i) => [line.x[i] + 30, line.z[i]]);
  const height = ([x, z]) =>
    ChillFlightLogic.getElevation(x, z, simplex, elevParams);
  const before = spots.map(height);
  ChillFlightLogic.giveRailLine(gift);
  check(
    ChillFlightLogic.railLine() === gift.line &&
      spots.every((s, i) => height(s) === before[i]),
    'a line given to a worker makes the same ground'
  );
  world(42);
  check(
    ChillFlightLogic.railLine() !== gift.line,
    'and is dropped for another world'
  );
  world(20261225);
}

// Things in the water keep off the viaducts
{
  const near = [];
  const chunks = new Set();
  for (let i = 0; i < line.n; i += 10) {
    if (line.kinds[i] !== 'bridge') continue;
    chunks.add(
      `${Math.round(line.x[i] / 1500)},${Math.round(line.z[i] / 1500)}`
    );
  }
  for (const key of chunks) {
    const [chunkX, chunkZ] = key.split(',').map(Number);
    const {result} = generateChunkData({
      chunkX,
      chunkZ,
      chunkSize: 1500,
      segments: 30,
      elevParams,
      worldSeed: 20261225,
      enableObjects: true,
    });
    const at = (x, z, r, what) => {
      if (railNear(line, x, z, r)) near.push(what);
    };
    for (let q = 0; q < result.breakwaters.length; q += 7) {
      at(result.breakwaters[q], result.breakwaters[q + 1], 40, 'breakwater');
    }
    for (const p of result.chunkProps.sailboatPositions) {
      at(chunkX * 1500 + p.x, chunkZ * 1500 + p.z, 40, 'sailboat');
    }
    for (const [type, d] of Object.entries(result.instanceData)) {
      if (!/boat|caique|pier|dock|Trunk|houseBody/i.test(type)) continue;
      for (let i = 0; i < d.count; i++) {
        at(d.matrices[i * 16 + 12], d.matrices[i * 16 + 14], 16, type);
      }
    }
  }
  check(near.length === 0, `nothing stands in its way ${near.slice(0, 5)}`);
}

// The viaducts, as rock to fly under
{
  const solid = [railSolid(line)];
  // A tall one, well away from its ends
  const span = viaductSpans(line).find(
    (s, k, all) => s.rise > 9 && all[k - 2]?.f1 === all[k - 1]?.f0
  );
  const mid = railAt(line, (span.f0 + span.f1) / 2, {});
  const pier = railAt(line, span.f0, {});
  const deck = archTop(solid, mid.x, mid.z);
  check(Math.abs(deck - mid.y) < 1.5, 'its deck can be driven on');
  const ceiling = archCeiling(solid, mid.x, mid.z, mid.y - 15);
  check(
    ceiling !== null && ceiling < mid.y - 4 && ceiling > mid.y - 8,
    'there is a ceiling under the arch'
  );
  const ground = {height: 40, slopeX: 0, slopeZ: 0};
  check(
    !archGround(solid, mid.x, mid.z, mid.y - 4.4 - ARCH.CEILING_CATCH, ground),
    'and room below it'
  );
  check(
    archGround(solid, pier.x, pier.z, mid.y - 20, ground),
    'but the piers are solid'
  );
  check(
    archBlocks(solid, pier.x, pier.z, mid.y - 20, 7, 12) &&
      !archBlocks(solid, mid.x, mid.z, mid.y - 20, 7, 12),
    'a buggy drives through the arch and not the pier'
  );
  check(
    archTop(solid, mid.x + mid.tz * 30, mid.z - mid.tx * 30) === -Infinity,
    'nothing beside it'
  );
  const tunnel = line.kinds.indexOf('tunnel');
  check(
    archTop(solid, line.x[tunnel + 3], line.z[tunnel + 3]) === -Infinity,
    'nor over a tunnel'
  );
  const x = railXAt(line, mid.z).x;
  check(Math.abs(x - mid.x) < 2, 'the map draws it where it is');
}

// The timetable
{
  const t = makeTrain(line, 290, 0);
  const events = [];
  let fastest = 0;
  let jump = 0;
  let seconds = 0;
  let turned = null;
  for (let k = 0; k < 60 * 900; k++) {
    const was = t.m;
    const event = stepTrain(t, 1 / 60, k > 60 * 600);
    if (event) events.push(event);
    if (event === 'leave' && turned === null) turned = t.facing;
    fastest = Math.max(fastest, t.speed);
    jump = Math.max(jump, Math.abs(t.m - was));
    if (events.length === 0) seconds += 1 / 60;
    if (t.m < t.south - 1e-6 || t.m > t.north + 1e-6) failed = true;
  }
  check(
    events.slice(0, 3).join() === 'arrive,leave,arrive',
    `it stops at each end (first after ${Math.round(seconds)} s)`
  );
  check(fastest <= TRAIN.SPEED && jump < 1.1, 'without jumping');
  check(
    turned === 1 && t.facing === t.dir,
    'and turns its engine round only while nobody sees'
  );
}

// The carriage you ride in (ride-models.js): closed all round but for its
// windows, with nothing between your eyes and the view
{
  const g = carriageRoom();
  const {position: p, color: c} = g.attributes;
  let fine = p.count > 1000;
  for (const v of p.array) if (!Number.isFinite(v)) fine = false;
  for (const v of c.array) if (!(v >= 0 && v <= 1.01)) fine = false;
  check(fine, `the carriage's room is built (${p.count / 3} triangles)`);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
  const {x, y, z} = RIDER;
  const eye = new THREE.Vector3(x, ROOM.FLOOR + y, z);
  const hit = (dx, dy, dz) =>
    new THREE.Raycaster(
      eye,
      new THREE.Vector3(dx, dy, dz).normalize()
    ).intersectObject(mesh).length > 0;
  check(
    !hit(1, 0, 0.5) && !hit(1, 0.1, 1) && !hit(1, -0.2, 0.8),
    'the seat looks out of its window'
  );
  check(
    hit(0, 1, 0) && hit(0, -1, 0) && hit(0.05, 0, 1) && hit(-0.05, 0, -1),
    'with a ceiling, a floor and an end each way'
  );
}

{
  // Now and then a day has no way for a railway: the ferry and the cable
  // cars run all the same, and the workers hear of them
  const line = world(20260125);
  const given = structuredClone(ChillFlightLogic.railToGive());
  check(
    line === null && given.line === null && given.ferry && given.cables.length,
    'a day without a railway keeps its ferry and cable cars'
  );
}

if (failed) process.exit(1);
console.log('The coast railway checks passed!');
