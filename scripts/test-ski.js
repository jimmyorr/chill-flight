#!/usr/bin/env node
/**
 * scripts/test-ski.js
 *
 * Sends scripted skiers (ski-logic.js) down the great peaks on several days'
 * worlds, over flat faces like the ones drawn, with the run's jumps on them: whether you steer or not you
 * get to the bottom in a sensible time without falling, turning across the
 * hill slows you and a tuck speeds you up, letting go brings you back to the
 * run, a tumble ends with you up and going again, the jumps give some air and
 * land softly, and the way through the trees is clear. Also poses the skier
 * (ski-models.js) every which way.
 */
import * as THREE from 'three';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {
  backcountryCairnModel,
  backcountryHutModel,
  forkSignModel,
  forkSignPieces,
  skierModel,
} from '../cable-models.js';
import {GLADE, gladeTrees, runAt} from '../cable-logic.js';
import {branchTrees, whichBranch} from '../branch-logic.js';
import {
  nearWays,
  onRound,
  roundTrees,
  runLamps,
  wayRoundAt,
  whichRun,
} from '../round-logic.js';
import {drawWays, keepLine, waysDown} from '../ski-map.js';
import {moveSkier, newcomer} from '../ski-crowd.js';
import {JUMP, backcountryLandmarks, jumpsAt, jumpsOn} from '../ski-jumps.js';
import {
  SKI,
  courseOf,
  glance,
  newSkier,
  newSnag,
  stepSkier,
  stepSnag,
  tumble,
} from '../ski-logic.js';
import {
  limbColor,
  poseSkier,
  skierParts,
  skierPose,
  skierOutfit,
} from '../ski-models.js';
import {newScarf, stepScarf} from '../scarf.js';
import {
  WRECK,
  bendPole,
  catchPassing,
  hitsSign,
  newBendy,
  shove,
  stepBendy,
  stepPiece,
} from '../ski-wreck-logic.js';

let failed = false;
function check(ok, what) {
  console.log(`  ${ok ? 'Passed' : 'FAILED'}: ${what}`);
  if (!ok) failed = true;
}

const CONSTANTS = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
const FACE = 50; // units: Mid's, terrain-chunks.js
let heights = new Map();
function corner(i, j) {
  const key = `${i},${j}`;
  let h = heights.get(key);
  if (h === undefined) {
    h = ChillFlightLogic.getElevation(i * FACE, j * FACE, simplex, CONSTANTS);
    heights.set(key, h);
  }
  return h;
}
// The run's jumps (ski-jumps.js), on top
let snow = () => 0;
const ground = (x, z) => land(x, z) + snow(x, z);
// As drawnGroundHeight does
function land(x, z) {
  const i = Math.floor(x / FACE);
  const j = Math.floor(z / FACE);
  const u = x / FACE - i;
  const v = z / FACE - j;
  const b = corner(i, j + 1);
  const d = corner(i + 1, j);
  if (u + v <= 1) {
    const a = corner(i, j);
    return a + (d - a) * u + (b - a) * v;
  }
  const c = corner(i + 1, j + 1);
  return c + (b - c) * (1 - u) + (d - c) * (1 - v);
}

// (`past`: how far to the left to be, for the trees to count)
function ski(course, how, trees, past = GLADE.IN, most = 150) {
  const s = newSkier(course, ground);
  let t = 0;
  let falls = 0;
  let under = 0;
  let jumps = 0;
  let top = 0;
  let finite = true;
  let air = 0;
  let landed = 0;
  let near = Infinity;
  let wood = 0;
  let maxOff = 0;
  while (!s.done && t < most) {
    const was = s.air;
    stepSkier(s, 1 / 60, how(t, s), course, ground);
    t += 1 / 60;
    air = Math.max(air, s.air);
    landed = Math.max(landed, s.landed);
    maxOff = Math.max(maxOff, Math.abs(s.off));
    if (trees && s.off > past) {
      wood += 1 / 60;
      for (const p of trees) {
        near = Math.min(near, Math.hypot(p.x - s.x, p.z - s.z));
      }
    }
    if (s.fell) falls++;
    if (s.air && !was) jumps++;
    top = Math.max(top, s.speed);
    under = Math.max(under, ground(s.x, s.z) - s.y);
    finite &&= Number.isFinite(s.x + s.y + s.z + s.yaw + s.lean + s.bend);
  }
  let stop = 0;
  while (s.speed > 0.1 && stop < 10) {
    stepSkier(s, 1 / 60, {}, course, ground);
    stop += 1 / 60;
  }
  return {
    t,
    falls,
    under,
    jumps,
    top,
    finite,
    stop,
    air,
    landed,
    near,
    wood,
    maxOff,
    endY: s.y,
    done: s.done,
  };
}

const nearest = (some, others) =>
  Math.min(
    ...some.flatMap((a) => others.map((b) => Math.hypot(a.x - b.x, a.z - b.z)))
  );

console.log('Testing skiing...');
const SEEDS = [20261225, 42, 7, 20270115, 20270301];
const branches = [];
const maps = [];
const traps = {helped: [], alone: []}; // (seconds to get out)
const all = [];
const crowd = {under: 0, over: 0, turn: 0, tip: 0, side: 0, near: Infinity};
const rounds = []; // (the run round each mountain)
for (const [seed, which] of SEEDS.flatMap((s) =>
  [0, 1, 2].map((w) => [s, w])
)) {
  if (!which) {
    ChillFlightLogic.WORLD_SEED = seed;
    simplex.seed(seed);
    heights = new Map();
  }
  // (straight down, where there's a run round the mountain too)
  const line = ChillFlightLogic.cableLines()[which];
  const course = courseOf({...line, round: null});
  const jumps = jumpsOn(line, seed, land);
  const resortJumps = jumps.filter((j) => !j.natural);
  const naturalDrifts = jumps.filter((j) => j.natural);
  const landmarks = backcountryLandmarks(line, seed, land, jumps);
  snow = (x, z) => jumpsAt(line, jumps, x, z);
  const free = ski(course, () => ({}), gladeTrees(line), -Infinity);
  const tucked = ski(course, () => ({tuck: 1}));
  const turning = ski(course, (t) => ({steer: Math.sin(t * 1.9) * 0.6}));
  const hard = ski(course, (t) => ({
    // (it may go round in a hollow, till they let go)
    steer: t > 90 ? 0 : Math.sin(t * 3) > 0 ? 1 : -1,
  }));
  // From one jump to the next
  const overJumps = (tuck) =>
    ski(course, (t, s) => {
      const down = course.length - s.left;
      const jump = resortJumps.find((j) => j.down > down);
      if (!jump) return {tuck};
      const ahead = Math.max(25, jump.down - JUMP.LONG - down);
      const steer = Math.atan2(jump.off - s.off, ahead) * 1.1;
      return {tuck, steer: Math.max(-0.7, Math.min(0.7, steer))};
    });
  // Over into the trees, and then with no hands
  const {glade} = line;
  const wood = ski(
    course,
    (t, s) => {
      const down = course.length - s.left;
      const go = glade && down > glade.from - 70 && down < glade.to - 200;
      return {steer: go && s.off < GLADE.IN + 6 ? 0.55 : 0};
    },
    // (none stand on a branch that crosses it)
    gladeTrees(line).filter(({x, z}) => !onRound(line, x, z, 34))
  );
  const lamps = runLamps(line);
  const fromLamp = nearest(
    lamps,
    gladeTrees(line).filter(({x, z}) => !onRound(line, x, z, 34))
  );
  const towerFromLamp = nearest(
    lamps,
    line.rope
      .filter((at) => at.height)
      .map(({s}) => ({x: line.x0 + line.dx * s, z: line.z0 + line.dz * s}))
  );
  const jumping = overJumps(0);
  const flying = overJumps(1);
  if (line.round) {
    const course = courseOf(line);
    // Which way you've gone round the mountain by, as seen from its top
    const {X, Z} = ChillFlightLogic.worldPeaks()[which];
    const far = {angle: 0};
    const look = (steer) => (t, s) => {
      const x = s.x - X;
      const z = s.z - Z;
      const a = Math.atan2(
        z * line.dx - x * line.dz,
        -x * line.dx - z * line.dz
      );
      far.angle = Math.max(far.angle, a);
      return steer(t, s);
    };
    const takeLeft = (t) => (t > 1.5 && t < 4.5 ? 0.55 : 0);
    rounds.push({
      free: ski(
        course,
        look((t) => ({steer: takeLeft(t)})),
        roundTrees(line),
        -Infinity
      ),
      angle: far.angle,
      tucked: ski(course, (t) => ({steer: takeLeft(t), tuck: 1})),
      turning: ski(course, (t) => ({
        steer: t > 8 ? Math.sin(t * 1.9) * 0.6 : takeLeft(t),
      })),
      hard: ski(
        course,
        (t) => ({steer: t > 6 ? (Math.sin(t * 3) > 0 ? 1 : -1) : takeLeft(t)}),
        null,
        0,
        400
      ),
      // Staying neutral or keeping slightly right takes you straight down
      straight: ski(course, () => ({})),
      right: ski(course, (t) => ({steer: t > 1.5 && t < 3.5 ? -0.35 : 0})),
      // Cut right off the upper green switchback to shortcut down the bowl
      shortcut: ski(
        course,
        (t) => ({
          steer: t > 1.5 && t < 4.5 ? 0.55 : t > 11 && t < 16 ? -0.82 : 0,
        }),
        null,
        0,
        200
      ),
      // Skip the groomed paths entirely and freeride out across the mountain face
      freeride: ski(
        course,
        (t) => ({
          steer: t < 11 ? -0.78 : Math.sin(t * 1.1) * 0.3,
        }),
        null,
        0,
        240
      ),
      lamps: nearest(
        runLamps(line),
        line.rope
          .filter((at) => at.height)
          .map(({s}) => ({x: line.x0 + line.dx * s, z: line.z0 + line.dz * s}))
      ),
    });
  }
  // The trail map, with your line round the mountain on it
  if (line.round) {
    const ways = waysDown(line);
    const mine = [];
    ski(courseOf(line), (t, s) => {
      keepLine(mine, s.x, s.z);
      return {steer: t > 1.5 && t < 4.5 ? 0.55 : 0};
    });
    maps.push({
      ways: ways.length === 2 + line.branches.length && mine.length > 100,
      svg: drawWays(line, ways, [mine], mine, 132, 176),
    });
  }
  // Down each branch: held to its run up to the parting, then turned off it
  for (const branch of line.branches) {
    const course = courseOf(line);
    let on = 0;
    let slowest = Infinity;
    const at = {};
    const run = ski(
      course,
      (t, s) => {
        if (whichBranch(line, s.x, s.z, Math.abs(s.off) + 7, at) === branch) {
          on = Math.max(on, at.down);
          if (at.down > 100 && at.down < branch.length - 100) {
            slowest = Math.min(slowest, s.speed);
          }
          // (as you'd keep to its middle)
          return {steer: Math.max(-0.7, Math.min(0.7, -at.off / 60))};
        }
        const round = branch.from === 'round';
        if (round && t > 1.5 && t < 4.5) return {steer: 0.55};
        const gone = round
          ? whichRun(line, s.x, s.z, at).round && at.down
          : whichRun(line, s.x, s.z, at).down;
        const turning = gone > branch.leave + 20 && gone < branch.leave + 260;
        return turning ? {steer: branch.side * 0.9} : {};
      },
      branchTrees(line),
      -Infinity
    );
    branches.push({
      ...{name: line.name, kind: branch.kind, run, slowest},
      share: on / branch.length,
      cut: branch.cost,
    });
  }
  // Shut in by trees all round: held there, but for the way out through them
  for (const helped of [false, true]) {
    const s = newSkier(course, ground);
    for (let i = 0; i < 300; i++) stepSkier(s, 1 / 60, {}, course, ground);
    const {x, z} = s;
    const ring = Array.from({length: 8}, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return {x: x + Math.sin(a) * 13, z: z + Math.cos(a) * 13};
    });
    const snag = newSnag();
    let out = Infinity;
    for (let t = 0; t < 8 && out > 8; t += 1 / 60) {
      stepSkier(s, 1 / 60, {}, course, ground);
      let touching = false;
      for (const at of ring) {
        if (Math.hypot(s.x - at.x, s.z - at.z) > 6) continue;
        touching = true;
        if (!snag.loose) glance(s, at.x, at.z, 6);
      }
      if (helped) stepSnag(snag, s, touching, 1 / 60);
      if (Math.hypot(s.x - x, s.z - z) > 24) out = t;
    }
    traps[helped ? 'helped' : 'alone'].push(out);
  }
  // Another skier, going over a jump, with you coming up behind and past
  for (const round of line.round ? [false, true] : [false]) {
    const off = jumps[0]?.off ?? 0;
    const p = newcomer({
      ...{round, down: 60, speed: 28, off, swing: 9, wave: 90, phase: 0},
    });
    const you = {x: 0, z: 0};
    const DT = 1 / 60;
    let was = null;
    for (let t = 0; t < 45; t += DT) {
      const lead = Math.max(5, p.down + ((t % 9) - 6) * 14);
      (round ? wayRoundAt : runAt)(line, lead, off, you);
      const {yaw, pitch, y, down, x, z, sideways} = moveSkier(
        ...[line, p, DT, ground, you]
      );
      const now = {yaw, pitch, y, down, x, z, sideways};
      crowd.under = Math.max(crowd.under, ground(x, z) - y);
      crowd.over = Math.max(crowd.over, y - ground(x, z));
      if (was && down > was.down && down > 200) {
        const turned = Math.abs(yaw - was.yaw);
        crowd.turn = Math.max(
          crowd.turn,
          Math.min(turned, Math.PI * 2 - turned) / DT
        );
        crowd.tip = Math.max(crowd.tip, Math.abs(pitch - was.pitch) / DT);
        crowd.side = Math.max(crowd.side, Math.abs(sideways));
      }
      const far = Math.hypot(x - you.x, z - you.z);
      if (was && down > 200 && far < 60) crowd.near = Math.min(crowd.near, far);
      was = now;
    }
  }
  all.push({
    wild: line.wild,
    ...{course, free, tucked, turning, hard},
    ...{
      glade,
      jumps: resortJumps,
      drifts: naturalDrifts,
      landmarks,
      jumping,
      flying,
      wood,
    },
    ...{fromLamp, towerFromLamp},
  });
}
const told = branches
  .map((b) => `${b.name} ${b.kind} ${b.run.t | 0} s, ${b.share.toFixed(2)}`)
  .join('; ');
check(
  branches.every((b) => b.run.done && b.run.finite && !b.run.falls),
  `every branch can be skied to the bottom without a fall: ${told}`
);
check(
  branches.every((b) => b.share > 0.85),
  'turning off at the parting keeps you on the branch to its end'
);
check(
  branches.every((b) => b.slowest > 14),
  `and it never leaves you standing: ${branches.map((b) => b.slowest | 0)}`
);
check(
  traps.helped.every((t) => t < 4) && traps.alone.some((t) => t > 8),
  `trees never hold you for long (${Math.max(...traps.helped).toFixed(1)} s at most, and ${traps.alone.filter((t) => t > 8).length} of ${traps.alone.length} times for good without help)`
);
check(
  maps.every(
    (m) =>
      m.ways &&
      m.svg
        .match(/-?[\d.]+,-?[\d.]+/g)
        .map((p) => p.split(',').map(Number))
        .every(([x, y]) => x > -40 && x < 172 && y > -20 && y < 196)
  ),
  'the trail map has every way down and your line, all on its paper'
);
check(
  branches.every((b) => b.run.near > 3),
  `the way between its trees is clear: ${branches.map((b) => b.run.near.toFixed(1))}`
);
const every = (fn) => all.every(fn);
check(
  every((w) =>
    [w.free, w.tucked, w.turning, w.hard].every((r) => r.done && r.finite)
  ),
  'every skier gets to the bottom'
);
check(
  every((w) => !w.free.falls && !w.tucked.falls && !w.turning.falls),
  'nobody falls without hitting something'
);
check(
  every(({free, tucked, turning, hard}) =>
    [free, tucked, turning, hard].every((r) => r.under < 0.01)
  ),
  'nobody goes under the snow'
);
check(
  every((w) => w.tucked.t < w.free.t - 4 && w.free.t < w.turning.t - 2),
  `a tuck is quicker than standing, which is quicker than turning: ${all
    .map((w) => [w.tucked, w.free, w.turning].map((r) => r.t | 0).join(', '))
    .join('; ')} s`
);
check(
  every((w) => w.free.top < 80 && w.tucked.top < 105),
  'and neither runs away with you'
);
check(
  every((w) => [w.free, w.tucked, w.turning].every((r) => r.stop < 4)),
  'they pull up past the finish'
);
check(
  every(
    (w) =>
      (w.wild && !w.jumps.length) ||
      (w.jumps.length >= 3 && w.jumping.air > 0.5)
  ),
  `the jumps give some air: ${all.map((w) => w.jumping.air.toFixed(1)).join(', ')} s, ${all
    .map((w) => w.flying.air.toFixed(1))
    .join(', ')} tucked`
);
check(
  every(
    (w) =>
      w.drifts.length >= 3 && w.drifts.every((d) => d.natural && d.high >= 6.5)
  ),
  `natural backcountry snow drifts sit on every mountain (${all
    .map((w) => w.drifts.length)
    .join(', ')})`
);
check(
  every(
    (w) =>
      w.landmarks.huts.length >= 1 &&
      w.landmarks.cairns.length >= 2 &&
      [...w.landmarks.huts, ...w.landmarks.cairns].every(
        (p) =>
          Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.yaw)
      )
  ),
  `backcountry warming huts (${all
    .map((w) => w.landmarks.huts.length)
    .join(',')}) and trail cairns (${all
    .map((w) => w.landmarks.cairns.length)
    .join(',')}) sit on every mountain`
);
check(
  every((w) => !w.jumping.falls && !w.flying.falls),
  'and nobody falls landing them'
);
check(
  every((w) => w.fromLamp > 5 && w.towerFromLamp > 12),
  'the lamps stand clear of the trees and towers'
);
check(
  all.filter((w) => w.glade).length > all.length / 2 &&
    every((w) => !w.glade || (w.wood.wood > 5 && w.wood.near > 4)),
  `the way through the trees is clear, by ${all
    .map((w) => w.wood.near.toFixed(0))
    .join(', ')} units`
);
check(
  all.filter((w) => w.wild).length === SEEDS.length &&
    every((w) => !w.wild || w.free.near > 7),
  `on the wild mountain, no trees stand in the middle of the run (${all
    .filter((w) => w.wild)
    .map((w) => w.free.near.toFixed(0))
    .join(', ')} units off)`
);
check(
  crowd.turn < 4 && crowd.tip < 5 && crowd.side < 35,
  `the others never jerk about: they turn ${crowd.turn.toFixed(1)}, tip ${crowd.tip.toFixed(1)} radians/s and step aside at ${crowd.side | 0} units/s, at most`
);
check(
  crowd.under < 0.01 && crowd.over < 12,
  `they keep to the snow, but for a hop (${crowd.over.toFixed(1)} up)`
);
check(crowd.near > 6, `and out of your way (${crowd.near.toFixed(0)} units)`);
check(
  rounds.length === all.length &&
    rounds.every((r) =>
      [r.free, r.tucked, r.turning, r.hard, r.straight, r.right].every(
        (s) => s.done && s.finite && s.under < 0.01
      )
    ),
  'there is a run round every mountain, and every skier gets down it'
);
check(
  rounds.every(
    (r) =>
      ![r.free, r.tucked, r.turning, r.straight, r.right].some((s) => s.falls)
  ),
  'nobody falls on it either'
);
check(
  rounds.every((r) => r.free.near > 7),
  `no trees stand in the middle of it (${rounds.map((r) => r.free.near | 0).join(', ')} units off)`
);
check(
  rounds.every((r) => r.angle > 1),
  `it goes ${rounds.map((r) => ((r.angle * 180) / Math.PI) | 0).join(', ')} degrees round the mountain`
);
check(
  rounds.every((r) => r.free.t > 60 && r.free.t < 140 && r.tucked.t < r.free.t),
  `and takes ${rounds.map((r) => [r.free.t | 0, r.tucked.t | 0, r.turning.t | 0].join(', ')).join('; ')} s`
);
check(
  rounds.every(
    (r) => r.straight.t < r.free.t * 0.7 && r.right.t < r.free.t * 0.7
  ),
  `keeping straight or right takes you down the ridge instead, in ${rounds.map((r) => r.straight.t | 0).join(', ')} s`
);
check(
  rounds.every(
    (r) =>
      r.shortcut.done &&
      r.shortcut.finite &&
      r.shortcut.under < 0.01 &&
      !r.shortcut.falls &&
      r.shortcut.maxOff > 65 &&
      r.shortcut.t < r.free.t * 0.85
  ),
  `cutting off the green run shortcuts down the mountain (${rounds.map((r) => r.shortcut.t | 0).join(', ')} s)`
);
check(
  rounds.every(
    (r) =>
      r.freeride.done &&
      r.freeride.finite &&
      r.freeride.under < 0.01 &&
      !r.freeride.falls &&
      r.freeride.maxOff > 100 &&
      r.freeride.endY > 42
  ),
  `freeriding off-piste finishes cleanly above water (${rounds.map((r) => `${r.freeride.maxOff | 0}u/${r.freeride.t | 0}s`).join(', ')})`
);
{
  const {course} = all.at(-3); // (the Great Peak)
  // Held side on to slow down, then carve off-piste and let go
  const s = newSkier(course, ground);
  for (let i = 0; i < 180; i++) stepSkier(s, 1 / 60, {}, course, ground);
  const fast = s.speed;
  for (let i = 0; i < 300; i++) {
    stepSkier(s, 1 / 60, {steer: 1}, course, ground);
  }
  check(s.off > 20, 'steering left goes left');
  check(
    s.speed < fast * 0.6,
    `side on slows you (${fast | 0}, ${s.speed | 0})`
  );
  // Dedicated brake (pull down / ArrowDown) checks speed cleanly
  const brk = newSkier(course, ground);
  for (let i = 0; i < 180; i++) stepSkier(brk, 1 / 60, {}, course, ground);
  const preBrake = brk.speed;
  for (let i = 0; i < 120; i++) {
    stepSkier(brk, 1 / 60, {brake: 1}, course, ground);
  }
  check(
    brk.speed < preBrake * 0.55 && brk.skid > 0.25,
    `braking checks speed cleanly (${preBrake | 0} -> ${brk.speed | 0})`
  );
  // Carve cleanly off the groomed run into backcountry powder, then let go
  const free = newSkier(course, ground);
  for (let i = 0; i < 420; i++) {
    stepSkier(free, 1 / 60, {steer: 0.7}, course, ground);
  }
  const offStart = Math.abs(free.off);
  const yBefore = free.y;
  for (let i = 0; i < 360; i++) stepSkier(free, 1 / 60, {}, course, ground);
  const yawDiff = Math.abs(
    Math.atan2(Math.sin(free.yaw - free.way), Math.cos(free.yaw - free.way))
  );
  check(
    offStart > 70 && Math.abs(free.off) > 60 && free.y < yBefore - 40,
    `leaving the trail rides the natural fall line off-piste (${offStart | 0} -> ${Math.abs(free.off) | 0}u)`
  );
  check(yawDiff < 0.08, 'and faces down the slope');
  tumble(s);
  check(s.fallen > 0 && s.fell, 'a tumble');
  for (let t = 0; t < SKI.TUMBLE + 1.5; t += 1 / 60) {
    stepSkier(s, 1 / 60, {}, course, ground);
  }
  check(s.fallen === 0 && s.speed > 12, 'and up and going again');
  // The same whatever the frame rate, near enough
  const at = [30, 120].map((fps) => {
    const k = newSkier(course, ground);
    for (let i = 0; i < fps * 6; i++) {
      stepSkier(k, 1 / fps, {steer: 0.5}, course, ground);
    }
    return k;
  });
  const apart = Math.hypot(at[0].x - at[1].x, at[0].z - at[1].z);
  check(apart < 3, `the same at 30 and 120 fps (${apart.toFixed(2)} apart)`);
}
{
  const mesh = (geo, n) =>
    new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), n);
  const parts = Object.fromEntries(
    Object.entries(skierParts()).map(([k, [geo, n]]) => [k, mesh(geo, n)])
  );
  let ok = true;
  let tall = 0;
  const m = new THREE.Matrix4();
  for (const lean of [-1.1, 0, 0.6]) {
    for (const crouch of [0, 0.5, 1]) {
      for (const tuck of [0, 1]) {
        for (const spread of [0, 1]) {
          for (const air of [0, 1]) {
            for (const brake of [0, 1]) {
              poseSkier(parts, new THREE.Matrix4(), {
                lean,
                crouch,
                tuck,
                spread,
                steer: Math.sign(lean),
                sway: 1,
                air,
                brake,
              });
              for (const part of Object.values(parts)) {
                ok &&= part.instanceMatrix.array.every(Number.isFinite);
              }
              parts.head.getMatrixAt(0, m);
              tall = Math.max(tall, m.elements[13]);
              ok &&= m.elements[13] > 0.8;
            }
          }
        }
      }
    }
  }
  // And in the moves: a pole going in, a grab, a rest, a cheer and a tumble
  for (const move of ['plant', 'grab', 'rest', 'cheer', 'flail', 'wind']) {
    for (const by of [0.4, 1]) {
      const pose = {...skierPose(), lean: 0.3, time: 2.3, [move]: by};
      poseSkier(parts, new THREE.Matrix4(), pose);
      for (const part of Object.values(parts)) {
        ok &&= part.instanceMatrix.array.every(Number.isFinite);
      }
    }
  }
  check(ok && tall < 6, 'the skier holds together in every pose');
  // Leaning into a turn, the chest stays more upright than the hips, and
  // faces out of it
  poseSkier(parts, new THREE.Matrix4(), {...skierPose(), lean: 0.7, steer: 1});
  const [up, out] = ['body', 'hips'].map((key) => {
    parts[key].getMatrixAt(0, m);
    return [m.elements[4], m.elements[8]];
  });
  check(
    up[0] < out[0] - 0.2 && up[1] < out[1] - 0.1,
    'the chest stays upright and faces down the hill as the hips lean in'
  );
  const triangles = Object.values(parts).reduce(
    (n, p) => n + (p.geometry.attributes.position.count / 3) * p.count,
    0
  );
  check(triangles < 4000, `and is ${triangles} triangles`);
  // The scarf: out behind at speed, hanging once stopped, never stretched, and
  // the same at 30 and 120 fps
  const trail = (fps) => {
    const scarf = newScarf();
    const chest = new THREE.Matrix4();
    const [seen, now] = [[], scarf.ends[0].now];
    let z = 0;
    let longest = 0;
    for (let i = 0; i < fps * 8; i++) {
      z += (i < fps * 4 ? Math.min(60, (60 * i) / fps) : 0) / fps;
      stepScarf(scarf, 1 / fps, chest.makeTranslation(9000, 500, z));
      for (let k = 1; k < now.length; k++) {
        longest = Math.max(longest, now[k].distanceTo(now[k - 1]));
      }
      if (i + 1 === fps * 4 || i + 1 === fps * 8) {
        const [a, b] = [now[0], now.at(-1)];
        seen.push([a.z - b.z, a.y - b.y]);
      }
    }
    return {seen, longest};
  };
  const [slow, quick] = [trail(30), trail(120)];
  const [[back, drop], [near, hang]] = slow.seen;
  check(
    back > 2.2 && drop < 1.6 && near < 1.6 && hang > 2.2,
    `the scarf streams behind (${back.toFixed(1)}), then hangs (${hang.toFixed(1)})`
  );
  check(
    Math.max(slow.longest, quick.longest) < 0.36 * 1.15 &&
      Math.abs(quick.seen[0][0] - back) < 0.4 &&
      Math.abs(quick.seen[1][1] - hang) < 0.4,
    `and holds together at any frame rate (${slow.longest.toFixed(2)} a link)`
  );
  // Carving at speed and then stopped, its two ends stay side by side, and
  // both stay out of the pack
  {
    const scarf = newScarf();
    const chest = new THREE.Matrix4();
    const local = new THREE.Vector3();
    let [x, z, near, inside] = [0, 0, Infinity, 0];
    for (let i = 0; i < 60 * 12; i++) {
      const t = i / 60;
      const yaw = Math.sin(t * 1.3) * 0.5;
      const speed = t < 8 ? Math.min(45, t * 25) : Math.max(0, 205 - t * 20);
      x += (Math.sin(yaw) * speed) / 60;
      z += (Math.cos(yaw) * speed) / 60;
      chest.makeRotationY(yaw).setPosition(x, 500 - z * 0.4, z);
      stepScarf(scarf, 1 / 60, chest);
      const back = chest.clone().invert();
      const [a, b] = scarf.ends.map(({now}) => now);
      for (let k = 1; k < b.length; k++)
        near = Math.min(near, a[k].distanceTo(b[k]));
      for (const p of [...a, ...b]) {
        local.copy(p).applyMatrix4(back);
        const {x: lx, y, z: lz} = local;
        if (
          Math.abs(lx) < 0.5 &&
          y > 0.4 &&
          y < 1.7 &&
          lz > -1.1 &&
          lz < -0.45
        ) {
          inside++;
        }
      }
    }
    check(
      near > 0.3 && !inside,
      `its ends keep apart (${near.toFixed(2)}) and out of the pack`
    );
  }
  const hutGeo = backcountryHutModel();
  const cairnGeo = backcountryCairnModel();
  const landmarkOk = [hutGeo, cairnGeo].every(
    (geo) =>
      geo.attributes.position.count > 0 &&
      geo.attributes.position.array.every(Number.isFinite) &&
      geo.attributes.color.array.every(Number.isFinite)
  );
  const landmarkTris =
    (hutGeo.attributes.position.count + cairnGeo.attributes.position.count) / 3;
  check(
    landmarkOk && landmarkTris < 600,
    `backcountry hut and cairn models are valid (${landmarkTris} triangles combined)`
  );
  const npcGeo = skierModel();
  const npcOk =
    npcGeo.attributes.position.count > 0 &&
    npcGeo.attributes.position.array.every(Number.isFinite) &&
    npcGeo.attributes.color.array.every(Number.isFinite);
  const npcTris = npcGeo.attributes.position.count / 3;
  check(
    npcOk && npcTris < 450,
    `NPC skier model is valid with rounded head (${npcTris} triangles)`
  );
  const skiLiveriesOk = ChillFlightLogic.PLANE_COLORS.every((paint) => {
    const outfit = skierOutfit(paint);
    if (outfit.jacket === 0xffffff || outfit.skis === 0xffffff) return false;
    // (the scarf shows up on the jacket, the pack and the snow)
    const scarf = new THREE.Color(outfit.scarf);
    for (const hex of [outfit.jacket, outfit.pack, 0xffffff]) {
      const c = new THREE.Color(hex);
      if (Math.hypot(c.r - scarf.r, c.g - scarf.g, c.b - scarf.b) < 0.2) {
        return false;
      }
    }
    const arm = limbColor(4, outfit);
    if (arm !== outfit.jacket) return false;
    return Object.values(skierParts(outfit)).every(
      ([geo]) =>
        geo.attributes.position.count > 0 &&
        geo.attributes.color.array.every(Number.isFinite)
    );
  });
  check(
    skiLiveriesOk,
    `all ${ChillFlightLogic.PLANE_COLORS.length} plane liveries map cleanly to snow-contrasting skier outfits`
  );
}

// Running into things (ski-wreck-logic.js)
{
  const sign = {x: 100, z: 200, yaw: 0.7};
  // Across the sign's face, `side` units to +x of its post, at 90 units/s and
  // as few as 10 frames a second
  const through = (side, more = {}) => {
    const fx = -Math.sin(sign.yaw);
    const fz = -Math.cos(sign.yaw);
    const x = sign.x + Math.cos(sign.yaw) * side;
    const z = sign.z - Math.sin(sign.yaw) * side;
    const from = {x: x - fx * 4, z: z - fz * 4};
    const s = {x: x + fx * 5, y: 50, z: z + fz * 5, ...more};
    return hitsSign(s, from, sign, 50);
  };
  check(
    through(0) === 'post' &&
      through(1.2) === 'post' &&
      through(6) === 'board' &&
      through(6, {tuck: 1}) === null &&
      through(-6) === null &&
      through(-6, {y: 55}) === 'board' &&
      through(13) === null &&
      through(0, {y: 64}) === null,
    'a sign is hit at its post and its boards, and not ducked under or jumped'
  );
  const passed = {x: 5, z: 0.3};
  const beside = {x: 5, z: 6};
  const leaving = {x: 8, z: 0};
  check(
    catchPassing(passed, {x: -5, z: 0.3}, 0, 0, 1.8) &&
      Math.abs(passed.x) < 0.01 &&
      !catchPassing(beside, {x: -5, z: 6}, 0, 0, 1.8) &&
      !catchPassing(leaving, {x: 1.8, z: 0}, 0, 0, 1.8),
    'nobody slips past a thin post between two frames'
  );
  const slope = (x, z) => 300 - z * 0.5 + Math.sin(x / 9);
  let least = Infinity;
  let last = 0;
  for (let k = 0; k < 40; k++) {
    const p = {x: k, y: slope(k, 0) + 8, z: 0, vx: k - 20, vy: 15, vz: 60};
    Object.assign(p, {spin: 5, still: false});
    let t = 0;
    for (; t < 20 && !p.still; t += 1 / 60) {
      stepPiece(p, 1 / 60, slope, 0.3);
      least = Math.min(least, p.y - slope(p.x, p.z));
    }
    last = Math.max(last, t);
  }
  check(
    least > 0.29 && last < 8,
    `a broken sign's pieces come to rest on the snow (within ${last.toFixed(1)} s)`
  );
  const gate = newBendy({x: 0, z: 0}, {x: 10, z: 0}, 0, 6.4);
  const s = {x: 5, y: 0, z: 2, vx: 20, vz: 60};
  const hit = bendPole(gate, s, {x: 5, z: -2});
  let most = 0;
  let t = 0;
  while (stepBendy(gate, 1 / 60) && t < 10) {
    most = Math.max(most, gate.angle);
    t += 1 / 60;
  }
  check(
    hit && gate.uz > 0.99 && most > 0.6 && most <= WRECK.OVER && t < 5,
    `a gate bends ${most.toFixed(1)} the way you go and is upright in ${t.toFixed(1)} s`
  );
  const you = {x: 1, y: 0, z: -2, vx: 0, vz: 70, yaw: 0};
  const them = {x: 0, y: 0, z: 0, yaw: 0, speed: 25, sideways: 0};
  const hard = shove(you, them);
  check(
    hard > 20 &&
      Math.hypot(you.x, you.z) > WRECK.ROOM - 0.01 &&
      you.vx > 10 &&
      them.sideways < 0,
    'you and another skier go off to either side of each other'
  );
  for (const wild of [false, true]) {
    const pieces = forkSignPieces(wild);
    const whole = new THREE.Box3();
    for (const {geo, at} of pieces) {
      geo.computeBoundingBox();
      whole.union(geo.boundingBox.clone().translate(new THREE.Vector3(...at)));
    }
    const model = forkSignModel(wild);
    model.computeBoundingBox();
    check(
      pieces.length === 7 &&
        whole.min.distanceTo(model.boundingBox.min) < 0.01 &&
        whole.max.distanceTo(model.boundingBox.max) < 0.01,
      `the ${wild ? 'wooden' : 'painted'} sign's pieces make up the sign`
    );
  }
}

// A world where one of the mountains has no way round it (the game wouldn't
// start there)
{
  ChillFlightLogic.WORLD_SEED = 20270108;
  simplex.seed(20270108);
  const height = (x, z) =>
    ChillFlightLogic.getElevation(x, z, simplex, CONSTANTS);
  const lines = ChillFlightLogic.cableLines();
  check(
    lines.some((line) => !line.round) &&
      lines.every((line) => jumpsOn(line, 20270108, height).length > 0),
    'a mountain with no way round it still has its jumps'
  );
}

// The Ski button shows near any way down, on every side of the mountain, not
// only by the cable car (nearRun in ski.js)
{
  let worst = 0;
  for (const line of ChillFlightLogic.cableLines()) {
    for (const way of [line.round, ...(line.branches ?? [])]) {
      if (!way) continue;
      for (let k = 0; k < way.x.length; k += 5) {
        for (let turn = 0; turn < 8; turn++) {
          const a = (turn * Math.PI) / 4;
          const far = nearWays(
            line,
            way.x[k] + Math.cos(a) * 900,
            way.z[k] + Math.sin(a) * 900
          );
          worst = Math.max(worst, far);
        }
      }
    }
  }
  check(
    worst > 0 && worst < 950,
    `900 units from any way down counts as near it (${worst.toFixed(0)})`
  );
}

// Blown snow: none on a calm day, gusts with lulls between them as it gets
// windy or snows, and more of them in a storm
{
  const share = (wind, snow) => {
    let blowing = 0;
    for (let s = 0; s < 1200; s++) {
      if (ChillFlightLogic.snowGust(s, wind, snow) > 0.01) blowing++;
    }
    return blowing / 1200;
  };
  const windy = share(1.3, 0);
  const snowing = share(0.7, 0.25);
  const storm = share(1.6, 0.45);
  check(
    share(0.7, 0) === 0 &&
      share(0.9, 0) === 0 &&
      windy > 0.1 &&
      snowing > 0.1 &&
      storm > windy &&
      storm < 0.7,
    `snow blows about in gusts, never on a calm day (windy ${Math.round(windy * 100)}% of the time, light snow ${Math.round(snowing * 100)}%, storm ${Math.round(storm * 100)}%)`
  );
}

if (failed) process.exit(1);
console.log('All skiing checks passed.');
