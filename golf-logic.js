// --- GOLF: THE HOLE AND THE BALL ---
// Three short courses (COURSES), laid out from the world's seed on the gentlest
// open ground in each kind of country, and how a ball flies, bounces, rolls and drops on it. Only maths
// here, the same in the terrain workers and in tests: golf-models.js draws
// the hole, golf.js plays it.
// On the hole a place is (s, c): s units from the tee towards the green and c
// to the right of that line. People and clubs are drawn 4 units a meter, so
// the ball's world is too.

import {
  HOLES as ISLAND_HOLES,
  MIDDLE,
  clearings,
  cliffAt,
  curveThrough,
  inland,
  islandHeight,
  toWorld,
} from './golf-island.js';

export const M = 4; // Units a meter

export const GOLF = {
  WIDE: 125, // Half as wide as the ground that's laid
  WANDER: 32, // give or take this
  SHORE: 50, // and at least this far round a pond
  BEHIND: 40, // It goes on this far behind the tee and past the green
  PAST: 70,
  SINK: 5, // How far the land lies under what's drawn on it
  REACH: 290, // Beyond this the land is as it was
  FAIRWAY: 58,
  FAIR: 32, // and a course, going by its worst hole
  GOOD: 5, // A place lying this well will do (traceHole's `bad`)
  CROWDED: 80, // As bad as this right beside something else to do
  GRID: 110, // How far apart the land's looked at while finding them
  GRADE: 0.05,
  OVER_WATER: 9,
  BED_STEP: 25,
  WALK: [540, 950], // From one green to the next tee
  APART: 375, // The next hole keeps this far off the ground laid for another
  CUP: 0.5, // The cup's radius
  BALL: 0.17,
  OUT: 60, // Out of bounds, this far past the edge
};

// Each kind of hole, by its par: how long (tee to green), how much it bends
// (one way, and there and back), and how many places are tried for it
const KINDS = {
  3: {LENGTH: [115 * M, 150 * M], BEND: [0, 20], SNAKE: [0, 0], TRIES: 500},
  4: {
    LENGTH: [285 * M, 325 * M],
    BEND: [130, 190],
    SNAKE: [0, 60],
    TRIES: 900,
  },
  5: {
    LENGTH: [385 * M, 425 * M],
    BEND: [0, 70],
    SNAKE: [130, 175],
    TRIES: 700,
  },
};

// The courses, one in each kind of country: the middle of the first hole is
// within X and Z, `pars` are its holes in the order they're played (add to
// them for a longer course), and `look` is how it's drawn and planted:
//   meadow: ponds, flowers, leafy trees and pines
//   desert: green ribbons through the sand, less water, more bunkers, palms
//           and cactus
//   snow:   between snowbanks and firs, the ponds frozen over: a ball skids
//           across, and can be played from there
export const COURSES = [
  {
    name: 'Meadow golf',
    look: 'meadow',
    X: [-6500, 3200],
    Z: [-6000, 6000],
    pars: [4, 3, 5],
  },
  {
    name: 'Desert golf',
    look: 'desert',
    X: [-12000, 7500],
    Z: [16500, 27000],
    pars: [5, 3, 4],
  },
  {
    name: 'Snow golf',
    look: 'snow',
    X: [-18000, 3000],
    Z: [-27000, -14500],
    pars: [3, 5, 4],
  },
];

/** No ground's laid further than this outside a course's X and Z */
export const courseReach = ({pars}) =>
  pars.reduce(
    (sum, par) => sum + KINDS[par].LENGTH[1] + GOLF.WALK[1],
    GOLF.REACH
  );

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};

// --- WHERE IT IS ---
export function toHole(hole, x, z, out = {}) {
  const dx = x - hole.x;
  const dz = z - hole.z;
  out.s = dx * hole.dx + dz * hole.dz;
  out.c = dz * hole.dx - dx * hole.dz;
  return out;
}
export function fromHole(hole, s, c, out = {}) {
  out.x = hole.x + s * hole.dx - c * hole.dz;
  out.z = hole.z + s * hole.dz + c * hole.dx;
  return out;
}

/** Where the middle of the hole is, s along (it bends a little). */
export const middleAt = ({length, bend, snake, mid}, s) => {
  const t = clamp(s / length, 0, 1);
  if (mid) {
    // (drawn by hand: a table of it, on the island)
    const u = t * (mid.length - 1);
    const i = Math.min(mid.length - 2, Math.floor(u));
    return mid[i] + (mid[i + 1] - mid[i]) * (u - i);
  }
  return (
    (bend + snake * Math.sin(2 * Math.PI * t)) * Math.sin(Math.PI * t) ** 2
  );
};
const offMiddle = (hole, s, c) =>
  Math.hypot(
    Math.max(0, -GOLF.BEHIND - s, s - hole.length - GOLF.PAST),
    c - middleAt(hole, s)
  );
// How far (s, c) is outside its ground, whose edge wanders in and out
function outside(hole, s, c) {
  const at = c > middleAt(hole, s) ? 2 : 0;
  const wander =
    0.62 * Math.sin(s / 88 + hole.p + at) +
    0.38 * Math.sin(s / 41 + hole.q + at);
  // (the same all round where the two sides meet, at its ends)
  const on = smooth((s + 100) / 100) * smooth((hole.length + 130 - s) / 100);
  let out = offMiddle(hole, s, c) - GOLF.WIDE - GOLF.WANDER * wander * on;
  // (and round its ponds, banks and all)
  for (const p of hole.ponds) {
    const [ds, dc] = [s - p.s, c - p.c];
    const far = Math.hypot(ds, dc) - blobRadius(p, Math.atan2(dc, ds));
    out = Math.min(out, far - GOLF.SHORE);
  }
  if (hole.island) {
    // As far as the beach, or over the edge of a cliff and down it
    const {x, z} = fromHole(hole, s, c, _shore);
    const d = inland(x, z);
    const cliff = cliffAt(x, z);
    out -= 110 * cliff * smooth((170 - d) / 60);
    out = Math.max(out, 34 - 28 * cliff - d);
  }
  return out;
}
const _shore = {x: 0, z: 0};

const _at = {s: 0, c: 0};
/** How far (x, z) is from the line between the tee and the green. */
export function fromLine(hole, x, z) {
  const {s, c} = toHole(hole, x, z, _at);
  return Math.hypot(Math.max(0, -s, s - hole.length), c);
}
/** How far (x, z) is outside the ground laid for the hole (less than 0 on
 *  it), or Infinity well away from it. */
export function outsideHole(hole, x, z) {
  const {s, c} = toHole(hole, x, z, _at);
  if (Math.abs(c) > 620 || s < -500 || s > hole.length + 500) return Infinity;
  return outside(hole, s, c);
}

// Greens, tees and bunkers are blobs: {s, c, a, b (half its size along and
// across), p, q (its wobbles)}
export function blobRadius(blob, angle) {
  if (blob.turn) angle -= blob.turn;
  const e = Math.hypot(Math.cos(angle) / blob.a, Math.sin(angle) / blob.b);
  const wobble =
    blob.w *
    (Math.sin(2 * angle + blob.p) * 0.6 + Math.sin(3 * angle + blob.q) * 0.4);
  return (1 + wobble) / e;
}
/** Roughly how far (s, c) is outside a blob, less than 0 inside. */
export function outsideBlob(blob, s, c) {
  const ds = s - blob.s;
  const dc = c - blob.c;
  const far = Math.hypot(ds, dc);
  if (far > blob.a + blob.b + 60) return 60;
  return far - blobRadius(blob, Math.atan2(dc, ds));
}

/** Where the path beside the hole runs, `s` along. */
export const pathAt = (hole, s) =>
  middleAt(hole, s) +
  hole.path * (96 + 9 * Math.sin(s / 70 + hole.q) + 5 * Math.sin(s / 29));

export function fairwayHalf({length, q}, s) {
  // (rounded off at both ends)
  const round = (u) => Math.sqrt(1 - (1 - clamp(u, 0, 1)) ** 2);
  const on = round((s - 125) / 90) * round((length - 40 - s) / 70);
  return on * GOLF.FAIRWAY * (1 + 0.24 * Math.sin(s / 105 + q));
}

function bedAt(hole, s, c) {
  if (hole.island) {
    const {x, z} = fromHole(hole, s, c, _shore);
    return islandHeight(x, z);
  }
  const {bed} = hole;
  const u = clamp(s / GOLF.BED_STEP + hole.bedFrom, 0, bed.length - 1.001);
  const i = Math.floor(u);
  const t = u - i;
  const at = (k) => bed[clamp(k, 0, bed.length - 1)];
  // (a curve through them, so the ball feels no joins)
  const m0 = (at(i + 1) - at(i - 1)) / 2;
  const m1 = (at(i + 2) - at(i)) / 2;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    at(i) * (2 * t3 - 3 * t2 + 1) +
    m0 * (t3 - 2 * t2 + t) +
    at(i + 1) * (3 * t2 - 2 * t3) +
    m1 * (t3 - t2)
  );
}

/** The ground at (x, z), `n` before, laid level under the hole. */
export function carveHole(hole, n, x, z) {
  const {WIDE, REACH, SINK} = GOLF;
  const out = outsideHole(hole, x, z);
  if (out > REACH - WIDE) return n;
  const {s, c} = _at;
  if (hole.island) {
    // The land's the right shape already: only sunk under what's drawn, and
    // its cliffs set back behind theirs
    if (out >= 0) return n;
    const under = 1 - smooth(out / 55 + 1);
    let y = islandHeight(x, z, 45 * under) - SINK * under;
    for (const p of hole.ponds) {
      const dig = 1 - smooth((outsideBlob(p, s, c) - 12) / 46);
      if (dig > 0) y += Math.min(0, p.level - 1 - y) * dig;
    }
    return Math.min(n, y);
  }
  let bed = bedAt(hole, s, c);
  // (dug out under the ponds)
  for (const p of hole.ponds) {
    const dig = 1 - smooth((outsideBlob(p, s, c) - 12) / 46);
    if (dig > 0) bed += Math.min(0, p.level - 1 - bed) * dig;
  }
  if (out < 0) return bed - SINK * (1 - smooth(out / 55 + 1));
  return bed + (n - bed) * smooth(out / (REACH - WIDE));
}

const BANK = 30; // From the water up to the grass round it
/** The height of what's drawn at (s, c): mown grass, greens, sand and the
 *  water's top. */
export function holeHeight(hole, s, c) {
  const {green, tee, bunkers, ponds, p, q} = hole;
  let y =
    bedAt(hole, s, c) +
    1.1 * Math.sin(s / 95 + p) * Math.sin(c / 62 + q) +
    0.5 * Math.sin(s / 43 + q) * Math.cos(c / 37 + p);
  const onTee = 1 - smooth(outsideBlob(tee, s, c) / 24);
  if (onTee > 0) y += (bedAt(hole, tee.s, tee.c) + 1.6 - y) * onTee;
  const onGreen = 1 - smooth(outsideBlob(green, s, c) / 46);
  if (onGreen > 0) {
    const ds = s - green.s;
    const dc = c - green.c;
    const top =
      bedAt(hole, green.s, green.c) +
      2 +
      ds * green.tiltS +
      dc * green.tiltC +
      0.3 * Math.sin(ds / 17 + p) * Math.sin(dc / 21 + q);
    y += (top - y) * onGreen;
  }
  for (const b of bunkers) {
    const d = outsideBlob(b, s, c);
    if (d < 12) y += d < 0 ? 0 : 0.45 * Math.sin((d / 12) * Math.PI);
    if (d < 0) y -= 2 * smooth(-d / 11);
  }
  for (const p of ponds) {
    const d = outsideBlob(p, s, c);
    if (d < BANK) y = p.level + (y - p.level) * smooth(d / BANK);
  }
  // Down into the land at its edge
  return y - (GOLF.SINK + 1) * smooth((outside(hole, s, c) + 20) / 40);
}

/** What (x, z) is: 'tee', 'green', 'sand', 'water', 'ice', 'fairway', 'rough' or 'out'. */
export function lieAt(hole, x, z) {
  const out = outsideHole(hole, x, z);
  if (hole.island) {
    const d = inland(x, z);
    if (d < 1) return 'water';
    if (d < 58 && out > -26 && cliffAt(x, z) < 0.3) return 'sand';
  }
  if (out > GOLF.OUT) return 'out';
  const {s, c} = _at;
  if (hole.ponds.some((p) => outsideBlob(p, s, c) < 0))
    return hole.look === 'snow' ? 'ice' : 'water';
  if (hole.bunkers.some((b) => outsideBlob(b, s, c) < -1)) return 'sand';
  if (outsideBlob(hole.green, s, c) < 0) return 'green';
  if (outsideBlob(hole.tee, s, c) < 0) return 'tee';
  // (and the apron, mown round the green)
  if (outsideBlob(hole.green, s, c) < 14) return 'fairway';
  return Math.abs(c - middleAt(hole, s)) < fairwayHalf(hole, s)
    ? 'fairway'
    : 'rough';
}

/**
 * The holes of the day's course in one of COURSES: up to pars.length of them, each beginning a short walk from
 * the last green, or [] if there's nowhere for one. `random` (0 to 1 each
 * call) draws it, `height(x, z)` is the land without it and `blocked(x, z)`
 * whether something's in the way. `crowd(x, z)`, 0 to 1, is how much else
 * there is to do nearby: it's kept away from that if it can be. `rough(x, z)`
 * is a quicker `height` to look for places by, without what's been built.
 */
export function traceCourse(
  region,
  random,
  height,
  blocked,
  water,
  crowd = () => 0,
  rough = height
) {
  // Looking for places, the land's only asked for every so often, and each
  // spot once: it's slow to work out
  const {GRID} = GOLF;
  const known = new Map();
  const roughly = (x, z) => {
    const i = Math.round(x / GRID);
    const j = Math.round(z / GRID);
    const key = i * 100000 + j;
    let y = known.get(key);
    if (y === undefined) known.set(key, (y = rough(i * GRID, j * GRID)));
    return y;
  };
  const inTheWay = (x, z) => roughly(x, z) < water + 6 || blocked(x, z);
  let best = [];
  let least = Infinity;
  // (somewhere else, if there's no room for them all or it's too rough)
  for (let t = 0; t < 9 && least > (t < 4 ? GOLF.FAIR : 999); t++) {
    const holes = [];
    for (const par of region.pars) {
      const site = findSite(
        random,
        roughly,
        inTheWay,
        water,
        crowd,
        region,
        par,
        holes
      );
      if (!site) break;
      holes.push(layHole(random, rough, water, site));
    }
    const bad =
      Math.max(0, ...holes.map((hole) => hole.bad)) +
      1000 * (region.pars.length - holes.length);
    if (bad < least) {
      least = bad;
      best = holes;
    }
  }
  // (one breeze for them all)
  for (const hole of best) hole.wind = best[0].wind;
  return best;
}

// The best place for a hole of that kind, near the last of `holes` and clear
// of them all, or null
function findSite(random, height, inTheWay, water, crowd, region, par, holes) {
  const kind = KINDS[par];
  const {GOOD, WALK, APART} = GOLF;
  const between = ([lo, hi]) => lo + (hi - lo) * random();
  const last = holes.at(-1);
  const green = last && fromHole(last, last.length, 0);
  let best = null;
  for (let t = 0; t < kind.TRIES && !(best?.bad < GOOD); t++) {
    const length = between(kind.LENGTH);
    const way = random() * Math.PI * 2;
    const dx = Math.sin(way);
    const dz = Math.cos(way);
    const off = random() * Math.PI * 2;
    const walk = between(WALK);
    const x = last
      ? green.x + Math.sin(off) * walk
      : between(region.X) - (dx * length) / 2;
    const z = last
      ? green.z + Math.cos(off) * walk
      : between(region.Z) - (dz * length) / 2;
    const bend = between(kind.BEND) * (random() < 0.5 ? 1 : -1);
    const snake = between(kind.SNAKE) * (random() < 0.5 ? 1 : -1);
    const hole = {x, z, dx, dz, length, bend, snake, par, look: region.look};
    if (holes.some((other) => !clearOf(hole, other, APART))) continue;
    let bad = 0;
    let first = 0;
    let before = 0;
    // (from end to end, giving up once it's worse than the best)
    const enough = (best?.bad ?? Infinity) * 11;
    for (let k = 0; k <= 10 && bad < enough; k++) {
      const s = -90 + (k / 10) * (length + 220);
      const row = [-150, 0, 150].map((c) => {
        const at = fromHole(hole, s, middleAt(hole, s) + c);
        const y = height(at.x, at.z);
        if (y < water + 6) bad = Infinity;
        return y;
      });
      bad += Math.abs(row[0] - row[1]) + Math.abs(row[2] - row[1]);
      if (k) bad += Math.abs(row[1] - before) * 0.8;
      else first = row[1];
      before = row[1];
    }
    if (bad >= enough) continue;
    let near = 0;
    for (const s of [0, length / 2, length]) {
      const at = fromHole(hole, s, 0);
      near = Math.max(near, crowd(at.x, at.z));
    }
    bad += near * GOLF.CROWDED * 11;
    // (uphill hides the green)
    bad = bad / 11 + Math.max(0, before - first) * 0.06;
    // (what's in the way is slow to ask, so only for one that would do)
    if (bad >= (best?.bad ?? Infinity) || isBlocked(hole, inTheWay)) continue;
    best = {...hole, bad};
  }
  return best;
}

// Whether something's in the way anywhere on the ground for a hole
function isBlocked(hole, inTheWay) {
  const rows = Math.ceil((hole.length + 220) / 140);
  for (let k = 0; k <= rows; k++) {
    const s = -90 + (k / rows) * (hole.length + 220);
    for (const c of [0, -170, 170]) {
      const {x, z} = fromHole(hole, s, middleAt(hole, s) + c);
      if (inTheWay(x, z)) return true;
    }
  }
  return false;
}

// Whether all of `hole` is `gap` or more from the ground laid for `other`
function clearOf(hole, other, gap) {
  const from = -GOLF.BEHIND;
  const long = hole.length + GOLF.PAST - from;
  for (let k = 0; k <= 12; k++) {
    const s = from + (k / 12) * long;
    const {x, z} = fromHole(hole, s, middleAt(hole, s));
    if (outsideHole(other, x, z) < gap) return false;
  }
  return true;
}

const sumOf = (list) => list.reduce((a, b) => a + b, 0);
// The rest of a hole found by findSite: its ground, green, bunkers and cup
function layHole(random, height, water, hole) {
  const {WIDE, BEHIND, PAST, BED_STEP} = GOLF;
  const between = ([lo, hi]) => lo + (hi - lo) * random();
  // Its ground: the land's own rise and fall, smoothed
  const {length} = hole;
  const from = Math.ceil((BEHIND + WIDE) / BED_STEP) + 2;
  const count = from + Math.ceil((length + PAST + WIDE) / BED_STEP) + 3;
  let bed = Array.from({length: count}, (_, i) => {
    const s = (i - from) * BED_STEP;
    let sum = 0;
    for (const c of [-70, 0, 70]) {
      const {x, z} = fromHole(hole, s, middleAt(hole, s) + c);
      sum += height(x, z);
    }
    return Math.max(sum / 3, water + GOLF.OVER_WATER);
  });
  const rise = GOLF.GRADE * BED_STEP;
  const limit = (sign) => {
    const a = bed.slice();
    const pick = sign > 0 ? Math.max : Math.min;
    for (let i = 1; i < count; i++) a[i] = pick(a[i], a[i - 1] - rise * sign);
    for (let i = count - 2; i >= 0; i--) {
      a[i] = pick(a[i], a[i + 1] - rise * sign);
    }
    return a;
  };
  const above = limit(1);
  const below = limit(-1);
  bed = above.map((v, i) => (v + below[i]) / 2);
  for (let pass = 0; pass < 14; pass++) {
    bed = bed.map(
      (v, i) => (bed[Math.max(0, i - 1)] + 2 * v + (bed[i + 1] ?? v)) / 4
    );
  }
  hole.bed = Float64Array.from(bed);
  hole.bedFrom = from;

  const wobble = () => ({
    p: random() * Math.PI * 2,
    q: random() * Math.PI * 2,
  });
  Object.assign(hole, wobble(), {ponds: []});
  hole.tee = {s: 0, c: 0, a: 24, b: 17, w: 0.03, ...wobble()};
  hole.green = {
    s: length,
    c: 0,
    a: between([46, 56]),
    b: between([40, 50]),
    w: 0.11,
    ...wobble(),
    // Falling towards you, mostly, and a little to one side
    tiltS: between([0.012, 0.024]),
    tiltC: between([0.006, 0.018]) * (random() < 0.5 ? 1 : -1),
  };
  // Water, sand, flowers and trees, each where it's clear of what's there
  hole.bunkers = [];
  hole.beds = [];
  hole.trees = [];
  const {green, tee} = hole;
  const desert = hole.look === 'desert';
  const snow = hole.look === 'snow';
  const sideOf = () => (random() < 0.5 ? 1 : -1);
  const patches = () => [green, tee, ...hole.ponds, ...hole.bunkers];
  const clear = (s, c, gap, among = patches()) =>
    among.every((p) => outsideBlob(p, s, c) > gap);
  const pond = (s, c, a, b) => {
    const p = {s, c, a, b, w: 0.2, ...wobble()};
    // Level, a little under its lowest bank
    p.level =
      Math.min(...[-1, 0, 1].map((k) => bedAt(hole, s + k * a, c))) - 2.2;
    hole.ponds.push(p);
  };
  const bunker = (s, c, a, b) => {
    if (clear(s, c, Math.max(a, b) + 5)) {
      hole.bunkers.push({s, c, a, b, w: 0.3, ...wobble()});
    }
  };
  // The inside of the bend at s
  const inside = (s) => {
    const m = (d) => middleAt(hole, clamp(s + d, 0, length));
    return Math.sign(m(-150) + m(150) - 2 * m(0)) || 1;
  };
  const beside = (s, side, far) => middleAt(hole, s) + side * far;
  if (hole.par === 3) {
    // Over the water, with some of it round to one side
    const s = length * between([0.5, 0.56]);
    pond(s, sideOf() * between([8, 26]), between([46, 60]), between([78, 92]));
  } else {
    // By the green, or in the crook of a bend; a long hole has both
    const [near, far] = [length - between([160, 195]), length * 0.52];
    const both = hole.par > 4 && !desert;
    const first = random() < 0.5;
    if (both || first) {
      const side = sideOf();
      pond(near, beside(near, side, 76), between([66, 84]), between([34, 42]));
    }
    if (both || !first) {
      const s = far + between([-40, 40]);
      const c = beside(s, inside(s), between([72, 82]));
      pond(s, c, between([80, 105]), between([38, 46]));
    }
  }
  const side = sideOf();
  bunker(length - 38, side * 78, 27, 17);
  bunker(length + 30, -side * 80, 30, 16);
  bunker(length - 34, -side * 86, 20, 15);
  bunker(length + 78, side * between([5, 40]), 17, 30);
  if (hole.par > 3) {
    // Where long shots come down: a few together
    for (const share of hole.par > 4 ? [0.36, 0.62] : [0.56]) {
      const s = length * (share + between([0, 0.06]));
      const at = -inside(s);
      bunker(s, beside(s, at, 56), 27, 15);
      bunker(s + 62, beside(s + 62, at, 70), 21, 14);
      bunker(s + 30, beside(s + 30, at, 106), 18, 12);
    }
  }
  // Great patches of bare sand down the sides
  for (let s = 260; desert && s < length - 190; s += between([110, 190])) {
    const a = between([30, 48]);
    bunker(s, beside(s, sideOf(), between([92, 112])), a, between([15, 24]));
  }
  for (const at of [-1, 1]) {
    hole.beds.push({s: between([-6, 6]), c: at * 34, a: 13, b: 5, w: 0.2});
    Object.assign(hole.beds.at(-1), wobble());
  }

  // The side with less water has the path
  hole.path =
    -Math.sign(sumOf(hole.ponds.map((p) => p.c - middleAt(hole, p.s)))) || 1;

  // Trees in clumps down both sides, and a few behind the green. None where
  // you'd hit from the tee
  const plant = (s, c) => {
    const {x, z} = fromHole(hole, s, c);
    const out = outsideHole(hole, x, z);
    if (out > 45 || !clear(s, c, 17)) return;
    if (Math.abs(c - pathAt(hole, s)) < 7) return;
    if (Math.abs(c - middleAt(hole, s)) < fairwayHalf(hole, s) + 20) return;
    if (s < 330 && Math.abs(c) < 62) return;
    if (hole.trees.some((t) => Math.hypot(t.s - s, t.c - c) < 16)) return;
    // The first or the second of the look's two kinds (golf-models.js): in
    // the desert, palms by the water and the green, and cactus elsewhere
    const near = Math.min(
      ...[...hole.ponds, green].map((p) => outsideBlob(p, s, c))
    );
    const kind = desert
      ? Number(near > 50)
      : Number(Math.sin(s / 170 + hole.p) + random() * 0.8 - 0.4 > 0.35);
    const size = between([0.8, 1.25]);
    const turn = random() * Math.PI * 2;
    hole.trees.push({s, c, x, z, kind, size, turn});
  };
  for (const at of [-1, 1]) {
    for (let s = -60; s < length + 60; s += 8) {
      const wave = Math.sin(s / 62 + hole.q + at * 1.7);
      const clump = desert ? wave * 0.3 + 0.2 : wave + (snow ? 0.9 : 0.6);
      if (random() > clump) continue;
      const least = Math.max(46, fairwayHalf(hole, s) + 24);
      plant(s + between([-7, 7]), beside(s, at, between([least, 158])));
    }
  }
  // (an oasis round the water)
  for (const p of desert ? hole.ponds : []) {
    for (let k = 0; k < 22; k++) {
      const a = random() * Math.PI * 2;
      const r = blobRadius(p, a) + between([18, 48]);
      plant(p.s + Math.cos(a) * r, p.c + Math.sin(a) * r);
    }
  }
  for (let k = 0; k < (desert ? 14 : 26); k++) {
    plant(length + between([84, 145]), between([-125, 125]));
  }

  const turn = random() * Math.PI * 2;
  const out = between([10, 24]);
  hole.cup = fromHole(
    hole,
    length + Math.cos(turn) * out,
    Math.sin(turn) * out
  );
  const breeze = random() * Math.PI * 2;
  hole.wind = {
    speed: between([1, 5]), // meters a second
    x: Math.sin(breeze),
    z: Math.cos(breeze),
  };
  return hole;
}

// --- THE ISLAND'S HOLES (golf-island.js) ---
const TREES = 780;
/** The island's nine, the same every day but for the breeze, which `random`
 *  draws. */
export function layIsland(random) {
  const steady = randomFrom(9);
  const wobble = () => ({
    p: steady() * Math.PI * 2,
    q: steady() * Math.PI * 2,
  });
  const breeze = random() * Math.PI * 2;
  const wind = {
    speed: 1 + 4 * random(),
    x: Math.sin(breeze),
    z: Math.cos(breeze),
  };
  const holes = ISLAND_HOLES.map(
    ({name, par, line, green, sand, pond = []}) => {
      const [from, to] = [line[0], line[line.length - 1]];
      const tee = toWorld(...from);
      const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const hole = {
        name,
        par,
        look: 'island',
        island: true,
        bad: 0,
        ...tee,
        dx: (to[0] - from[0]) / long,
        dz: (to[1] - from[1]) / long,
        length: long * M,
        ...wobble(),
        ponds: [],
        wind,
      };
      const place = ([x, y]) => {
        const p = toWorld(x, y);
        return toHole(hole, p.x, p.z);
      };
      // Its middle, every so often along it
      const way = curveThrough(line, 40).map(place);
      const steps = Math.round(hole.length / 12);
      let k = 0;
      hole.mid = Array.from({length: steps + 1}, (_, i) => {
        const s = (i / steps) * hole.length;
        while (k < way.length - 2 && way[k + 1].s < s) k++;
        const [a, b] = [way[k], way[k + 1]];
        return a.c + (b.c - a.c) * clamp((s - a.s) / (b.s - a.s), 0, 1);
      });
      const heading = Math.atan2(hole.dz, hole.dx);
      const blob = ({x, y, a, b, turn}, w) => ({
        ...place([x, y]),
        a: a * M,
        b: b * M,
        turn: (turn * Math.PI) / 180 - heading,
        w,
        ...wobble(),
      });
      hole.tee = {s: 0, c: 0, a: 24, b: 17, w: 0.03, ...wobble()};
      hole.green = {
        ...blob({...green, x: to[0], y: to[1]}, 0.08),
        tiltS: 0.012 + 0.01 * steady(),
        tiltC: (0.006 + 0.01 * steady()) * (steady() < 0.5 ? 1 : -1),
      };
      hole.bunkers = sand.map((b) => blob(b, 0.2));
      for (const b of pond) {
        const p = blob(b, 0.12);
        p.level = Infinity;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const r = blobRadius(p, a) + 12;
          const [s, c] = [p.s + Math.cos(a) * r, p.c + Math.sin(a) * r];
          p.level = Math.min(p.level, bedAt(hole, s, c) - 2.2);
        }
        hole.ponds.push(p);
      }
      hole.beds = [-1, 1].map((side) => ({
        s: 0,
        c: side * 34,
        a: 13,
        b: 5,
        w: 0.2,
        ...wobble(),
      }));
      // The path on the side away from the sea
      const inlandAt = (c) => {
        const p = fromHole(
          hole,
          hole.length / 2,
          middleAt(hole, hole.length / 2) + c
        );
        return inland(p.x, p.z);
      };
      hole.path = inlandAt(100) > inlandAt(-100) ? 1 : -1;
      const turn = steady() * Math.PI * 2;
      const off = 10 + 12 * steady();
      hole.cup = fromHole(
        hole,
        hole.length + Math.cos(turn) * off,
        Math.sin(turn) * off
      );
      hole.trees = [];
      return hole;
    }
  );

  // Trees all over it, in woods, each with the hole it's nearest: palms by
  // the beaches, pines up the hill and by the cliffs, leafy ones elsewhere
  const taken = new Map();
  let count = 0;
  for (let t = 0; t < 12000 && count < TREES; t++) {
    const x = MIDDLE.x + (steady() - 0.5) * 1240 * M;
    const z = MIDDLE.z + (steady() - 0.5) * 790 * M;
    const share = steady();
    const d = inland(x, z);
    if (d < 40 || clearings(x, z) < 0) continue;
    const wave =
      Math.sin(x / 188 + 1) * Math.cos(z / 156) + 0.5 * Math.sin((x + z) / 92);
    let nearest = null;
    let least = Infinity;
    const busy = holes.some((hole) => {
      const {s, c} = toHole(hole, x, z);
      const along = Math.max(0, -s, s - hole.length);
      const off = Math.hypot(along, c - middleAt(hole, s));
      if (off < least) {
        least = off;
        nearest = hole;
      }
      return (
        (s > -40 && off < 84) ||
        (s > -30 && s < 330 && Math.abs(c) < 62) ||
        Math.abs(c - pathAt(hole, s)) < 9 ||
        (outsideHole(hole, x, z) < 0 && holeHeight(hole, s, c) < 47) ||
        [hole.green, hole.tee, ...hole.ponds, ...hole.bunkers].some(
          (p) => outsideBlob(p, s, c) < 18
        )
      );
    });
    if (busy || (wave < (least < 190 ? 0.1 : -0.35) && share > 0.1)) continue;
    // (the dunes are nearly bare)
    if (nearest === holes[6] && least < 260 && share > 0.12) continue;
    const key = `${Math.floor(x / 27)},${Math.floor(z / 27)}`;
    if (taken.has(key)) continue;
    taken.set(key, true);
    const high = islandHeight(x, z);
    const kind =
      d < 150 && high < 75 ? 2 : high > 100 || steady() < 0.12 ? 1 : 0;
    const {s, c} = toHole(nearest, x, z);
    const size = 0.8 + 0.45 * steady();
    const turn = steady() * Math.PI * 2;
    nearest.trees.push({s, c, x, z, kind, size, turn});
    count++;
  }
  return holes;
}
function randomFrom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- CLUBS ---
// How far a full swing carries (meters), how high it goes up (degrees), and
// how much spin takes off its bounces along the ground. The putter's reaches are rolls.
export const CLUBS = [
  {id: 'driver', reach: 190, loft: 19, spin: 0.62},
  {id: 'long', reach: 150, loft: 28, spin: 0.76},
  {id: 'short', reach: 115, loft: 38, spin: 0.82},
  {id: 'wedge', reach: 75, loft: 50, spin: 0.88},
  {id: 'putter', reach: 25, putts: [5, 12, 25]},
];
export const PUTTER = CLUBS.length - 1;
// What's left of it out of each kind of ground
export const FROM = {
  tee: 1,
  fairway: 1,
  green: 1,
  rough: 0.82,
  sand: 0.6,
  ice: 0.9,
  out: 0.82,
};

// Swinging past full: how much farther it goes at the most, and how far it may
// then drift to either side by the time it lands (a share of its distance)
export const PAST = {FARTHER: 0.12, DRIFT: 0.11};
/** A shot swung past full (`past`, 0 to 1): `far` units as a full one goes,
 *  and `luck` (-1 to 1) for which way it drifts and how much of the most. */
export function pastFull(far, past, luck = 0) {
  const on = far * (1 + PAST.FARTHER * past);
  return {far: on, drift: on * PAST.DRIFT * past * luck};
}

/** How far a full swing goes (units) with a club at `far` units to go. */
export function reachOf(club, lie, far) {
  if (club.putts) {
    const m = far / M;
    return (club.putts.find((p) => p > m * 1.25) ?? club.reach) * M;
  }
  return club.reach * FROM[lie] * M;
}

/** Whether the putter's any use for a ball lying there, `far` units from the
 *  cup: on the green, or on grass close by it. */
export const canPutt = (lie, far) =>
  lie === 'green' || ((lie === 'fairway' || lie === 'rough') && far < 30 * M);

/** Whether it's mown grass all the way to the cup from a ball just off the
 *  green, for the putter to be handed to you there. */
export function mownToCup(hole, {x, z}) {
  const {cup} = hole;
  const far = Math.hypot(cup.x - x, cup.z - z);
  if (far > 20 * M) return false;
  const n = Math.ceil(far / 3);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const lie = lieAt(hole, x + (cup.x - x) * t, z + (cup.z - z) * t);
    if (lie !== 'fairway' && lie !== 'green') return false;
  }
  return true;
}

/** The club to hand for a ball lying there, `far` units from the cup (`mown`
 *  if it's short grass all the way). */
export function clubFor(lie, far, mown = false) {
  if (lie === 'green' || mown) return PUTTER;
  let pick = 0;
  for (let i = 0; i < PUTTER; i++) {
    if (reachOf(CLUBS[i], lie, far) >= far * 0.98) pick = i;
  }
  return lie !== 'tee' && pick === 0 ? 1 : pick;
}

// --- THE BALL ---
const G = 9.81 * M;
const STEP = 1 / 240;
// Rolling: what it loses a second (units), and the bounce: how much comes
// back up, and how much goes on along
const GROUND = {
  tee: {drag: 1.6 * M, up: 0.36, along: 0.72},
  green: {drag: 0.62 * M, up: 0.3, along: 0.68},
  fairway: {drag: 1.7 * M, up: 0.36, along: 0.72},
  rough: {drag: 4.6 * M, up: 0.24, along: 0.52},
  sand: {drag: 13 * M, up: 0.04, along: 0.2},
  ice: {drag: 0.5 * M, up: 0.4, along: 0.8},
  out: {drag: 4.6 * M, up: 0.24, along: 0.52},
};
// A ball that came down out of the air is spinning back: on grass it loses at
// least this much a second as it rolls, where a putt runs on
const BITES = 2.6 * M;
const WIND = 0.24; // How hard it pushes, a second, for each m/s of wind
const DROPS_AT = 2.9 * M; // A ball rolling faster than this runs over the cup
const CUP_DROP = GOLF.CUP * 1.2; // Matches drawn dark cup + overhanging lip
// Drawn, the rim's 0.69 out, and the ball's up to 0.4 across the green: one this
// near looks as if it touched the hole, so it's caught and curls in
const CUP_CATCH = 1.12;
const CATCH_TURN = 26; // (how fast it turns to the hole, a second)
const CUP_PULL = 2.4; // One dying within this (0.6 m) leans in
const CUP_PULL_EXTRA = 1.15 * M; // Net pull over green drag so dying balls never freeze on the rim
// The pin: the pole's thin, but the ball's drawn big, so it's hit when it looks
// it. It takes most of the ball's pace, square on nearly all of it, and the
// harder it's hit the more comes back
const PIN = {R: 0.6, HIGH: 15, SOFT: 0.05, HARD: 0.2, FAST: 28 * M, PAST: 0.55};

export const newBall = (x, y, z) => ({
  x,
  y,
  z,
  vx: 0,
  vy: 0,
  vz: 0,
  air: false,
  flew: false, // Hit through the air, not along the ground
  moving: false,
  holed: false,
  spin: 0,
  curlX: 0, // How it bends through the air, a second each second
  curlZ: 0,
  rang: 0, // How hard it hit the pin in the last steps (units a second)
  bounced: 0, // How hard it landed in the last step (units a second)
  owed: 0,
});

// What a ball rolling `far` units along the ground towards `yaw` loses
function dragOver(hole, ball, far, yaw) {
  const n = Math.max(1, Math.ceil(far / 2));
  const step = far / n;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const d = (i + 0.5) * step;
    const x = ball.x + Math.sin(yaw) * d;
    const z = ball.z + Math.cos(yaw) * d;
    sum += GROUND[lieAt(hole, x, z)].drag * step;
  }
  return sum;
}

/** Hits it: `far` units (carried, or rolled on a level green) towards
 *  `yaw` (sin x, cos z), bending `drift` units to the right (or left, if
 *  less than 0) by the time it's down. On a `hole`, a putt is hit as hard as
 *  it takes over what's in its way, so it gets there through the rough too. */
export function hit(ball, club, far, yaw, drift = 0, hole = null) {
  let along;
  let curl = 0;
  if (club.putts) {
    along = Math.sqrt(
      2 * (hole ? dragOver(hole, ball, far, yaw) : GROUND.green.drag * far)
    );
    ball.vy = 0;
    ball.air = ball.flew = false;
  } else {
    const loft = (club.loft * Math.PI) / 180;
    const speed = Math.sqrt((far * G) / Math.sin(2 * loft));
    along = speed * Math.cos(loft);
    ball.vy = speed * Math.sin(loft);
    curl = (drift * G * G) / (2 * ball.vy * ball.vy);
    ball.air = ball.flew = true;
  }
  ball.vx = Math.sin(yaw) * along;
  ball.vz = Math.cos(yaw) * along;
  ball.spin = club.spin ?? 0;
  ball.curlX = -Math.cos(yaw) * curl;
  ball.curlZ = Math.sin(yaw) * curl;
  ball.moving = true;
  ball.bounced = 0;
  ball.owed = 0;
}

const _slope = {x: 0, z: 0};
function slopeAt(ground, x, z) {
  const d = 0.6;
  _slope.x = (ground(x + d, z) - ground(x - d, z)) / (2 * d);
  _slope.z = (ground(x, z + d) - ground(x, z - d)) / (2 * d);
  return _slope;
}

// Into the pin and off it: dropping beside it, or in, or off to one side
function hitPin(ball, {cup}, ground) {
  const dx = ball.x - cup.x;
  const dz = ball.z - cup.z;
  const gap = Math.hypot(dx, dz);
  if (gap >= PIN.R || ball.y > ground(cup.x, cup.z) + PIN.HIGH) return;
  const speed = Math.hypot(ball.vx, ball.vz);
  const [ux, uz] = gap > 0.01 ? [dx / gap, dz / gap] : [0, 0];
  const into = -(ball.vx * ux + ball.vz * uz);
  if (into <= 0 || speed < DROPS_AT / 2) return;
  const back = into * (PIN.SOFT + PIN.HARD * Math.min(1, into / PIN.FAST));
  ball.vx = (ball.vx + into * ux) * PIN.PAST + back * ux;
  ball.vz = (ball.vz + into * uz) * PIN.PAST + back * uz;
  ball.vy *= 0.5;
  ball.curlX = ball.curlZ = 0;
  ball.rang = Math.max(ball.rang, into);
}

function stepOnce(ball, hole, ground, wind, pin = true) {
  const h = STEP;
  // (it's out for a putt)
  if (pin && ball.flew) hitPin(ball, hole, ground);
  const cx = hole.cup.x - ball.x;
  const cz = hole.cup.z - ball.z;
  if (ball.air) {
    ball.vy -= G * h;
    ball.vx += ball.curlX * h;
    ball.vz += ball.curlZ * h;
    if (wind) {
      ball.vx += wind.x * wind.speed * WIND * M * h;
      ball.vz += wind.z * wind.speed * WIND * M * h;
    }
    ball.x += ball.vx * h;
    ball.y += ball.vy * h;
    ball.z += ball.vz * h;
    const y = ground(ball.x, ball.z);
    if (ball.y > y) return;
    ball.y = y;
    ball.curlX = ball.curlZ = 0;
    // Straight in
    if (
      Math.hypot(cx, cz) < CUP_CATCH &&
      Math.hypot(ball.vx, ball.vz) < DROPS_AT * 2
    ) {
      drop(ball, hole);
      return;
    }
    const lie = lieAt(hole, ball.x, ball.z);
    if (lie === 'water') {
      ball.bounced = Math.max(ball.bounced, 10);
      stop(ball);
      return;
    }
    const like = GROUND[lie];
    const {x: gx, z: gz} = slopeAt(ground, ball.x, ball.z);
    const l = Math.hypot(gx, 1, gz);
    const into = (ball.vy - ball.vx * gx - ball.vz * gz) / l;
    if (into >= 0) return;
    ball.bounced = Math.max(ball.bounced, -into);
    // (ice gives the spin little to bite on)
    const bite = lie === 'ice' ? ball.spin / 2 : ball.spin;
    const keep = like.along * (1 - bite);
    ball.spin *= 0.5;
    // (along the ground, slowed; off it, a bit comes back)
    const back = -into * like.up;
    ball.vx = (ball.vx + (into * gx) / l) * keep - (back * gx) / l;
    ball.vz = (ball.vz + (into * gz) / l) * keep - (back * gz) / l;
    ball.vy = (ball.vy - into / l) * keep + back / l;
    if (back < 0.7 * M) ball.air = false;
    return;
  }
  const lie = lieAt(hole, ball.x, ball.z);
  if (lie === 'water') {
    ball.bounced = Math.max(ball.bounced, 10);
    stop(ball);
    return;
  }
  const like = GROUND[lie];
  const {x: gx, z: gz} = slopeAt(ground, ball.x, ball.z);
  let pullX = (-gx * G * 5) / 7;
  let pullZ = (-gz * G * 5) / 7;
  let speed = Math.hypot(ball.vx, ball.vz);
  const drag =
    ball.flew && lie !== 'ice' ? Math.max(like.drag, BITES) : like.drag;
  const far0 = Math.hypot(cx, cz);
  if (far0 < CUP_DROP && speed < DROPS_AT) {
    drop(ball, hole);
    return;
  }
  // (the wider it is of the middle, the slower it has to be)
  const wide = Math.max(0, (far0 - CUP_DROP) / (CUP_CATCH - CUP_DROP));
  if (wide < 1 && speed < DROPS_AT * (1 - 0.35 * wide)) {
    const pace = Math.max(speed, 0.8 * M);
    const turn = Math.min(1, CATCH_TURN * h);
    ball.vx += ((cx / far0) * pace - ball.vx) * turn;
    ball.vz += ((cz / far0) * pace - ball.vz) * turn;
    speed = Math.hypot(ball.vx, ball.vz);
  } else if (far0 < CUP_PULL) {
    // Dying near the cup, it leans in (faster near the lip, gentle gimme pull out to CUP_PULL)
    const t = Math.max(0, (far0 - CUP_DROP) / (CUP_PULL - CUP_DROP));
    const maxSpeed = (0.9 - 0.45 * t) * M;
    if (speed < maxSpeed) {
      const pull = drag + CUP_PULL_EXTRA;
      pullX += (cx / far0) * pull;
      pullZ += (cz / far0) * pull;
    }
  }
  if (speed < 0.25 && Math.hypot(pullX, pullZ) < drag) {
    ball.vx = ball.vy = ball.vz = 0;
    ball.moving = false;
    return;
  }
  const slow = speed > 0 ? Math.max(0, 1 - (drag * h) / speed) : 0;
  ball.vx = ball.vx * slow + pullX * h;
  ball.vz = ball.vz * slow + pullZ * h;
  ball.x += ball.vx * h;
  ball.z += ball.vz * h;
  const y = ground(ball.x, ball.z);
  speed = Math.hypot(ball.vx, ball.vz);
  // Over a lip it takes off
  const fall = ball.y - y;
  if (speed > 6 * M && fall > speed * h * 0.35) {
    ball.air = true;
    ball.vy = 0;
    return;
  }
  ball.y = y;
  const far = Math.hypot(hole.cup.x - ball.x, hole.cup.z - ball.z);
  if (far < CUP_DROP) {
    if (speed < DROPS_AT) drop(ball, hole);
    else {
      // Too fast: it catches the rim, and loses some of its pace
      ball.vx *= 1 - 3 * h;
      ball.vz *= 1 - 3 * h;
    }
  }
}

function stop(ball) {
  ball.vx = ball.vy = ball.vz = 0;
  ball.air = ball.moving = false;
}

function drop(ball, hole) {
  ball.x = hole.cup.x;
  ball.z = hole.cup.z;
  stop(ball);
  ball.holed = true;
}

/** Brings the ball on by `delta` seconds, in steps that are always the same
 *  size. `ground(x, z)` is the height of what it's on. */
export function stepBall(ball, hole, ground, delta, wind = hole.wind) {
  ball.bounced = ball.rang = 0;
  ball.owed += delta;
  while (ball.owed >= STEP && ball.moving) {
    ball.owed -= STEP;
    stepOnce(ball, hole, ground, wind);
  }
}

/** Where a shot would go in still air: calls each(x, y, z, seconds) along
 *  its way till it lands, or for a putt, the first `share` of its roll.
 *  Bends `drift` units as in hit(). Returns the ball where that leaves it. */
export function tryShot(
  ball,
  hole,
  ground,
  club,
  far,
  yaw,
  share,
  each,
  drift = 0
) {
  const b = newBall(ball.x, ball.y, ball.z);
  hit(b, club, far, yaw, drift, hole);
  let gone = 0;
  let time = 0;
  while (b.moving && time < 12) {
    const {x, z} = b;
    for (let k = 0; k < 4 && b.moving; k++)
      stepOnce(b, hole, ground, null, false);
    time += STEP * 4;
    if (!club.putts && b.bounced) break;
    gone += Math.hypot(b.x - x, b.z - z);
    if (club.putts && gone > far * share) break;
    each(b.x, b.y, b.z, time);
  }
  return b;
}

/** Tree collision (Switch Sports Golf style): solid bounce off the wooden
 *  trunk below `lowTop`, while flying through the leafy canopy between
 *  `lowTop` and `highTop` passes straight through with smooth foliage drag.
 *  Returns 'trunk', 'leaves', or null. */
export function hitTree(
  ball,
  px,
  pz,
  base,
  lowTop,
  highTop,
  trunkR,
  crownR,
  delta
) {
  if (ball.y < base - 1.5 || ball.y > highTop) return null;
  const dx = ball.x - px;
  const dz = ball.z - pz;
  const gap = Math.hypot(dx, dz);
  if (ball.y < lowTop) {
    if (gap >= trunkR) return null;
    const ux = gap > 0.01 ? dx / gap : 1;
    const uz = gap > 0.01 ? dz / gap : 0;
    const into = ball.vx * ux + ball.vz * uz;
    if (into >= 0) return null;
    ball.x = px + ux * trunkR;
    ball.z = pz + uz * trunkR;
    ball.vx = (ball.vx - 1.55 * into * ux) * 0.55;
    ball.vz = (ball.vz - 1.55 * into * uz) * 0.55;
    return 'trunk';
  }
  if (gap >= crownR) return null;
  const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
  if (speed < 2) return null;
  const dt = Math.min(delta, 0.05);
  const horizDamp = Math.exp(-dt * 4.4);
  ball.vx *= horizDamp;
  ball.vz *= horizDamp;
  ball.vy = Math.min(ball.vy, ball.vy * Math.exp(-dt * 2.4)) - 7.5 * dt;
  return 'leaves';
}
