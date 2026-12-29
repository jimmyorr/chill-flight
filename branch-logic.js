// --- THE BRANCHES ---
// Narrower ways down between and beside a great mountain's two broad runs
// (cable-logic.js, round-logic.js), so there's a choice to make more than once
// on the way: each leaves one of the runs and comes out on one lower down.
//   chute   drops off the way round, straight through the bowl inside it
//   link    leaves the straight run part way, over to the end of the way round
//   woods   leaves the far turn of the way round, and winds down the outside
//           of it among the trees
// Each keeps close to the land as it is, which is only smoothed along it.
// No THREE.js here (npm run test:ski).
import {RUN, runAt, runCoords, runLength} from './cable-logic.js';
import {
  ROUND,
  curve,
  plantAlong,
  pointsBy,
  profile,
  roundAt,
  roundCoords,
  wayRoundAt,
  wayRoundLength,
} from './round-logic.js';

export const BRANCH = {
  WIDTH: 32, // half of it, kept clear of trees
  CORE: 34, // half as wide as it's level across
  REACH: 230, // how far from it the land is changed, at most
  WALL: 1.5, // how far a cutting or a bank runs out, of its height
  // Where each may leave its run and come out on the other, of their lengths,
  // to which side it leaves and from which it comes in (1: the left), how
  // steep it can be, how far to the side it may swing, and how it winds
  KINDS: [
    {
      kind: 'chute',
      from: 'round',
      leaves: [0.13, 0.18, 0.23, 0.28],
      side: -1,
      to: 'round',
      joins: [0.6, 0.66, 0.72],
      in: -1,
      GRADE: [0.3, 1.15],
      swing: [-160, -80, 0, 80, 160],
      wind: 0,
    },
    {
      kind: 'link',
      from: 'straight',
      leaves: [0.26, 0.33, 0.4],
      side: 1,
      to: 'round',
      joins: [0.83, 0.87, 0.9],
      in: -1,
      GRADE: [0.25, 0.95],
      swing: [-140, -70, 0, 70, 140],
      wind: 0,
    },
    {
      kind: 'woods',
      from: 'round',
      leaves: [0.44, 0.48, 0.52],
      side: 1,
      to: 'straight',
      joins: [0.95, 0.98],
      in: 1,
      GRADE: [0.2, 0.85],
      swing: [160, 230, 300, 370],
      wind: 34,
      WIDTH: 23, // (trees close by on either hand)
    },
  ],
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};

const _a = {};
const _b = {};
const _c = {};

// Where you are on one of the two runs, and how long it is
const placeOn = (line, run, down, off, out) =>
  run === 'round'
    ? roundAt(line.round, down, off, out)
    : runAt(line, down, off, out);
const lengthOf = (line, run) =>
  run === 'round' ? line.round.length : runLength(line);

// How much of the land at (x, z) is left to the two runs, 0 to 1
function onRuns(line, x, z) {
  const round = Math.abs(roundCoords(line.round, x, z, _a).off);
  const {down, off} = runCoords(line, x, z, _a);
  // (and all of it to the right of the straight one, under the ropes)
  const straight =
    down > -80 && down < runLength(line) + 160 ? Math.max(0, off) : Infinity;
  return (
    1 -
    smooth((round - ROUND.CORE + 6) / 60) * smooth((straight - RUN.WIDTH) / 60)
  );
}

function bounds(way) {
  const {REACH} = BRANCH;
  return {
    ...way,
    x0: Math.min(...way.x) - REACH,
    x1: Math.max(...way.x) + REACH,
    z0: Math.min(...way.z) - REACH,
    z1: Math.max(...way.z) + REACH,
  };
}

function traceOne(line, shape, others, height, avoid) {
  const {from, to, side, wind, GRADE} = shape;
  const spot = (run, down, off) => {
    placeOn(line, run, down, off, _a);
    return [_a.x, _a.z];
  };
  const make = (leave, join, swings) => {
    const a = spot(from, leave + 130, side * 62);
    const b = spot(to, join - 130, shape.in * 62);
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // (to the left of the way across, seen going down)
    const ux = (b[1] - a[1]) / long;
    const uz = -(b[0] - a[0]) / long;
    // (as many turns as there's room for)
    const n = wind ? Math.max(4, Math.round(long / 190)) : 4;
    const between = [];
    for (let k = 1; k < n; k++) {
      const t = k / n;
      const bow = 4 * t * (1 - t);
      const off =
        (swings[0] * (1 - t) + swings[1] * t) * bow +
        (k % 2 ? 1 : -1) * wind * Math.min(1, bow * 1.5);
      between.push([
        a[0] + (b[0] - a[0]) * t + ux * off,
        a[1] + (b[1] - a[1]) * t + uz * off,
      ]);
    }
    return curve([
      spot(from, leave, 0),
      spot(from, leave + 60, side * 14),
      a,
      ...between,
      b,
      spot(to, join - 60, shape.in * 14),
      spot(to, join, 0),
    ]);
  };
  const cost = (points) => {
    const last = points.length - 1;
    const ground = points.map(([x, z]) => height(x, z));
    const y = profile(ground, GRADE);
    if (!y) return Infinity;
    let sum = 0;
    let turn = 0;
    for (let i = 0; i <= last; i++) {
      const [x, z] = points[i];
      const off = Math.abs(ground[i] - y[i]);
      sum += off + (off * off) / 40;
      // Clear of the others between its ends
      if (i > 12 && i < last - 12) {
        let near = Math.abs(roundCoords(line.round, x, z, _a).off);
        near = Math.min(near, Math.abs(runCoords(line, x, z, _a).off));
        for (const other of others) {
          near = Math.min(near, Math.abs(roundCoords(other, x, z, _a).off));
        }
        sum += Math.max(0, 170 - near) * 1.5;
      }
      if (i < 3 || i > last - 3) continue;
      const [ax, az] = points[i - 3];
      const [cx, cz] = points[i + 3];
      const bend = Math.abs(
        Math.atan2(
          (x - ax) * (cz - z) - (z - az) * (cx - x),
          (x - ax) * (cx - x) + (z - az) * (cz - z)
        )
      );
      turn += Math.max(0, bend - 0.4) ** 2; // (a radius of about 150)
    }
    return sum / points.length + turn * (wind ? 60 : 150);
  };
  let best = null;
  for (const u of shape.leaves) {
    for (const v of shape.joins) {
      const leave = lengthOf(line, from) * u;
      const join = lengthOf(line, to) * v;
      for (const s0 of shape.swing) {
        for (const s1 of shape.swing) {
          const points = make(leave, join, [s0, s1]);
          const c = cost(points);
          if (best && best.cost <= c) continue;
          if (points.some(([x, z]) => avoid(x, z))) continue;
          best = {points, cost: c, leave, join};
        }
      }
    }
  }
  if (!best || best.cost === Infinity) return null;
  const {points, leave, join} = best;
  return bounds({
    kind: shape.kind,
    x: points.map((p) => p[0]),
    y: profile(
      points.map(([x, z]) => height(x, z)),
      GRADE
    ),
    z: points.map((p) => p[1]),
    length: (points.length - 1) * ROUND.STEP,
    reach: BRANCH.REACH,
    width: shape.WIDTH ?? BRANCH.WIDTH,
    cost: best.cost,
    ...{from, to, leave, join, side},
  });
}

/**
 * Finds the branches for a cable car's line with a run round its mountain:
 * [{kind, x, y, z (of its points, ROUND.STEP apart), length, from, leave, to,
 * join (the runs, and how far down them), side, ...}]. height(x, z) gives the
 * ground with the two runs in it, avoid(x, z) whether one can't go there.
 */
export function traceBranches(line, height, avoid) {
  // (the ground every so often, for trying many ways)
  const CELL = 40;
  const known = new Map();
  const cell = (i, j) => {
    const key = i * 65536 + j;
    let h = known.get(key);
    if (h === undefined) known.set(key, (h = height(i * CELL, j * CELL)));
    return h;
  };
  const rough = (x, z) => {
    const i = Math.floor(x / CELL);
    const j = Math.floor(z / CELL);
    const t = x / CELL - i;
    const u = z / CELL - j;
    return (
      (cell(i, j) * (1 - t) + cell(i + 1, j) * t) * (1 - u) +
      (cell(i, j + 1) * (1 - t) + cell(i + 1, j + 1) * t) * u
    );
  };
  const branches = [];
  for (const shape of BRANCH.KINDS) {
    const branch = traceOne(line, shape, branches, rough, avoid);
    if (branch) branches.push(branch);
  }
  return branches;
}

/** The land `n` high at (x, z), smoothed along the branches. */
export function carveBranches(line, n, x, z) {
  let own = -1; // (how much is left to the two runs, once it's needed)
  for (const branch of line.branches) {
    const near = pointsBy(branch, x, z);
    if (!near.length) continue;
    let least = Infinity;
    let sum = 0;
    let bed = 0;
    for (const k of near) {
      const dx = x - branch.x[k];
      const dz = z - branch.z[k];
      const d = dx * dx + dz * dz;
      if (d < least) least = d;
      const w = 1e4 / (d + 500);
      const by = w * w * w * w;
      sum += by;
      bed += by * branch.y[k];
    }
    bed /= sum;
    const {CORE, REACH, WALL} = BRANCH;
    const wall = clamp(Math.abs(n - bed) * WALL, 50, REACH - CORE - 10);
    const t = smooth((Math.sqrt(least) - CORE) / wall);
    if (t >= 1) continue;
    if (own < 0) own = onRuns(line, x, z);
    n += (bed - n) * (1 - t) * (1 - own);
  }
  return n;
}

/** Where a skier is who has come `down` along a branch, and on past its end
 *  along the run it comes out on, as runAt has it. */
export function branchAt(line, branch, down, off, out = {}) {
  if (down <= branch.length) return roundAt(branch, down, off, out);
  const on = branch.join + down - branch.length;
  return branch.to === 'round'
    ? wayRoundAt(line, on, off, out)
    : runAt(line, on, off, out);
}
/** How far it is to the bottom from the start of a branch. */
export const branchLength = (line, branch) =>
  branch.length -
  branch.join +
  (branch.to === 'round' ? wayRoundLength(line) : runLength(line));

/** The branch you're on at (x, z), if you're nearer the middle of one than
 *  `far` (how far you are from the middle of a run), or null; and
 *  how far down and to the left of it, into `out`. */
export function whichBranch(line, x, z, far, out = {}) {
  let on = null;
  for (const branch of line.branches ?? []) {
    roundCoords(branch, x, z, _b);
    const off = Math.abs(_b.off);
    // (where it parts from a run you keep to that until you turn off)
    if (_b.down < 45 || _b.down > branch.length - 60) continue;
    if (off + 6 >= far) continue;
    far = off;
    on = branch;
    out.down = _b.down;
    out.off = _b.off;
  }
  return on;
}

// The trees along each kind
const TREES = {
  chute: {FROM: 200, TO: 160, APART: 24, IN: 40, OUT: 110, MORE: -0.1},
  link: {FROM: 200, TO: 140, APART: 22, IN: 38, OUT: 110, MORE: 0.1},
  woods: {FROM: 380, TO: 200, APART: 19, IN: 25, OUT: 118, MORE: 0.85},
};
/** Those trees, on all of them: [{x, z, size, roll (0 to 1)}]. */
export const branchTrees = (line) =>
  (line.branches ?? []).flatMap((b) => plantAlong(line, b, TREES[b.kind]));

/** Where a sign stands at each parting, in the V: [{x, z, yaw (facing up the
 *  hill)}]. */
export const branchSigns = (line) =>
  (line.branches ?? []).map(({from, leave, side}) => {
    const {x, z} = placeOn(line, from, leave + 150, side * 34, _a);
    placeOn(line, from, leave + 60, 0, _b);
    placeOn(line, from, leave + 100, 0, _c);
    return {x, z, yaw: Math.atan2(_b.x - _c.x, _b.z - _c.z)};
  });
