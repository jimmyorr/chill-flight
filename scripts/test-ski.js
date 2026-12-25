#!/usr/bin/env node
/**
 * scripts/test-ski.js
 *
 * Sends scripted skiers (ski-logic.js) down the great peak on several days'
 * worlds, over flat faces like the ones drawn: whether you steer or not you
 * get to the bottom in a sensible time without falling, turning across the
 * hill slows you and a tuck speeds you up, letting go brings you back to the
 * run, and a tumble ends with you up and going again. Also poses the skier
 * (ski-models.js) every which way.
 */
import * as THREE from 'three';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {SKI, courseOf, newSkier, stepSkier, tumble} from '../ski-logic.js';
import {
  LIMB_COUNT,
  limbModel,
  poseSkier,
  skiModel,
  skierBody,
  skierHead,
} from '../ski-models.js';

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
// As drawnGroundHeight does
function ground(x, z) {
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

function ski(course, how, most = 150) {
  const s = newSkier(course, ground);
  let t = 0;
  let falls = 0;
  let under = 0;
  let jumps = 0;
  let top = 0;
  let finite = true;
  while (!s.done && t < most) {
    const was = s.air;
    stepSkier(s, 1 / 60, how(t), course, ground);
    t += 1 / 60;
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
  return {t, falls, under, jumps, top, finite, stop, done: s.done};
}

console.log('Testing skiing...');
const SEEDS = [20261225, 42, 7, 20270115, 20270301];
const all = [];
for (const seed of SEEDS) {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  heights = new Map();
  const course = courseOf(ChillFlightLogic.cableLine());
  const free = ski(course, () => ({}));
  const tucked = ski(course, () => ({tuck: 1}));
  const turning = ski(course, (t) => ({steer: Math.sin(t * 1.9) * 0.6}));
  const hard = ski(course, (t) => ({steer: Math.sin(t * 3) > 0 ? 1 : -1}));
  all.push({course, free, tucked, turning, hard});
}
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
{
  const {course} = all.at(-1);
  // Held side on, then let go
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
  const strayed = s.off;
  if (process.env.SAY) console.log(s);
  for (let i = 0; i < 420; i++) stepSkier(s, 1 / 60, {}, course, ground);
  check(Math.abs(s.off) < strayed * 0.6, 'letting go heads back to the run');
  check(Math.abs(s.yaw - s.way) < 0.05, 'and faces down it');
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
  const parts = {
    body: mesh(skierBody(), 1),
    head: mesh(skierHead(), 1),
    skis: mesh(skiModel(), 2),
    limbs: mesh(limbModel(), LIMB_COUNT),
  };
  let ok = true;
  let tall = 0;
  const m = new THREE.Matrix4();
  for (const lean of [-1.1, 0, 0.6]) {
    for (const crouch of [0, 0.5, 1]) {
      for (const tuck of [0, 1]) {
        for (const spread of [0, 1]) {
          poseSkier(parts, new THREE.Matrix4(), {
            lean,
            crouch,
            tuck,
            spread,
            steer: Math.sign(lean),
            sway: 1,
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
  check(ok && tall < 6, 'the skier holds together in every pose');
  const triangles = Object.values(parts).reduce(
    (n, p) => n + (p.geometry.attributes.position.count / 3) * p.count,
    0
  );
  check(triangles < 2500, `and is ${triangles} triangles`);
}

if (failed) process.exit(1);
console.log('All skiing checks passed.');
