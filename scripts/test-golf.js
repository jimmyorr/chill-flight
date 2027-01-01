#!/usr/bin/env node
/**
 * scripts/test-golf.js
 *
 * Checks golf (golf-logic.js) on many days' worlds: there are three courses in
 * the right kind of country, their holes clear of each other and of highways, airfields and water, the land stays under what's
 * drawn on it, a worker given it makes the same ground, and a simple player
 * gets round in a sensible number of shots. Then the ball: each club carries
 * as far as it says, a putt rolls as far as it's asked, one that's too fast
 * runs over the cup, and frames of any length give the same shot. The golf
 * island (golf-island.js) is the same every day, and can be played too.
 */
import * as THREE from 'three';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {STRIP, inland, toWorld} from '../golf-island.js';
import {renderMapRows} from '../map-render.js';
import {carveGrassShape, generateChunkData} from '../terrain-gen.js';
import {
  CLUBS,
  COURSES,
  FROM,
  GOLF,
  M,
  PUTTER,
  canPutt,
  clubFor,
  fromHole,
  PAST,
  hit,
  pastFull,
  hitTree,
  holeHeight,
  lieAt,
  middleAt,
  mownToCup,
  newBall,
  outsideHole,
  reachOf,
  stepBall,
  toHole,
  tryShot,
} from '../golf-logic.js';
import {
  bareBirch,
  clubHeadModel,
  greenGridGeometry,
  holeModel,
  leafyTree,
  palmTree,
  pineTree,
  saguaro,
} from '../golf-models.js';
import {
  GOLFER_LIMBS,
  golferBody,
  golferColor,
  golferHead,
  golferOutfit,
  newPose,
  poseGolfer,
  react,
  swingBack,
  swingDown,
  swingThrough,
} from '../golfer-models.js';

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
  return ChillFlightLogic.golfCourse().filter((hole) => !hole.island);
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

// Someone who aims at the flag and hits it as far as it says
function playHole(hole) {
  const ground = groundOf(hole);
  let ball = newBall(hole.x, ground(hole.x, hole.z), hole.z);
  let shots = 0;
  while (!ball.holed && shots < 12) {
    const lie = lieAt(hole, ball.x, ball.z);
    const far = toCup(hole, ball);
    const mown = lie === 'fairway' && mownToCup(hole, ball);
    const club = CLUBS[clubFor(lie, far, mown)];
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
  return {ball, shots};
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
    for (const {look, holes, island} of ChillFlightLogic.golfCourses()) {
      if (island) continue;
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
      const {ball, shots} = playHole(hole);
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
  // The golf island: nine holes, the same land whatever the day, nothing of
  // the land's standing on them, the land under what's drawn and the sea wet
  const CHUNK = 1500;
  const lay = [];
  const wrong = new Set();
  const rounds = [];
  for (const seed of SEEDS.slice(0, 3)) {
    world(seed);
    const {holes, ...box} = ChillFlightLogic.golfCourses().find(
      (course) => course.island
    );
    const spots = [];
    for (const hole of holes) {
      for (let s = -40; s <= hole.length + 60; s += 20) {
        for (let a = -75; a <= 75; a += 15) {
          const c = middleAt(hole, s) + a;
          const {x, z} = fromHole(hole, s, c);
          spots.push(height(x, z));
          const drawn = holeHeight(hole, s, c);
          // (at its very edge it dips under the land)
          const laid = outsideHole(hole, x, z) < -20;
          if (laid && drawn > 40 && height(x, z) > drawn + 0.5) {
            wrong.add(`${seed} land pokes through`);
          }
        }
      }
      if (lieAt(hole, box.minX, box.minZ) !== 'water') wrong.add('dry sea');
      for (const {x, z} of [hole, hole.cup]) {
        if (height(x, z) < 42) wrong.add(`${seed} wet tee or cup`);
      }
      if (seed !== SEEDS[0]) continue;
      const {ball, shots} = playHole(hole);
      if (ball.holed) rounds.push(shots - hole.par);
      else wrong.add(`${hole.name} can't be holed out`);
    }
    lay.push(spots.map((y) => y.toFixed(3)).join());
    for (let x = box.minX; x < box.maxX + CHUNK; x += CHUNK) {
      for (let z = box.minZ; z < box.maxZ + CHUNK; z += CHUNK) {
        const {result} = generateChunkData({
          chunkX: Math.round(x / CHUNK),
          chunkZ: Math.round(z / CHUNK),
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
            const at = [matrices[i * 16 + 12], matrices[i * 16 + 14]];
            // (reeds round its lake are welcome)
            const reeds = type === 'swampReeds' || type === 'swampCattails';
            const bad = reeds
              ? holes.some((hole) => outsideHole(hole, ...at) < 0)
              : inland(...at) > 0;
            if (bad) wrong.add(`${seed} ${type} on it`);
          }
        }
      }
    }
  }
  const [hole] = ChillFlightLogic.golfCourses().at(-1).holes;
  const spot = [hole.x + 300, hole.z + 200];
  const mine = height(...spot);
  ChillFlightLogic.giveRailLine(structuredClone(ChillFlightLogic.railToGive()));
  if (height(...spot) !== mine) wrong.add('worker differs');
  check(!wrong.size, `The golf island holds up (${[...wrong].join(', ')})`);
  check(new Set(lay).size === 1, 'The golf island is the same every day');
  const total = rounds.reduce((a, b) => a + b, 0);
  check(
    rounds.length === 9 && Math.abs(total) < 12,
    `A simple player goes round it in ${total} to par (${rounds})`
  );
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

  // Down on a level fairway it runs on a little: a drive the most, and the
  // more loft the less
  const middle = fromHole(hole, 640, middleAt(hole, 640));
  const runs = CLUBS.slice(0, PUTTER).map((club) => {
    const far = club.reach * M;
    const yaw = Math.atan2(hole.dx, hole.dz);
    const x = middle.x - Math.sin(yaw) * far;
    const z = middle.z - Math.cos(yaw) * far;
    const ball = newBall(x, 0, z);
    hit(ball, club, far, yaw);
    rollOut(ball, hole, flat, null);
    return (Math.hypot(ball.x - x, ball.z - z) - far) / M;
  });
  check(
    runs[0] > 15 &&
      runs[0] < 32 &&
      runs[1] < 14 &&
      runs[3] < 4 &&
      runs.every((far, i) => far > 0 && (!i || far < runs[i - 1])),
    `Shots run on ${runs.map((far) => far.toFixed(0)).join(', ')} m`
  );

  // Past full: farther, and it lands as far to the side as it drifts
  const past = [-1, 0, 1].map((luck) => {
    const {far, drift} = pastFull(100 * M, 1, luck);
    const b = newBall(start.x, 0, start.z);
    hit(b, CLUBS[1], far, 0.7, drift);
    while (!b.bounced) stepBall(b, hole, flat, 1 / 240, null);
    const [x, z] = [b.x - start.x, b.z - start.z];
    return {
      on: (x * Math.sin(0.7) + z * Math.cos(0.7)) / M,
      right: (z * Math.sin(0.7) - x * Math.cos(0.7)) / M,
    };
  });
  const most = 100 * (1 + PAST.FARTHER);
  check(
    past.every(
      ({on, right}, i) =>
        Math.abs(on - most) < 2 &&
        Math.abs(right - (i - 1) * most * PAST.DRIFT) < 1
    ),
    'Past full it goes farther, and drifts either way or not at all'
  );
  const full = pastFull(100 * M, 0, 1);
  check(full.far === 100 * M && !full.drift, 'A full swing is as it was');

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
  // The putter's handed over off the green if it's short grass all the way
  const aside = (off) => ({x: cup.x - off, z: cup.z});
  const at = (off) => lieAt(hole, cup.x - off, cup.z);
  let fringe = 0;
  while (at(fringe) === 'green') fringe++;
  check(
    mownToCup(hole, aside(fringe + 2)) &&
      clubFor('fairway', fringe + 2, true) === PUTTER &&
      !mownToCup(hole, aside(fringe + 40)) &&
      clubFor('fairway', 30 * M) === PUTTER - 1,
    'Just off the green you are handed the putter'
  );

  // From the rough beside the green, over that and the fringe
  let edge = 0;
  while (lieAt(hole, cup.x - edge, cup.z) !== 'rough' && edge < 60 * M) edge++;
  const rough = newBall(cup.x - edge - 2 * M, 0, cup.z);
  const roll = edge + 2 * M;
  hit(rough, putter, roll + 0.8 * M, Math.PI / 2, 0, hole);
  rollOut(rough, hole, flat);
  check(
    rough.holed && canPutt('rough', 14 * M) && !canPutt('sand', 14 * M),
    `A putt gets to the cup from the rough too (${Math.round(roll / M)} m)`
  );
  check(putt(3.3) && putt(4.5), 'A good putt drops');
  check(putt(2.7), 'A putt dying inside the chill gimme zone leans in');
  check(!putt(2.3), 'A short one stops short');
  // One that looks as if it touched the hole goes in: past its middle by up to
  // where the drawn ball meets the drawn rim, at any pace short of a hard one
  const goesIn = (wide, on) => {
    const b = newBall(cup.x - 3 * M, 0, cup.z + wide);
    hit(b, putter, (3 + on) * M, Math.PI / 2);
    rollOut(b, hole, flat);
    return b.holed;
  };
  const touches = [];
  for (const wide of [0, 0.3, 0.6, 0.9, 1.05, -0.6, -1.05]) {
    for (const on of [0.2, 0.7, 1.5, 3]) {
      if (!goesIn(wide, on)) touches.push(`${wide}/${on}`);
    }
  }
  check(!touches.length, `One that touches the hole drops (not: ${touches})`);
  check(!goesIn(1.6, 2) && !goesIn(1.05, 7), 'A wide or a hard one rolls past');
  check(!putt(16), 'One hit much too hard runs over the cup');

  // A ball barely moving on the lip or resting ~35cm away rolls in (even on a sloped green)
  const rimBall = {...newBall(cup.x - 0.65, 0, cup.z), vx: 0.1, moving: true};
  rollOut(rimBall, hole, flat);
  const gimmeBall = {...newBall(cup.x - 1.4, 0, cup.z), vx: 0.05, moving: true};
  rollOut(gimmeBall, hole, (x) => (x - cup.x) * 0.05);
  const wideFast = newBall(cup.x - 3 * M, 0, cup.z + 1.45);
  hit(wideFast, putter, 5 * M, Math.PI / 2);
  rollOut(wideFast, hole, flat);
  check(
    rimBall.holed && gimmeBall.holed && !wideFast.holed,
    'Dying balls near the cup drop in while brisk wide misses roll past'
  );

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
    if (golferColor(4, outfit) !== outfit.shirt) return false;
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

  // The pin's solid for a ball through the air, and out for a putt
  const atPin = (vx, y, wide = 0, flew = true) => {
    const b = {...newBall(cup.x - 6, y, cup.z + wide), vx};
    Object.assign(b, {air: y > 0, flew, moving: true});
    let rang = 0;
    for (let i = 0; i < 1200 && b.moving; i++) {
      stepBall(b, hole, flat, 1 / 60, null);
      rang = Math.max(rang, b.rang);
    }
    return {b, rang, off: Math.hypot(b.x - cup.x, b.z - cup.z) / M};
  };
  const square = atPin(60, 6);
  const side = atPin(60, 6, 0.45);
  const softly = atPin(24, 0.5);
  check(
    square.rang > 50 &&
      square.off < 3 &&
      square.b.x < cup.x + 1 &&
      side.rang > 0 &&
      Math.abs(side.b.z - cup.z) > 0.5 &&
      softly.rang > 0 &&
      softly.b.holed,
    `A ball that hits the pin drops near it (${square.off.toFixed(1)} m), glances off or falls in`
  );
  check(
    !atPin(60, 30).rang &&
      !atPin(60, 6, 0.8).rang &&
      !atPin(30, 0, 0, false).rang,
    'One over it or past it goes by, and it is out for a putt'
  );

  // Tree trunk bounce vs. leafy canopy pass-through slowdown
  const trunkBall = {...newBall(-1.2, 6, 0), vx: 60, vy: 0, vz: 0, air: true};
  const trunkHit = hitTree(trunkBall, 0, 0, 0, 14, 40, 2.0, 11, 1 / 60);
  check(
    trunkHit === 'trunk' && trunkBall.vx < 0 && trunkBall.x <= -2.0 + 1e-4,
    'Tree trunk bounces ball back cleanly'
  );
  const leafBall = {...newBall(-10, 24, 0), vx: 70, vy: 6, vz: 0, air: true};
  let leafHits = 0;
  for (let i = 0; i < 12; i++) {
    leafBall.x += leafBall.vx * (1 / 60);
    leafBall.y += leafBall.vy * (1 / 60);
    if (hitTree(leafBall, 0, 0, 0, 14, 40, 2.0, 11, 1 / 60) === 'leaves') {
      leafHits++;
    }
  }
  check(
    leafHits > 0 && leafBall.vx > 0 && leafBall.vx < 70 * 0.85,
    'Tree canopy slows ball while letting it pass through'
  );

  // Distinct club head models & club sole never clips underground at address
  const clubWidths = new Set();
  const base = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const fakeParts = {
    body: {setMatrixAt() {}},
    head: {setMatrixAt() {}},
    limbs: {setMatrixAt() {}},
    clubHead: {
      mat: new THREE.Matrix4(),
      setMatrixAt(_, mat) {
        this.mat.copy(mat);
      },
    },
  };
  let clubsClear = GOLFER_LIMBS > 0;
  for (const {id} of CLUBS) {
    const geo = clubHeadModel(id);
    geo.computeBoundingBox();
    const box = geo.boundingBox;
    if (!box || geo.attributes.position.count === 0) clubsClear = false;
    clubWidths.add(
      `${(box.max.x - box.min.x).toFixed(2)}:${(box.max.z - box.min.z).toFixed(2)}`
    );
    for (const ballDy of [-0.25, 0, 0.25]) {
      poseGolfer(fakeParts, base, {
        swing: 0,
        hinge: 0,
        stand: 0,
        walk: 0,
        stride: 0,
        look: 0,
        club: id,
        ballDy,
      });
      m.copy(fakeParts.clubHead.mat);
      v.setFromMatrixPosition(m);
      if (v.y < Math.max(0.05, ballDy)) clubsClear = false;
    }
    // Upright standing pose after holing out
    poseGolfer(fakeParts, base, {
      swing: 0,
      hinge: 0,
      stand: 1,
      walk: 0,
      stride: 0,
      look: 0.4,
      club: id,
      ballDy: 0,
    });
    v.setFromMatrixPosition(fakeParts.clubHead.mat);
    if (v.y < 0.05) clubsClear = false;
  }
  check(
    clubsClear && clubWidths.size >= 4,
    'All 5 club heads are distinct and clear the ground at address and finish'
  );

  // Through every move the arms stay on the club, the legs on the hips, and
  // nothing goes into the ground
  const awry = new Set();
  const limbs = [];
  const shoes = [];
  const head = new THREE.Vector3();
  const mover = {
    body: {setMatrixAt() {}},
    head: {setMatrixAt() {}},
    limbs: {setMatrixAt: (i, mat) => (limbs[i] = mat.clone())},
    shoes: {setMatrixAt: (i, mat) => (shoes[i] = mat.clone())},
    clubHead: {setMatrixAt: (_, mat) => head.setFromMatrixPosition(mat)},
  };
  const moves = {
    back: (p, u, putts) => swingBack(p, u, putts),
    down: (p, u, putts) => swingDown(p, 1, u, putts),
    through: (p, u, putts) => swingThrough(p, 1, u, putts),
    soft: (p, u, putts) => swingThrough(p, 0.2, u, putts),
    walk: (p, u) => Object.assign(p, {stand: 1, stride: 1, walk: u * 6.3}),
    stand: (p, u) => Object.assign(p, {stand: u}),
    birdie: (p, u) => react(Object.assign(p, {stand: 1}), u * 4, -1),
    par: (p, u) => react(Object.assign(p, {stand: 1}), u * 4, 0),
    bogey: (p, u) => react(Object.assign(p, {stand: 1}), u * 4, 1),
  };
  const size = new THREE.Vector3();
  for (const {id, putts} of CLUBS) {
    for (const [name, move] of Object.entries(moves)) {
      for (let k = 0; k <= 40; k++) {
        const pose = {...newPose(), club: id};
        move(pose, k / 40, putts);
        poseGolfer(mover, base, pose);
        const long = limbs.map((mat) => size.setFromMatrixScale(mat).z);
        const at = `${id} ${name}`;
        if (![...long, head.y].every(Number.isFinite)) awry.add(`${at}: lost`);
        if (Math.max(long[0], long[1], long[2], long[3]) > 1.42) {
          awry.add(`${at}: leg`);
        }
        if (Math.max(long[6], long[7], long[8], long[9]) > 1.2) {
          awry.add(`${at}: arm`);
        }
        if (head.y < 0.02) awry.add(`${at}: club in the ground`);
        for (const mat of shoes) {
          for (const z of [-0.3, 0.6]) {
            if (v.set(0, -0.245, z).applyMatrix4(mat).y < -0.12) {
              awry.add(`${at}: foot in the ground`);
            }
          }
        }
      }
    }
  }
  check(!awry.size, `The golfer holds together (${[...awry].join(', ')})`);

  // Green contour grid geometry validity & upward winding
  const grid = greenGridGeometry(hole);
  const gPos = grid.attributes.position;
  const gIdx = grid.index;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let upCount = 0;
  for (let i = 0; i < gIdx.count; i += 3) {
    a.fromBufferAttribute(gPos, gIdx.getX(i));
    b.fromBufferAttribute(gPos, gIdx.getX(i + 1));
    c.fromBufferAttribute(gPos, gIdx.getX(i + 2));
    b.sub(a);
    c.sub(a);
    if (b.cross(c).y > 0) upCount++;
  }
  check(
    gPos.count > 100 &&
      upCount === gIdx.count / 3 &&
      grid.attributes.aSlope.array.every(Number.isFinite) &&
      grid.attributes.aMask.array.some((v) => v > 0.5),
    'Green contour grid geometry is valid with upward-facing triangles'
  );

  // No green rough/fairway triangle pokes above any recessed bunker's sand bowl
  let bunkerClip = 0;
  for (const h of world(42).slice(0, 3)) {
    const geo = holeModel(h);
    const pos = geo.attributes.position;
    const col = geo.attributes.color;
    for (let i = 0; i < pos.count; i += 3) {
      // Green grass triangles have higher green channel than red (sand has r > g)
      if (col.getY(i) <= col.getX(i) * 1.02) continue;
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3 + h.x;
      const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3 + h.z;
      if (lieAt(h, cx, cz) !== 'sand') continue;
      const at = toHole(h, cx, cz);
      if (cy > holeHeight(h, at.s, at.c) + 0.05) bunkerClip++;
    }
  }
  check(
    bunkerClip === 0,
    `No green rough triangles clip into sandtraps (${bunkerClip} clipped)`
  );

  // Golf trees stay lean enough not to bloat forest/swamp flight views (#216)
  const treeBudgets = [
    ['leafy', leafyTree(), 100],
    ['pine', pineTree(false), 90],
    ['snowPine', pineTree(true), 130],
    ['palm', palmTree(), 240],
    ['saguaro', saguaro(), 220],
    ['birch', bareBirch(), 160],
  ];
  const treeOk = treeBudgets.every(([, geo, maxTris]) => {
    const triCount =
      (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    return (
      triCount > 0 &&
      triCount <= maxTris &&
      geo.attributes.position.array.every(Number.isFinite) &&
      geo.attributes.normal.array.every(Number.isFinite)
    );
  });
  check(
    treeOk,
    `All 6 golf tree models stay within low-poly triangle budgets (${treeBudgets
      .map(
        ([name, geo]) =>
          `${name}:${(geo.index ? geo.index.count : geo.attributes.position.count) / 3}`
      )
      .join(', ')})`
  );
}

// The island's dirt runway is on the map, in close and from far out
{
  const mid = toWorld(
    (STRIP.from[0] + STRIP.to[0]) / 2,
    (STRIP.from[1] + STRIP.to[1]) / 2
  );
  const redOver = (x, z, upp) => {
    const [r, g] = renderMapRows({
      ...{x0: x - upp / 2, z0: z - upp / 2, upp, simplex},
      ...{width: 1, rowStart: 0, rowEnd: 1},
    });
    return r - g;
  };
  const seen = [2, 12].map((upp) => redOver(mid.x, mid.z, upp));
  const beside = redOver(mid.x + 120, mid.z, 2);
  // So are the greens, the brightest green there is, and the sand by them
  const over = (x, z) =>
    renderMapRows({
      ...{x0: x - 1, z0: z - 1, upp: 2, simplex},
      ...{width: 1, rowStart: 0, rowEnd: 1},
    });
  const holes = ChillFlightLogic.golfCourses().flatMap((c) => c.holes);
  check(
    holes.length > 9 &&
      holes.every((hole) => {
        const green = fromHole(hole, hole.green.s, hole.green.c);
        const [bunker] = hole.bunkers;
        const sand = fromHole(hole, bunker.s, bunker.c);
        const [r, g, b] = over(green.x, green.z);
        const [, , pale] = over(sand.x, sand.z);
        return g > 220 && g - r > 30 && g - b > 90 && pale > 175;
      }),
    `Every hole's green and sand are on the map (${holes.length} holes)`
  );
  check(
    seen.every((d) => d > 25) && beside < 20,
    `The runway is on the map (${seen.join(', ')} redder, ${beside} beside it)`
  );
}

// Tall grass and crops keep off the ground laid for a hole (they grow on the
// land sunk under it, and their tips came through), and grow beside it
{
  const N = 128;
  const span = 218; // (as grass.js has it at mid)
  const mask = new Uint8Array(N * N);
  let on = 0;
  let beside = 0;
  let wrong = 0;
  for (const {holes} of ChillFlightLogic.golfCourses()) {
    for (const hole of holes) {
      const outside = (x, z) => outsideHole(hole, x, z);
      for (let s = 0; s <= hole.length; s += 150) {
        const mid = fromHole(hole, s, middleAt(hole, s) + 110);
        const ox = mid.x - span / 2;
        const oz = mid.z - span / 2;
        mask.fill(255);
        carveGrassShape(mask, N, ox, oz, span, outside, -12);
        for (let j = 0; j < N; j += 5) {
          for (let i = 0; i < N; i += 5) {
            const x = ox + ((i + 0.5) * span) / N;
            const z = oz + ((j + 0.5) * span) / N;
            const out = outside(x, z);
            if (out < -15) {
              on++;
              if (mask[j * N + i] > 0) wrong++;
            } else if (out > 0) {
              beside++;
              if (mask[j * N + i] < 255) wrong++;
            }
          }
        }
      }
    }
  }
  check(
    on > 1000 && beside > 1000 && wrong === 0,
    `Tall grass and crops keep off the holes (${on} places on them, ${beside} beside them, ${wrong} wrong)`
  );
}

if (failed) {
  console.error('Golf tests failed.');
  process.exit(1);
}
console.log('Golf tests passed.');
