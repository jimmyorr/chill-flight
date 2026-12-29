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
  alongPath,
  easeSlot,
  ownBalloonShown,
  bumpSteals,
  trailDistance,
  trailOf,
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
      if (a !== b && a.wave === b.wave) {
        closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
  }
  check('Balloons spread out', closest > r * 0.05, `closest ${closest}`);
  // Gold balloons stay spaced apart across multiple deterministic seeds
  let goldViolations = 0;
  let goldCountOk = true;
  const minGap = r * BALLOON.SPACING;
  for (let s = 1; s <= 25; s++) {
    const lay = balloonLayout({...game, seed: s}, groundAt);
    const gs = lay.filter((b) => b.gold);
    if (gs.length !== BALLOON.GOLD * BALLOON.WAVES) goldCountOk = false;
    for (let i = 0; i < gs.length; i++) {
      for (let j = i + 1; j < gs.length; j++) {
        if (gs[i].wave !== gs[j].wave) continue;
        // Rounded integer coords can trim up to ~1.5 units from minGap
        if (Math.hypot(gs[i].x - gs[j].x, gs[i].z - gs[j].z) < minGap - 2) {
          goldViolations++;
        }
      }
    }
  }
  check(
    'Gold balloons keep their spacing across seeds',
    goldCountOk && goldViolations === 0,
    `violations ${goldViolations}`
  );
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
    !settlePop(one, -1, 'a', 0) &&
      !settlePop(one, 2, '', 0) &&
      !settlePop(one, 5, 'a', NaN) &&
      !settlePop(one, 5, 'a', -Infinity)
  );
  // Fractional timestamps rounding to the same integer settle identically in either order
  const fracA = {};
  settlePop(fracA, 0, 'b', 100.4);
  settlePop(fracA, 0, 'a', 100.2);
  const fracB = {};
  settlePop(fracB, 0, 'a', 100.2);
  settlePop(fracB, 0, 'b', 100.4);
  check(
    'Fractional timestamps rounding to the same ms are order-independent',
    fracA[0].by === 'a' &&
      fracB[0].by === 'a' &&
      fracA[0].at === 100 &&
      fracB[0].at === 100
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

// --- STEALS AND TRAILS ---
{
  const popped = {};
  settlePop(popped, 5, 'a', 1000, 1);
  // Two thieves at once: the earlier wins; a stale steal loses to a newer one
  const claims = [
    [5, 'b', 4000, 2],
    [5, 'c', 3900, 2],
    [5, 'a', 6000, 3],
  ];
  const one = {...popped};
  for (const c of claims) settlePop(one, ...c);
  const two = {...popped};
  for (const c of [...claims].reverse()) settlePop(two, ...c);
  check(
    'Steals settle the same whatever order',
    JSON.stringify(one) === JSON.stringify(two)
  );
  check(
    'The latest steal holds the balloon',
    one[5].by === 'a' && one[5].v === 3
  );
  check('A first take cannot undo a steal', !settlePop(one, 5, 'z', 0, 1));
  const t = {};
  settlePop(t, 1, 'a', 500);
  settlePop(t, 2, 'b', 600);
  settlePop(t, 3, 'a', 300);
  settlePop(t, 4, 'a', 900);
  check('A trail runs oldest first', trailOf(t, 'a').join() === '3,1,4');
  const path = [
    {x: 0, y: 0, z: 0},
    {x: 0, y: 0, z: 10},
    {x: 0, y: 0, z: 30},
  ];
  const p = alongPath(path, 20, path[0]);
  check('A trail hangs along the path flown', p.z === 20 && p.x === 0);
  check(
    'Past the end of the path, the last point',
    alongPath(path, 99, path[0]).z === 30
  );
  // Flying on at an even speed, a trailing balloon moves evenly too, though
  // the path only gains a point every 8 m
  {
    const flown = [{x: 0, y: 0, z: 0}];
    let last = null;
    let worst = 0;
    for (let z = -2.5; z > -400; z -= 2.5) {
      const now = {x: 0, y: 0, z};
      if (flown[0].z - z >= 8) flown.unshift(now);
      const at = alongPath(flown, 24, now);
      if (last !== null && z < -40) {
        worst = Math.max(worst, Math.abs(last - at.z - 2.5));
      }
      last = at.z;
    }
    check('A trail follows smoothly, with no jumps', worst < 1e-6);
  }
  check(
    'A balloon moves up the line, rather than jumping',
    easeSlot(3, 2, 1 / 60) > 2.9 && easeSlot(3, 2, 2) < 2.01
  );
  check(
    'Your own shrink away by the camera, and show in full by the plane',
    ownBalloonShown(5, 50) === 0 && ownBalloonShown(45, 50) === 1
  );
  check(
    'Trail balloons hang further back in turn',
    trailDistance(1) > trailDistance(0)
  );
  const chaser = {x: 0, z: 100, vx: 0, vz: -50};
  const leader = {x: 0, z: 0, vx: 0, vz: -50};
  check('Bumping in from behind steals', bumpSteals(chaser, leader));
  check('Being bumped from behind does not', !bumpSteals(leader, chaser));
  const head = {x: 0, z: 0, vx: 0, vz: 50};
  check(
    'Head on, neither steals',
    !bumpSteals(head, leader) && !bumpSteals(leader, head)
  );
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
    "A bot goes after a rival's trail when it's closer",
    pickBalloon(bot, balloons, {0: {}, 1: {}, 2: {}}, out, 0, null, [
      {i: 1, x: 0, y: 100, z: -80, gold: false},
    ])?.i === 1
  );
  check(
    'A bot with nothing left has nothing to chase',
    pickBalloon(bot, balloons, {0: {}, 1: {}, 2: {}}, out) === null
  );
  // Bot directly above or directly below a balloon (dx === 0, dz === 0, b.y !== bot.y)
  const above = pickBalloon(
    {x: 100, y: 250, z: 100, heading: 0},
    [{i: 9, x: 100, y: 100, z: 100, wave: 0, gold: false}],
    {},
    out
  );
  const below = pickBalloon(
    {x: 100, y: 50, z: 100, heading: 0},
    [{i: 10, x: 100, y: 200, z: 100, wave: 0, gold: false}],
    {},
    out
  );
  check(
    'A bot directly above or below a balloon still picks it',
    above?.i === 9 && below?.i === 10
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
      read.popped[4].at === Infinity &&
      read.popped[7].by === 'y' &&
      read.popped[7].at === Infinity
  );
  // Mid-round hello claims (Infinity) must not overwrite finite claims,
  // late finite claims beat hello claims, and conflicting hello claims tie-break by id
  const live = {};
  settlePop(live, 4, 'peerB', 10000);
  const helloMerge = settlePop(live, 4, read.popped[4].by, read.popped[4].at);
  check(
    'A hello claim does not overwrite an existing finite pop claim',
    !helloMerge && live[4].by === 'peerB' && live[4].at === 10000
  );
  const late = {};
  settlePop(late, 7, 'peerA', Infinity);
  const realWins = settlePop(late, 7, 'peerZ', 25000);
  check(
    'A real finite pop claim beats a timestamp-less hello claim',
    realWins && late[7].by === 'peerZ' && late[7].at === 25000
  );
  const tie1 = {};
  settlePop(tie1, 8, 'peerB', Infinity);
  settlePop(tie1, 8, 'peerA', Infinity);
  const tie2 = {};
  settlePop(tie2, 8, 'peerA', Infinity);
  settlePop(tie2, 8, 'peerB', Infinity);
  check(
    'Conflicting hello claims tie-break deterministically by lower id',
    tie1[8].by === 'peerA' && tie2[8].by === 'peerA'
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
