#!/usr/bin/env node
/**
 * scripts/test-golf.js
 *
 * Checks golf (golf-logic.js) on many days' worlds: there are three courses in
 * the right kind of country, their holes clear of each other and of highways, airfields and water, the land stays under what's
 * drawn on it, a worker given it makes the same ground, and a simple player
 * gets round in a sensible number of shots. Then the ball: each club carries
 * as far as it says, a putt rolls as far as it's asked, one that's too fast
 * runs over the cup, and frames of any length give the same shot.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {generateChunkData} from '../terrain-gen.js';
import {
  CLUBS,
  COURSES,
  FROM,
  GOLF,
  M,
  PUTTER,
  clubFor,
  fromHole,
  hit,
  holeHeight,
  lieAt,
  middleAt,
  newBall,
  outsideHole,
  reachOf,
  stepBall,
  toHole,
  tryShot,
} from '../golf-logic.js';
import {
  golferBody,
  golferColor,
  golferHead,
  golferOutfit,
} from '../golf-models.js';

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
const height = (x, z) =>
  ChillFlightLogic.getElevation(x, z, simplex, elevParams);
const world = (seed) => {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  return ChillFlightLogic.golfCourse();
};
const groundOf = (hole) => (x, z) => {
  if (outsideHole(hole, x, z) > 15) return height(x, z);
  const {s, c} = toHole(hole, x, z);
  return holeHeight(hole, s, c);
};
const wet = (hole, {x, z}) => ['out', 'water'].includes(lieAt(hole, x, z));
const toCup = (hole, ball) =>
  Math.hypot(hole.cup.x - ball.x, hole.cup.z - ball.z);

function rollOut(ball, hole, ground, wind, frame = 1 / 60) {
  let time = 0;
  while (ball.moving && time < 60) {
    stepBall(ball, hole, ground, frame, wind);
    time += frame;
  }
  return time;
}

console.log('Testing golf...');
const SEEDS = [42, 7];
for (let day = 0; day < 12; day++) {
  const date = new Date(Date.UTC(2026, 11, 20 + day * 11));
  SEEDS.push(Number(date.toISOString().slice(0, 10).replaceAll('-', '')));
}
{
  const none = [];
  const astray = [];
  const blocked = [];
  const poking = [];
  const lost = [];
  const rounds = [];
  const busy = [];
  for (const seed of SEEDS) {
    const holes = world(seed);
    const every = COURSES.reduce((sum, {pars}) => sum + pars.length, 0);
    if (holes.length < every) none.push(seed);
    for (const {look, holes} of ChillFlightLogic.golfCourses()) {
      for (const {x, z} of holes) {
        const {dust, snow} = ChillFlightLogic.roadWeatherAt(x, z, simplex);
        const right = {meadow: 1 - dust - snow, desert: dust, snow}[look];
        if (right < 0.6) astray.push(`${seed} ${look} ${right.toFixed(1)}`);
      }
    }
    for (const hole of holes) {
      for (const other of holes) {
        if (other === hole) continue;
        for (let s = -40; s <= hole.length + 70; s += 40) {
          const {x, z} = fromHole(hole, s, middleAt(hole, s));
          if (outsideHole(other, x, z) < 280) blocked.push(seed);
        }
      }
      for (let s = -60; s <= hole.length + 90; s += 30) {
        for (let a = -90; a <= 90; a += 15) {
          const c = middleAt(hole, s) + a;
          const {x, z} = fromHole(hole, s, c);
          if (
            ChillFlightLogic.roadDistance(x, z) < 60 ||
            ChillFlightLogic.isOnAirport(x, z, 200) ||
            ChillFlightLogic.railDistance(x, z) < 60 ||
            ChillFlightLogic.raceTrackDistance(x, z) < 60 ||
            holeHeight(hole, s, c) < 42
          ) {
            blocked.push(seed);
          }
          if (Math.abs(a) < 60 && height(x, z) > holeHeight(hole, s, c) - 0.5) {
            poking.push(seed);
          }
        }
      }
      const {x: x1, z: z1} = fromHole(hole, hole.length, 0);
      const quiet = Math.min(
        ChillFlightLogic.thingsToDo(hole.x, hole.z, 1700),
        ChillFlightLogic.thingsToDo(x1, z1, 1700)
      );
      if (quiet < 1000) busy.push(`${seed}: ${Math.round(quiet)}`);
      // Someone who aims at the flag and hits it as far as it says
      const ground = groundOf(hole);
      let ball = newBall(hole.x, ground(hole.x, hole.z), hole.z);
      let shots = 0;
      while (!ball.holed && shots < 12) {
        const lie = lieAt(hole, ball.x, ball.z);
        const far = toCup(hole, ball);
        const club = CLUBS[clubFor(lie, far)];
        const reach = reachOf(club, lie, far);
        const want = club.putts ? far * 1.05 + 1.5 : far * 0.95;
        let {x, z} = hole.cup;
        if (far > reach * 1.15) {
          const s = toHole(hole, ball.x, ball.z).s + reach;
          ({x, z} = fromHole(hole, s, middleAt(hole, s)));
        }
        const yaw = Math.atan2(x - ball.x, z - ball.z);
        // (shorter, if that's in the water)
        let went;
        for (const share of [1, 0.8, 0.6, 0.45, 0.3]) {
          went = newBall(ball.x, ball.y, ball.z);
          hit(went, club, Math.min(reach, want) * share, yaw);
          rollOut(went, hole, ground);
          if (!wet(hole, went)) break;
        }
        shots++;
        if (went.moving || wet(hole, went)) break;
        ball = went;
      }
      if (ball.holed) rounds.push(shots - hole.par);
      else lost.push(seed);
    }
  }
  const mean = rounds.reduce((a, b) => a + b, 0) / rounds.length;
  check(!astray.length, `Each in its own kind of country (${astray})`);
  check(!none.length, `Every day has all its courses (not: ${none})`);
  check(!blocked.length, `Nothing in its way (${[...new Set(blocked)]})`);
  check(
    !busy.length,
    `Well away from the train, ferry and skiing (not: ${busy})`
  );
  check(!poking.length, `The land lies under it (${[...new Set(poking)]})`);
  check(!lost.length, `Every hole can be holed out (not: ${lost})`);
  check(
    mean > -1.5 && mean < 1,
    `A simple player is ${mean.toFixed(1)} to par on average`
  );
}
{
  // Nothing of the land's stands on a hole: buildings, trees, rocks
  const CHUNK = 1500;
  const found = new Set();
  for (const seed of SEEDS) {
    const holes = world(seed);
    const chunks = new Set();
    for (const hole of holes) {
      for (let s = -100; s <= hole.length + 100; s += 100) {
        for (const c of [-160, 0, 160]) {
          const {x, z} = fromHole(hole, s, middleAt(hole, s) + c);
          chunks.add(`${Math.round(x / CHUNK)},${Math.round(z / CHUNK)}`);
        }
      }
    }
    for (const at of chunks) {
      const [chunkX, chunkZ] = at.split(',').map(Number);
      const {result} = generateChunkData({
        chunkX,
        chunkZ,
        chunkSize: CHUNK,
        segments: 30,
        elevParams,
        worldSeed: seed,
        enableObjects: true,
      });
      for (const [type, {matrices, count}] of Object.entries(
        result.instanceData
      )) {
        for (let i = 0; i < count; i++) {
          const x = matrices[i * 16 + 12];
          const z = matrices[i * 16 + 14];
          if (holes.some((hole) => outsideHole(hole, x, z) < 0)) {
            found.add(`${type} ${seed}`);
          }
        }
      }
    }
  }
  check(!found.size, `Nothing stands on it (${[...found].join(', ')})`);
}
{
  // The water: level, over the land under it, and a ball in it stops there
  const wrong = [];
  let ponds = 0;
  for (const seed of SEEDS.slice(0, 5)) {
    for (const hole of world(seed)) {
      const ground = groundOf(hole);
      for (const p of hole.ponds) {
        ponds++;
        for (const [ds, dc] of [
          [0, 0],
          [p.a * 0.6, 0],
          [0, -p.b * 0.6],
        ]) {
          const {x, z} = fromHole(hole, p.s + ds, p.c + dc);
          const y = holeHeight(hole, p.s + ds, p.c + dc);
          const wet = hole.look === 'snow' ? 'ice' : 'water';
          if (lieAt(hole, x, z) !== wet || y !== p.level) wrong.push(seed);
          if (height(x, z) > y - 0.5) wrong.push(seed);
        }
        const {x, z} = fromHole(hole, p.s, p.c);
        const ball = {...newBall(x, p.level + 40, z), air: true, moving: true};
        rollOut(ball, hole, ground);
        // (it skids off the ice)
        const stuck = ball.y === p.level || hole.look === 'snow';
        if (ball.moving || !stuck) wrong.push(seed);
      }
      // Nothing stands in it, or on the green
      for (const {x, z} of hole.trees) {
        if (['water', 'ice', 'green', 'fairway'].includes(lieAt(hole, x, z))) {
          wrong.push(seed);
        }
      }
    }
  }
  check(ponds && !wrong.length, `Ponds are level and stop a ball (${wrong})`);
}
{
  // A worker, given the hole with the railway, makes the same ground
  const [hole] = world(42);
  const {x, z} = fromHole(hole, hole.length * 0.6, 150);
  const mine = height(x, z);
  const gift = structuredClone(ChillFlightLogic.railToGive());
  ChillFlightLogic.giveRailLine(gift);
  check(height(x, z) === mine, 'A worker makes the same ground for it');
}
{
  // On the flat, with no breeze
  const hole = {...world(42)[0], wind: null};
  const flat = () => 0;
  const start = fromHole(hole, 400, middleAt(hole, 400));
  const off = [];
  CLUBS.slice(0, PUTTER).forEach((club) => {
    const far = club.reach * M;
    const ball = newBall(start.x, 0, start.z);
    const last = tryShot(ball, hole, flat, club, far, 0.7, 1, () => {});
    const went = Math.hypot(last.x - start.x, last.z - start.z);
    if (Math.abs(went - far) > far * 0.02) off.push(club.id);
  });
  check(!off.length, `Each club carries as far as it says (${off})`);

  const putter = CLUBS[PUTTER];
  const beside = fromHole(hole, hole.green.s - 25, hole.green.c);
  const across = Math.atan2(-hole.dz, hole.dx);
  const ball = newBall(beside.x, 0, beside.z);
  hit(ball, putter, 5 * M, across);
  rollOut(ball, hole, flat);
  const went = Math.hypot(ball.x - beside.x, ball.z - beside.z);
  check(Math.abs(went - 5 * M) < 1, 'A putt rolls as far as it is asked');

  const {cup} = hole;
  const putt = (far) => {
    const b = newBall(cup.x - 3 * M, 0, cup.z);
    hit(b, putter, far * M, Math.PI / 2);
    rollOut(b, hole, flat);
    return b.holed;
  };
  check(putt(3.3) && putt(4.5), 'A good putt drops');
  check(!putt(2.5), 'A short one stops short');
  check(!putt(16), 'One hit much too hard runs over the cup');

  const shot = (frame) => {
    const b = newBall(start.x, 0, start.z);
    hit(b, CLUBS[1], 100 * M, 0.4);
    rollOut(b, hole, flat, {speed: 4, x: 1, z: 0}, frame);
    return b;
  };
  const [slow, fast] = [shot(1 / 20), shot(1 / 120)];
  check(
    Math.hypot(slow.x - fast.x, slow.z - fast.z) < 0.01,
    'A shot goes the same way at any frame rate'
  );
  check(
    shot(1 / 60).x - start.x > Math.sin(0.4) * 100 * M,
    'The breeze pushes it along'
  );
  check(
    reachOf(CLUBS[1], 'sand', 999) === CLUBS[1].reach * FROM.sand * M &&
      GOLF.CUP > GOLF.BALL,
    'Sand takes some of the distance'
  );
  const golfLiveriesOk = ChillFlightLogic.PLANE_COLORS.every((paint) => {
    const outfit = golferOutfit(paint);
    if (golferColor(6, outfit) !== outfit.shirt) return false;
    return [golferBody(outfit), golferHead(outfit)].every(
      (geo) =>
        geo.attributes.position.count > 0 &&
        geo.attributes.color.array.every(Number.isFinite)
    );
  });
  check(
    golfLiveriesOk,
    `All ${ChillFlightLogic.PLANE_COLORS.length} plane liveries map cleanly to golfer outfits`
  );
}

if (failed) {
  console.error('Golf tests failed.');
  process.exit(1);
}
console.log('Golf tests passed.');
