// --- THE RUN ROUND THE MOUNTAIN ---
// Each great mountain's other ski run: from just under the lodge it leaves the one
// straight down the ridge, goes a good way round the side of the mountain on a
// broad shelf, swings about, and comes back lower down to join the first
// again above the valley station. No THREE.js here (npm run test:ski).
//
// The mountain's sides are far too steep and broken for it as they are, so
// the land is cut and filled along it (carveRound), as
// it is for the railway.
import {RUN, runAt, runCoords, runLength} from './cable-logic.js';

export const ROUND = {
  STEP: 20, // between its points
  FORK: 85, // down the straight run, where they part
  JOIN: 210, // and from the end of that, where they meet again
  TAIL: 150, // left of that, from the end of the way round
  OWN: 12, // this near its middle you're on it, not on the straight one
  GRADE: [0.27, 0.8], // how steep it can be
  JOINING: 1.3, // and just before they meet again
  CORE: 54, // half of it, level across
  WIDTH: 52, // and of that kept clear of trees
  REACH: 460, // how far from it the land is changed, at most
  WALL: 1.75, // how far a cutting or a bank runs out, of its height
  ENDS: 100, // over which that comes and goes
};

const FLATTEST = 0.16;
const _run = {};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
const smoother = (t) => {
  t = clamp(t, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

// A smooth curve through the points, its own points STEP apart
export function curve(points) {
  const last = points.length - 1;
  // Which way it goes at each: along the circle through it and its neighbors
  const ways = points.map(([x, z], i) => {
    const [ax, az] = points[Math.max(0, i - 1)];
    const [bx, bz] = points[Math.min(last, i + 1)];
    const before = Math.hypot(x - ax, z - az);
    const after = Math.hypot(bx - x, bz - z);
    const p = before ? after / before : 0;
    const q = after ? before / after : 0;
    const wx = (x - ax) * p + (bx - x) * q;
    const wz = (z - az) * p + (bz - z) * q;
    const long = Math.hypot(wx, wz);
    return long ? [wx / long, wz / long] : null;
  });
  ways[0] ??= ways[1];
  ways[last] ??= ways[last - 1];
  const fine = [];
  for (let i = 0; i < last; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const long = Math.hypot(bx - ax, bz - az);
    for (let k = 0; k < 40; k++) {
      const t = k / 40;
      const h = t * t * (3 - 2 * t);
      const u = t * (1 - t) * (1 - t) * long;
      const v = t * t * (t - 1) * long;
      fine.push([
        ax + (bx - ax) * h + ways[i][0] * u + ways[i + 1][0] * v,
        az + (bz - az) * h + ways[i][1] * u + ways[i + 1][1] * v,
      ]);
    }
  }
  fine.push(points[last]);
  const out = [fine[0]];
  let need = ROUND.STEP;
  for (let i = 1; i < fine.length; i++) {
    let [px, pz] = fine[i - 1];
    const [x, z] = fine[i];
    let d = Math.hypot(x - px, z - pz);
    while (d >= need) {
      px += ((x - px) * need) / d;
      pz += ((z - pz) * need) / d;
      out.push([px, pz]);
      d -= need;
      need = ROUND.STEP;
    }
    need -= d;
  }
  return out;
}

// The heights a skier could go down, as near to `ground` as can be: never
// steeper or flatter than GRADE, the ends where they are (null if they're too
// far apart for that, or too near)
export function profile(ground, GRADE = ROUND.GRADE) {
  const last = ground.length - 1;
  const [top, end] = [ground[0], ground[last]];
  const steep = GRADE[1] * ROUND.STEP;
  // (flatter if there's little to come down, to have some to spare)
  const flat = Math.min(GRADE[0] * ROUND.STEP, ((top - end) / last) * 0.7);
  if (flat < FLATTEST * ROUND.STEP || top - end > steep * last) return null;
  // Followed down from the top, and up from the bottom, then from one over to
  // the other, so both ends keep to the land the straight run is on
  const drop = (k, cap) =>
    ROUND.JOINING * ROUND.STEP * Math.min(k, cap) +
    steep * Math.max(0, k - cap);
  const down = [top];
  for (let i = 1; i <= last; i++) {
    const most = i <= 10 ? ROUND.JOINING * ROUND.STEP : steep;
    down.push(
      clamp(
        clamp(ground[i], down[i - 1] - most, down[i - 1] - flat),
        end + flat * (last - i),
        end + drop(last - i, 16)
      )
    );
  }
  const up = [];
  up[last] = end;
  for (let i = last - 1; i >= 0; i--) {
    // (as steep as the straight run where they part or come together)
    const most = i < 10 || i > last - 16 ? ROUND.JOINING * ROUND.STEP : steep;
    up[i] = clamp(
      clamp(ground[i], up[i + 1] + flat, up[i + 1] + most),
      top - drop(i, 10),
      top - flat * i
    );
  }
  let y = down.map((v, i) => v + (up[i] - v) * smooth(i / last));
  for (let pass = 0; pass < 12; pass++) {
    const was = y;
    y = was.map((v, i) =>
      i && i < last ? v * 0.5 + (was[i - 1] + was[i + 1]) * 0.25 : v
    );
  }
  return y;
}

/**
 * Finds the way round for a cable car's line up `peak`: {x, y, z (of its
 * points, STEP apart), length, x0, x1, z0, z1 (where it changes the land)},
 * or null. height(x, z) gives the ground, avoid(x, z) whether it can't go
 * there.
 */
export function traceRound(line, peak, height, avoid) {
  // Seen from the top: which way the ridge goes, and to the left of that
  const fx = Math.cos(peak.FACING);
  const fz = Math.sin(peak.FACING);
  const at = (r, a) => {
    const c = Math.cos(a) * r * peak.SIZE;
    const s = Math.sin(a) * r * peak.SIZE;
    return [peak.X + fx * c + fz * s, peak.Z + fz * c - fx * s];
  };
  // The ground, every so often, for trying many ways
  const CELL = 100;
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
  const barred = new Map();
  const keepOff = (x, z) => {
    const i = Math.round(x / CELL);
    const j = Math.round(z / CELL);
    const key = i * 65536 + j;
    let no = barred.get(key);
    if (no === undefined) {
      barred.set(key, (no = avoid(i * CELL, j * CELL) ? 1 : 0));
    }
    return no;
  };
  const end = runLength(line) - ROUND.JOIN;
  const on = (down, off = 0) => {
    const p = runAt(line, down, off);
    return [p.x, p.z];
  };
  // Where they part, seen so: how far out, and how far to the left
  const fork = runAt(line, ROUND.FORK, 0);
  const px = fork.x - peak.X;
  const pz = fork.z - peak.Z;
  const out = Math.hypot(px, pz) / peak.SIZE;
  const side = Math.atan2(px * fz - pz * fx, px * fx + pz * fz);
  const make = ([a, r1, r2, r3, r4, r0]) =>
    curve([
      on(ROUND.FORK - 20),
      on(ROUND.FORK),
      on(ROUND.FORK + 85, 42),
      at(r0, side + 0.28),
      at(r1, a * 0.5),
      at(r2, a * 0.82),
      at((r2 + r3) / 2, a),
      at(r3, a * 0.84),
      at(r4, a * 0.45),
      on(end - 60),
      on(end),
      on(runLength(line) - ROUND.TAIL),
    ]);
  // The land's height at (x, z), or the straight run's as far down by it, so
  // neither's a step up from the other where they part or come together
  const landBy = (height, x, z) => {
    const {down, off} = runCoords(line, x, z, _run);
    const by =
      down < ROUND.FORK + 180 || down > end / 2
        ? smooth((180 - Math.abs(off)) / 100)
        : 0;
    const own = height(x, z);
    if (!by) return own;
    const p = runAt(line, down, 0, _run);
    return own + (height(p.x, p.z) - own) * by;
  };
  const cost = (way) => {
    const points = make(way);
    const ground = points.map(([x, z]) => landBy(rough, x, z));
    const y = profile(ground);
    if (!y) return Infinity;
    let sum = 0;
    let turn = 0;
    // (so long that there's hardly a slope)
    const long = (points.length - 1) * ROUND.STEP;
    const slow = Math.max(0, 0.32 - (y[0] - y.at(-1)) / long);
    for (let i = 0; i < points.length; i++) {
      const off = Math.abs(ground[i] - y[i]);
      sum += off + (off * off) / 90;
      if (i % 4 === 0) sum += keepOff(...points[i]) * 9000;
      if (i < 3 || i > points.length - 4) continue;
      const [[ax, az], [bx, bz], [cx, cz]] = [i - 3, i, i + 3].map(
        (k) => points[k]
      );
      const bend = Math.abs(
        Math.atan2(
          (bx - ax) * (cz - bz) - (bz - az) * (cx - bx),
          (bx - ax) * (cx - bx) + (bz - az) * (cz - bz)
        )
      );
      turn += Math.max(0, bend - 0.27) ** 2; // (a radius of about 220)
    }
    return sum / points.length + turn * 120 - way[0] * 20 + slow * 1500;
  };
  let best = null;
  for (const a of [1.25, 1.5]) {
    for (const r of [1200, 1400]) {
      let way = [a, r - 60, r, r + 500, r + 750, out + 80];
      let least = cost(way);
      for (const by of [160, 80, 40]) {
        for (let k = 0; k < way.length; k++) {
          for (const sign of [-1, 1]) {
            const next = way.slice();
            next[k] += sign * (k ? by : by / 600);
            if (
              next[5] < out + 40 ||
              next[0] > 2.5 ||
              next[0] < 1.25 ||
              next[3] - next[2] < 440
            ) {
              continue;
            }
            const c = cost(next);
            if (c < least) {
              least = c;
              way = next;
            }
          }
        }
      }
      if (best && best.least <= least) continue;
      if (make(way).some(([x, z]) => avoid(x, z))) continue;
      best = {way, least};
    }
  }
  if (!best) return null;
  const points = make(best.way);
  const x = points.map((p) => p[0]);
  const z = points.map((p) => p[1]);
  const y = profile(points.map(([x, z]) => landBy(height, x, z)));
  if (!y) return null;
  const {REACH, STEP} = ROUND;
  return {
    ...{x, y, z, way: best.way, cost: best.least},
    length: (points.length - 1) * STEP,
    x0: Math.min(...x) - REACH,
    x1: Math.max(...x) + REACH,
    z0: Math.min(...z) - REACH,
    z1: Math.max(...z) + REACH,
  };
}

// Which of its points come within REACH of each square of land
const SQUARE = 200;
const grids = new WeakMap();
const NONE = [];
export function pointsBy(round, x, z) {
  const REACH = round.reach ?? ROUND.REACH;
  if (x < round.x0 || x > round.x1 || z < round.z0 || z > round.z1) return NONE;
  let grid = grids.get(round);
  if (!grid) grids.set(round, (grid = new Map()));
  const i = Math.floor(x / SQUARE);
  const j = Math.floor(z / SQUARE);
  const key = i * 65536 + j;
  let list = grid.get(key);
  if (!list) {
    list = [];
    for (let k = 0; k < round.x.length; k++) {
      const dx = Math.max(
        i * SQUARE - round.x[k],
        round.x[k] - (i + 1) * SQUARE
      );
      const dz = Math.max(
        j * SQUARE - round.z[k],
        round.z[k] - (j + 1) * SQUARE
      );
      if (Math.hypot(Math.max(0, dx), Math.max(0, dz)) < REACH) {
        list.push(k);
      }
    }
    grid.set(key, list);
  }
  return list;
}

// Whether (x, z) is on the straight run or under the ropes to the right of it,
// once the two have parted and before they meet, 0 to 1: the land's left as it
// is there
function onStraight(line, x, z, dist) {
  const {down, off} = runCoords(line, x, z, _run);
  // (sooner under the ropes)
  const ropes = smooth((-off - 20) / 50);
  const joined = runLength(line) - ROUND.JOIN;
  // (no wider than itself close to the middle of the other, `dist` away)
  const apart = smooth((dist - 30) / 80);
  // (and as wide as the glade beside it)
  const {from, to} = line.glade ?? {from: Infinity, to: 0};
  const wide = 90 * smooth(Math.min(down - from + 130, to + 130 - down) / 130);
  const side = Math.max(0, off);
  const split = Math.max(
    smooth((dist - side + 30) / 50),
    smooth((down - (ROUND.FORK + 180)) / 80)
  );
  return (
    (1 - smooth((off - 50 - wide * apart) / (30 + 80 * apart))) *
    split *
    smooth((down - (ROUND.FORK - 20) + 30 * ropes) / (80 - 40 * ropes)) *
    smooth((joined - 220 + 530 * ropes - down) / 300)
  );
}

/** The land `n` high at (x, z), cut away or filled in for the run round the
 *  mountain from a cable car's line. */
export function carveRound(line, n, x, z) {
  const {round} = line;
  const near = pointsBy(round, x, z);
  if (!near.length) return n;
  // As high as the points round about, the nearer the more, so it's even where
  // two stretches of it are as near as each other
  let least = Infinity;
  let sum = 0;
  let bed = 0;
  let along = 0;
  for (const k of near) {
    const dx = x - round.x[k];
    const dz = z - round.z[k];
    const d = dx * dx + dz * dz;
    if (d < least) least = d;
    const w = 1e4 / (d + 900);
    const by = w * w * w * w;
    sum += by;
    bed += by * round.y[k];
    along += by * k;
  }
  bed /= sum;
  along = (along / sum) * ROUND.STEP;
  const {CORE, REACH, WALL, ENDS} = ROUND;
  const lodge = Math.hypot(x - line.x1, z - line.z1);
  const end =
    smooth((lodge - 60) / 60) *
    smooth(Math.min(along - 35, round.length - along) / ENDS);
  const wall = clamp(Math.abs(n - bed) * WALL, 110, REACH - CORE - 10);
  const t = smoother((Math.sqrt(least) - CORE) / wall);
  return (
    n +
    (bed - n) * (1 - t) * end * (1 - onStraight(line, x, z, Math.sqrt(least)))
  );
}

/** Where a skier is who has come `down` units along it, `off` to the left of
 *  its middle, into `out`: {x, z, tx, tz (the way it goes, a unit)}. */
export function roundAt(round, down, off, out = {}) {
  const last = round.x.length - 1;
  const f = clamp(down / ROUND.STEP, 0, last);
  const i = Math.min(last - 1, Math.floor(f));
  const t = f - i;
  const way = (a) => {
    const at = (k) => a[clamp(k, 0, last)];
    const d0 = at(i + 1) - at(i - 1);
    return d0 + (at(i + 2) - at(i) - d0) * t;
  };
  let tx = way(round.x);
  let tz = way(round.z);
  const long = Math.hypot(tx, tz);
  tx /= long;
  tz /= long;
  // (straight on past its ends)
  const on = down - f * ROUND.STEP;
  out.x = round.x[i] + (round.x[i + 1] - round.x[i]) * t + tx * on + tz * off;
  out.z = round.z[i] + (round.z[i + 1] - round.z[i]) * t + tz * on - tx * off;
  out.tx = tx;
  out.tz = tz;
  return out;
}

/** How far along it (x, z) is, and how far to the left of its middle, into
 *  `out`: {down, off}; off is Infinity further away than REACH. */
export function roundCoords(round, x, z, out = {}) {
  out.down = 0;
  out.off = Infinity;
  let least = Infinity;
  for (const k of pointsBy(round, x, z)) {
    if (k === round.x.length - 1) continue;
    const ax = round.x[k];
    const az = round.z[k];
    const ux = (round.x[k + 1] - ax) / ROUND.STEP;
    const uz = (round.z[k + 1] - az) / ROUND.STEP;
    const s = clamp((x - ax) * ux + (z - az) * uz, 0, ROUND.STEP);
    const dx = x - ax - ux * s;
    const dz = z - az - uz * s;
    const d = dx * dx + dz * dz;
    if (d >= least) continue;
    least = d;
    out.down = k * ROUND.STEP + s;
    out.off = Math.sqrt(d) * (dx * uz - dz * ux < 0 ? -1 : 1);
  }
  return out;
}

// (every few points is plenty for that)
const SKIP = 4;
/** How far (x, z) is from the nearest way down the mountain, or the cable
 *  car, however far off (roundCoords only looks close by). */
export function nearWays(line, x, z) {
  const {x0, z0, dx, dz, length} = line;
  const s = clamp((x - x0) * dx + (z - z0) * dz, 0, length);
  let least = (x - x0 - dx * s) ** 2 + (z - z0 - dz * s) ** 2;
  const look = (way) => {
    for (let k = 0; k < way.x.length; k += SKIP) {
      const d = (x - way.x[k]) ** 2 + (z - way.z[k]) ** 2;
      if (d < least) least = d;
    }
  };
  if (line.round) look(line.round);
  line.branches?.forEach(look);
  return Math.sqrt(least);
}

/** The whole way down by it, from the top to the valley station: how long,
 *  and where a skier is `down` units along (as runAt has it). */
export const wayRoundLength = ({round}) => round.length + ROUND.TAIL;
export function wayRoundAt(line, down, off, out = {}) {
  const {round} = line;
  if (down > round.length) {
    down += runLength(line) - wayRoundLength(line);
    return runAt(line, down, off, out);
  }
  roundAt(round, down, off, out);
  out.end = clamp(down / 25, 0, 1);
  return out;
}

const _straight = {};
/** Which of the two you're on at (x, z), into `out`, as runCoords has it:
 *  {round (whether it's the one round the mountain), down, off}. */
export function whichRun(line, x, z, out = {}) {
  const {round} = line;
  runCoords(line, x, z, _straight);
  roundCoords(round, x, z, out);
  // Stay neutral down the main ridge until the two part, then follow whichever
  // run you're nearer (with a small margin so staying straight never drifts left)
  const far = Math.abs(out.off);
  const straightFar = Math.abs(_straight.off);
  out.round =
    out.down > 45 && out.down < round.length - 60 && far + 6 < straightFar;
  if (!out.round) {
    out.down = _straight.down;
    out.off = _straight.off;
  }
  return out;
}

const _round = {};
const onBranch = ({branches = []}, x, z, more) =>
  branches.some(
    (b) => Math.abs(roundCoords(b, x, z, _round).off) < b.width + more
  );
/** Whether (x, z) is on the run round the mountain, if there is one, or on one
 *  of the branches (branch-logic.js), or within `more` of them. */
export const onRound = (line, x, z, more = 0) =>
  !!line.round && roundDistance(line, x, z) < more;
/** How far (x, z) is from the edge of the nearest of those (less than 0 on
 *  it). */
export function roundDistance({round, branches = []}, x, z) {
  let least = Math.abs(roundCoords(round, x, z, _round).off) - ROUND.WIDTH;
  for (const branch of branches) {
    const off = Math.abs(roundCoords(branch, x, z, _round).off);
    least = Math.min(least, off - branch.width);
  }
  return least;
}

// The runs' lamps: the first, how far apart, to one side and then the other,
// and how far from its middle
const LAMPS = {FIRST: 50, APART: 84, OUT: RUN.WIDTH + 5};
/** Where they stand, and what's under the end of each's arm: [{x, z, tx,
 *  tz}]. */
export function runLamps(line) {
  const lamps = [];
  if (line.wild) return lamps;
  const over = {};
  let side = -1;
  for (
    let down = LAMPS.FIRST;
    down < runLength(line) - 20;
    down += LAMPS.APART
  ) {
    const {x, z} = runAt(line, down, side * LAMPS.OUT);
    side = -side;
    // (none in the way where the run round the mountain leaves it or joins it)
    if (onRound(line, x, z)) continue;
    runAt(line, down, 0, over);
    lamps.push({x, z, tx: over.x, tz: over.z});
  }
  if (!line.round) return lamps;
  for (let down = 0; down < line.round.length; down += LAMPS.APART) {
    const {x, z} = roundAt(line.round, down, side * LAMPS.OUT);
    side = -side;
    if (Math.abs(runCoords(line, x, z, over).off) < LAMPS.OUT + 14) continue;
    // (nor where a branch leaves it or comes in)
    if (onBranch(line, x, z, 6)) continue;
    roundAt(line.round, down, 0, over);
    lamps.push({x, z, tx: over.x, tz: over.z});
  }
  return lamps;
}

/** Where the sign stands, in the V where the two runs part, in sight as you
 *  come down from the lodge: {x, z, yaw (facing up the hill)}. */
export function forkSign(line) {
  const {x, z} = runAt(line, ROUND.FORK + 80, 19);
  return {x, z, yaw: Math.atan2(line.dx, line.dz)};
}

// The pines that stand along it in clumps: the first and last, how far apart,
// and across from its middle
const PINES = {FROM: 420, TO: 260, APART: 20, IN: 58, OUT: 128, MORE: 0};
// (on a wild mountain a wood, in on the run itself but clear of its middle)
const WOOD = {...PINES, FROM: 300, IN: 36, MORE: 0.3};
const planted = new WeakMap();
/** Those trees: [{x, z, size, roll (0 to 1)}], more of them lower down. */
export const roundTrees = (line) =>
  line.round // (some worlds have no way round one of their mountains)
    ? plantAlong(line, line.round, line.wild ? WOOD : PINES)
    : [];
/** Trees along `round` (or a branch), in clumps, clear of every other run. */
export function plantAlong(line, round, {FROM, TO, APART, IN, OUT, MORE}) {
  let trees = planted.get(round);
  if (trees) return trees;
  planted.set(round, (trees = []));
  const roll = (i, j, k) => {
    const v = Math.sin(i * 12.9898 + j * 78.233 + k * 37.719) * 43758.5453;
    return v - Math.floor(v);
  };
  const runs = [line.round, ...(line.branches ?? [])].filter(
    (r) => r !== round
  );
  const over = {};
  for (let i = 0; FROM + i * APART < round.length - TO; i++) {
    for (let j = 0; IN + j * APART < OUT; j++) {
      for (const side of [-1, 1]) {
        const k = side * (j + 60);
        const down = FROM + (i + roll(i, k, 1) * 0.8) * APART;
        const off = side * (IN + (j + roll(i, k, 2) * 0.7) * APART);
        const low = down / round.length;
        // (open in between, for the view)
        const wood =
          Math.sin(down / 131 + side * 1.4) +
          Math.sin(down / 57 + side * 3) * 0.45;
        if (roll(i, k, 3) > (wood - 0.35 + low * 0.7) * 0.75 + MORE) continue;
        const {x, z} = roundAt(round, down, off);
        // (nor on another stretch of it, or on the straight run)
        if (Math.abs(roundCoords(round, x, z, over).off) < IN - 3) continue;
        const straight = runCoords(line, x, z, over);
        if (Math.abs(straight.off) < 190 && straight.down > 0) continue;
        if (runs.some((r) => Math.abs(roundCoords(r, x, z, over).off) < 60)) {
          continue;
        }
        const size = 0.7 + roll(i, k, 4) * 0.8;
        trees.push({x, z, size, roll: roll(i, k, 5)});
      }
    }
  }
  return trees;
}
