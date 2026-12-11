#!/usr/bin/env node
/**
 * scripts/test-balloons.js
 *
 * Checks the balloon pop game (balloon-logic.js): the same seed lays the
 * same balloons on any client, spread over the arena at sensible heights
 * with the gold ones low (planes) or high (buggies); claims settle to the
 * same owner whatever order they arrive in; the second wave comes out only
 * once most of the first is popped; fast passes still pop; and a game sent
 * comes back the same.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {
  BALLOON,
  arenaCentre,
  arenaRadius,
  balloonAt,
  balloonLayout,
  balloonScores,
  balloonStandings,
  formatBalloonTime,
  isNewerBalloons,
  packPopped,
  passesNear,
  pickBalloon,
  readBalloons,
  settlePop,
  waveOut,
} from '../balloon-logic.js';

console.log('Testing balloons...');

let failed = false;
function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  Passed: ${name}`);
  } else {
    failed = true;
    console.log(`FAIL: ${name} ${detail}`);
  }
}

const SEED = 20260101;
ChillFlightLogic.WORLD_SEED = SEED;
simplex.seed(SEED);
const CONSTANTS = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
const groundAt = (x, z) =>
  Math.max(ChillFlightLogic.getElevation(x, z, simplex, CONSTANTS), 40);

// --- LAYOUT ---
{
  const r = arenaRadius(280);
  check('Arena radius scales with speed', arenaRadius(1100) > r);
  check(
    'Arena radius stays in its limits',
    arenaRadius(50) === BALLOON.ARENA_MIN &&
      arenaRadius(5000) === BALLOON.ARENA_MAX
  );
  const c = arenaCentre({x: 0, z: 0, heading: 0}, r);
  check('Arena is ahead of the starter', c.z < 0 && Math.abs(c.x) < 1);
  const game = {seed: 1234, x: 2000, z: 10000, r, kind: 'air'};
  const air = balloonLayout(game, groundAt);
  const total = BALLOON.COUNT * BALLOON.WAVES;
  check('Every wave has its balloons', air.length === total);
  check(
    'The same seed lays the same balloons',
    JSON.stringify(balloonLayout(game, groundAt)) === JSON.stringify(air)
  );
  check(
    'Another seed lays others',
    JSON.stringify(balloonLayout({...game, seed: 99}, groundAt)) !==
      JSON.stringify(air)
  );
  const inside = air.every(
    (b) => Math.hypot(b.x - game.x, b.z - game.z) <= r + 1
  );
  check('Balloons are in the arena', inside);
  const golds = air.filter((b) => b.gold);
  check(
    'Each wave has its gold balloons',
    golds.length === BALLOON.GOLD * BALLOON.WAVES
  );
  const height = (b) => b.y - groundAt(b.x, b.z);
  check(
    'Plain balloons float over the ground',
    air
      .filter((b) => !b.gold)
      .every(
        (b) =>
          height(b) >= BALLOON.AIR_LOW - 1 && height(b) <= BALLOON.AIR_HIGH + 1
      )
  );
  check(
    'Gold balloons skim low',
    golds.every((b) => Math.abs(height(b) - BALLOON.AIR_GOLD) <= 1)
  );
  const plainGround =
    air.filter((b) => !b.gold).reduce((s, b) => s + groundAt(b.x, b.z), 0) /
    (total - golds.length);
  const goldGround =
    golds.reduce((s, b) => s + groundAt(b.x, b.z), 0) / golds.length;
  check(
    'Gold balloons sit over lower ground than the rest',
    goldGround <= plainGround,
    `${goldGround} vs ${plainGround}`
  );
  let closest = Infinity;
  for (const a of air) {
    for (const b of air) {
      if (a !== b && a.wave === b.wave && !a.gold && !b.gold) {
        closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
  }
  check('Balloons spread out', closest > r * 0.05, `closest ${closest}`);
  const road = balloonLayout({...game, kind: 'road'}, groundAt);
  check(
    "A buggy's balloons hang low enough to drive into",
    road.every(
      (b) =>
        Math.abs(height(b) - (b.gold ? BALLOON.ROAD_GOLD : BALLOON.ROAD)) <= 1
    )
  );
  const a = balloonAt(air[0], 0);
  const b = balloonAt(air[0], 40000);
  check(
    'Balloons bob gently',
    Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <
      2 * (BALLOON.BOB + BALLOON.SWAY) &&
      Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 0
  );
}

// --- CLAIMS ---
{
  const claims = [
    [3, 'b', 1200],
    [3, 'a', 1500],
    [3, 'c', 1200],
    [4, 'a', 900],
  ];
  const one = {};
  for (const c of claims) settlePop(one, ...c);
  const two = {};
  for (const c of [...claims].reverse()) settlePop(two, ...c);
  check(
    'Claims settle the same whatever order',
    JSON.stringify(one) === JSON.stringify(two)
  );
  check('The earliest claim wins, ties to the lower id', one[3].by === 'b');
  check(
    'A bad claim is ignored',
    !settlePop(one, -1, 'a', 0) && !settlePop(one, 2, '', 0)
  );
  const balloons = [
    {gold: false},
    {gold: false},
    {gold: false},
    {gold: true},
    {gold: false},
  ];
  const scores = balloonScores(balloons, one);
  check('Gold counts more', scores.b === BALLOON.GOLD_POINTS && scores.a === 1);
  const st = balloonStandings({a: 3, b: 5, c: 3});
  check('Standings by points, then id', st.map((s) => s.id).join() === 'b,a,c');
}

// --- WAVES ---
{
  const balloons = [];
  for (let w = 0; w < BALLOON.WAVES; w++) {
    for (let k = 0; k < BALLOON.COUNT; k++)
      balloons.push({i: balloons.length, wave: w, gold: false});
  }
  const popped = {};
  check('The first wave is out', waveOut(balloons, popped, 0));
  check('The second is not yet', !waveOut(balloons, popped, 1));
  for (let i = 0; i < BALLOON.WAVE_AFTER; i++) settlePop(popped, i, 'a', i);
  check(
    'The second comes once most of the first is popped',
    waveOut(balloons, popped, 1)
  );
}

// --- POPPING ---
{
  const p = {x: 0, y: 100, z: 0};
  check(
    'A fast pass through a balloon pops it',
    passesNear({x: -500, y: 100, z: 10}, {x: 500, y: 100, z: 10}, p, 30)
  );
  check(
    'A pass wide of it does not',
    !passesNear({x: -500, y: 100, z: 60}, {x: 500, y: 100, z: 60}, p, 30)
  );
  check('Standing still in one pops it', passesNear(p, p, p, 30));
}

// --- BOTS ---
{
  const balloons = [
    {i: 0, x: 0, y: 100, z: -500, wave: 0, gold: false},
    {i: 1, x: 0, y: 100, z: 500, wave: 0, gold: false},
    {i: 2, x: 0, y: 100, z: -700, wave: 0, gold: true},
  ];
  const bot = {x: 0, y: 100, z: 0, heading: 0};
  const out = () => true;
  check(
    'A bot goes for gold just past a plain one',
    pickBalloon(bot, balloons, {}, out)?.i === 2
  );
  check(
    'A bot skips popped balloons',
    pickBalloon(bot, balloons, {2: {by: 'a', at: 0}}, out)?.i === 0
  );
  check(
    'A bot with nothing left has nothing to chase',
    pickBalloon(bot, balloons, {0: {}, 1: {}, 2: {}}, out) === null
  );
}

// --- MESSAGES ---
{
  const popped = {};
  settlePop(popped, 4, 'x~1', 100);
  settlePop(popped, 7, 'y', 200);
  const msg = {
    n: 3,
    by: 'x',
    plane: 'biplane',
    seed: 55,
    x: 1,
    z: 2,
    r: 1500,
    go: 3000,
    pp: packPopped(popped),
  };
  const read = readBalloons(JSON.parse(JSON.stringify(msg)));
  check(
    'A game sent comes back the same',
    read &&
      read.seed === 55 &&
      read.popped[4].by === 'x~1' &&
      read.popped[7].by === 'y'
  );
  check('A broken game is ignored', readBalloons({n: 1, by: 'x'}) === null);
  const end = readBalloons({n: 4, by: 'x', end: true, results: {x: 5, y: -1}});
  check(
    'An end keeps good results',
    end.results.x === 5 && !('y' in end.results)
  );
  check('A newer game wins', isNewerBalloons({n: 4, by: 'z'}, {n: 3, by: 'a'}));
  check(
    'Time reads m:ss',
    formatBalloonTime(65000) === '1:05' && formatBalloonTime(-5) === '0:00'
  );
}

if (failed) {
  console.log('Balloon tests failed');
  process.exit(1);
}
console.log('All balloon tests passed');
