// --- THE RACE TRACKS: THEIR LAYOUT ---
// A winding circuit in the heartland and a rally's dirt road in
// the desert and a band of dark glass in the western alien land, other ones in each day's world: a track's shape, where it goes
// and its hills all come from the world's seed. It's the
// outline of a few squares joined like a tree on a bent grid, so it never
// crosses itself and turns both ways, with its corners rounded by different
// amounts, a hairpin or two where a branch ends and a chicane. Many are drawn
// on the openest ground there is and the one that lies on it best is kept.
// Only maths here: race-track.js draws it, racers-logic.js drives it.

export const TRACK = {
  HALF: 19, // Half as wide as the tarmac
  CURB: 3.4, // and the kerbs beside it, on corners
  STEP: 10, // Between the points of the finished line
  LOOK: 500, // Between the heights looked up to find open ground
  WINDOW: 6, // and how many of those the open ground is across
  FINE: 100, // Between the ones looked up to lay it out
  SPREAD: 1700, // How far from its middle it may reach
  SQUARE: 500, // The grid it's drawn on
  TRIES: 20, // Layouts drawn at each place
  GOOD: 8, // One lying this well on the land will do (traceTrack's `bad`)
  TIGHTEST: 62, // The least radius of a corner
  CORNERS: 8, // The fewest corners, and the fewest each way
  EACH_WAY: 3,
  SHORTEST: 6000,
  LONGEST: 11500,
  RADII: [95, 4.6], // The least a corner's drawn to, and how many times that
  EASE: 26, // How gently it runs into and out of them
  GRADE: 0.085,
  EVEN: [9, 7, 6, 5], // How far its hills are smoothed (points each way)
  OVER_WATER: 7,
  SINK: 1.6, // How far under the tarmac the ground is
  // The ground is level across this far out, then runs into the land
  CORE: 84,
  REACH: 200,
  CELL: 25, // The grid that's looked up on (finishTrack)
  SQUEEZE: [0.18, 0.34], // How near a hairpin's two corners are drawn in
  // Not the circuit's:
  KIND: 'circuit',
  BANK: 0, // The steepest it leans into a bend
  SHOULDER: 0, // Its road falls away to the ground over this far
  CRESTS: 0, // The fewest humps to jump
  POOL: 0, // Layouts drawn beforehand and tried at every place, as few will do
  DEEP: 0, // How much worse a cutting or bank of over 20 units is
  PLACES: 5, // Looked at, at most, before the best so far will do
};

// A dirt road: narrower and twistier than the circuit, bending where that runs
// straight, over the land's rises instead of through them, with humps
const RALLY = {
  KIND: 'rally',
  HALF: 13,
  CURB: 0,
  SQUARE: 450,
  TIGHTEST: 42,
  CORNERS: 12,
  EACH_WAY: 5,
  SHORTEST: 5500,
  RADII: [62, 3.6],
  EASE: 15,
  GRADE: 0.12,
  EVEN: [7, 5, 5, 4],
  SHOULDER: 16,
  CRESTS: 2,
  POOL: 16,
  DEEP: 2,
  TRIES: 48,
  PLACES: 6,
  GOOD: 11,
};
// The alien one: wide, long and fast, its bends all gentle and banked
const ALIEN = {
  KIND: 'alien',
  HALF: 26,
  CURB: 0,
  SPREAD: 2700,
  LOOK: 700,
  WINDOW: 6,
  FINE: 150,
  SQUARE: 760,
  TIGHTEST: 150,
  CORNERS: 6,
  EACH_WAY: 2,
  SHORTEST: 8500,
  LONGEST: 16500,
  RADII: [220, 2.6],
  EASE: 44,
  SQUEEZE: [0, 0.12],
  EVEN: [12, 9, 8, 6],
  CORE: 104,
  BANK: 0.24,
  SHOULDER: 18,
  POOL: 12,
  DEEP: 3,
  TRIES: 40,
  GOOD: 14,
  PLACES: 7,
};
// A bend of this radius leans it as far as it goes
const LEAN_AT = 210;
// A hump: this high, up over so many points to its lip and down over more,
// on a stretch that's straight for a while before and after
const CREST = {HIGH: 4, UP: 8, DOWN: 7, BEFORE: 9, AFTER: 24, MOST: 6};

// Where they are, one in each: its middle is within these (units), as near
// FROM as will do. NAME is on the map.
export const TRACK_REGIONS = [
  {
    NAME: 'Race track',
    X: [-7000, 3500],
    Z: [-6500, 6000],
    FROM: [0, 0], // (where new players start)
  },
  {
    NAME: 'Rally track',
    X: [-19000, -4300],
    Z: [14800, 23500],
    FROM: [-6000, 16000], // (Mesa Field, and the desert's near edge)
    DESERT: true, // Only on sand
    ...RALLY,
  },
  {
    NAME: 'Alien track',
    X: [-77000, -56000],
    Z: [-9000, 12000],
    FROM: [-62000, 0], // (about where the western alien land is at its fullest)
    ALIEN: true, // Only where the land is
    ...ALIEN,
  },
];

const smooth = (t) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
};

// The outline of a random tree of squares: grid corners in order, or null
const COLS = 6;
const ROWS = 5;
function outline(random) {
  const on = new Set();
  const key = (c, r) => r * COLS + c;
  const has = (c, r) =>
    c >= 0 && r >= 0 && c < COLS && r < ROWS && on.has(key(c, r));
  on.add(key(1 + Math.floor(random() * 4), 1 + Math.floor(random() * 3)));
  const want = 7 + Math.floor(random() * 4);
  for (let t = 0; on.size < want && t < 200; t++) {
    const c = Math.floor(random() * COLS);
    const r = Math.floor(random() * ROWS);
    if (has(c, r)) continue;
    const sides = has(c - 1, r) + has(c + 1, r) + has(c, r - 1) + has(c, r + 1);
    if (sides !== 1) continue;
    // Not touching another at a corner alone: the outline would meet itself
    let pinch = false;
    for (const [dc, dr] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      if (has(c + dc, r + dr) && !has(c + dc, r) && !has(c, r + dr)) {
        pinch = true;
      }
    }
    if (!pinch) on.add(key(c, r));
  }
  if (on.size < want) return null;
  // Its edges, each from corner to corner with the square on the same hand
  const next = new Map();
  const at = (c, r) => r * (COLS + 1) + c;
  for (const k of on) {
    const c = k % COLS;
    const r = (k - c) / COLS;
    if (!has(c, r - 1)) next.set(at(c, r), at(c + 1, r));
    if (!has(c + 1, r)) next.set(at(c + 1, r), at(c + 1, r + 1));
    if (!has(c, r + 1)) next.set(at(c + 1, r + 1), at(c, r + 1));
    if (!has(c - 1, r)) next.set(at(c, r + 1), at(c, r));
  }
  const ring = [];
  const first = next.keys().next().value;
  let p = first;
  do {
    ring.push({c: p % (COLS + 1), r: Math.floor(p / (COLS + 1))});
    p = next.get(p);
  } while (p !== first && ring.length <= next.size);
  return ring;
}

const turnAt = (a, b, c) => {
  const x0 = b.x - a.x;
  const z0 = b.z - a.z;
  const x1 = c.x - b.x;
  const z1 = c.z - b.z;
  return Math.atan2(x0 * z1 - z0 * x1, x0 * x1 + z0 * z1);
};

/**
 * A layout round (0, 0): its points STEP apart in driving order (the first
 * on the start line), or null if it came out too plain, tight or short.
 */
export function drawLayout(random, kind = TRACK) {
  const {SQUARE, STEP, RADII} = kind;
  const ring = outline(random);
  if (!ring) return null;
  const between = (lo, hi) => lo + (hi - lo) * random();
  const lean = random() * Math.PI;
  const wide = between(0.92, 1.12);
  let pts = ring.map(({c, r}) => ({
    x: (c + between(-0.2, 0.2)) * SQUARE * wide,
    z: (r + between(-0.2, 0.2)) * (SQUARE / wide),
  }));
  const n0 = pts.length;
  // Where a branch ends (two turns the same way, a square apart) its corners
  // are drawn in towards each other: a hairpin
  for (let i = 0; i < n0; i++) {
    const [a, b, c, d] = [0, 1, 2, 3].map((k) => (i + k) % n0);
    const t1 = turnAt(ring2(ring[a]), ring2(ring[b]), ring2(ring[c]));
    const t2 = turnAt(ring2(ring[b]), ring2(ring[c]), ring2(ring[d]));
    if (Math.abs(t1 + t2) < 3 || random() < 0.25) continue;
    const squeeze = between(...kind.SQUEEZE);
    const p = pts[b];
    const q = pts[c];
    const dx = (q.x - p.x) * squeeze;
    const dz = (q.z - p.z) * squeeze;
    pts[b] = {x: p.x + dx, z: p.z + dz};
    pts[c] = {x: q.x - dx, z: q.z - dz};
  }
  if (kind.KIND === 'rally') pts = sway(pts, random);
  // A chicane half way along the second longest side
  const sides = pts
    .map((p, i) => {
      const q = pts[(i + 1) % pts.length];
      return {i, l: Math.hypot(q.x - p.x, q.z - p.z)};
    })
    .sort((a, b) => b.l - a.l);
  if (kind.KIND === 'circuit') {
    const {i, l} = sides[1];
    const p = pts[i];
    const q = pts[(i + 1) % n0];
    const ux = (q.x - p.x) / l;
    const uz = (q.z - p.z) / l;
    const side = random() < 0.5 ? 1 : -1;
    const off = between(44, 62) * side;
    const mid = l * between(0.44, 0.56);
    const put = (along, across) => ({
      x: p.x + ux * along - uz * across,
      z: p.z + uz * along + ux * across,
      r: 85,
    });
    pts.splice(i + 1, 0, put(mid - 80, off), put(mid + 80, -off));
  }
  if (random() < 0.5) pts.reverse();

  // The corners rounded, each to a radius of its own, as many short strokes
  const n = pts.length;
  const rough = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n];
    const b = pts[i];
    const c = pts[(i + 1) % n];
    const la = Math.hypot(b.x - a.x, b.z - a.z);
    const lc = Math.hypot(c.x - b.x, c.z - b.z);
    const half = Math.abs(turnAt(a, b, c)) / 2;
    const want = b.r ?? RADII[0] * Math.pow(RADII[1], random());
    const cut = Math.min(want * Math.tan(half), la * 0.48, lc * 0.48);
    const p0 = {
      x: b.x + ((a.x - b.x) * cut) / la,
      z: b.z + ((a.z - b.z) * cut) / la,
    };
    const p1 = {
      x: b.x + ((c.x - b.x) * cut) / lc,
      z: b.z + ((c.z - b.z) * cut) / lc,
    };
    // (a conic through them with the arc's weight is the arc)
    const w = Math.cos(half);
    const strokes = Math.max(1, Math.ceil((half * 180) / Math.PI / 4));
    for (let k = 0; k <= strokes; k++) {
      const t = k / strokes;
      const s = 1 - t;
      const d = s * s + 2 * s * t * w + t * t;
      rough.push({
        x: (s * s * p0.x + 2 * s * t * w * b.x + t * t * p1.x) / d,
        z: (s * s * p0.z + 2 * s * t * w * b.z + t * t * p1.z) / d,
      });
    }
  }
  pts = even(rough, STEP);
  // Eased into and out of
  let xs = Float64Array.from(pts, (p) => p.x);
  let zs = Float64Array.from(pts, (p) => p.z);
  for (let pass = 0; pass < kind.EASE; pass++) {
    xs = eased(xs);
    zs = eased(zs);
  }
  pts = pts.map((_, i) => ({x: xs[i], z: zs[i]}));
  pts = even(pts, STEP);
  const length = pts.length * STEP;
  if (length < kind.SHORTEST || length > kind.LONGEST) return null;

  const bends = bendsOf(pts);
  let tight = 0;
  for (const k of bends) tight = Math.max(tight, Math.abs(k));
  if (tight > 1 / kind.TIGHTEST) return null;
  const corners = cornersOf(bends);
  const left = corners.filter((c) => c.turn < 0).length;
  if (corners.length < kind.CORNERS) return null;
  if (Math.min(left, corners.length - left) < kind.EACH_WAY) return null;

  // Turned any way round, about its middle, from a little way down its
  // longest straight
  const m = pts.length;
  let line = 0;
  let best = 0;
  for (let i = 0; i < m; i++) {
    let k = 0;
    while (k < m && Math.abs(bends[(i + k) % m]) < 1 / 900) k++;
    if (k > best) {
      best = k;
      line = (i + Math.floor(k * 0.55)) % m;
    }
  }
  xs = pts.map((p) => p.x);
  zs = pts.map((p) => p.z);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const mz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const cos = Math.cos(lean);
  const sin = Math.sin(lean);
  const turned = pts.map((_, i) => {
    const p = pts[(line + i) % m];
    const x = p.x - mx;
    const z = p.z - mz;
    return {x: x * cos - z * sin, z: x * sin + z * cos};
  });
  turned.corners = corners.length;
  turned.straight = best * STEP;
  if (kind.CRESTS) {
    const ahead = bends.map((_, i) => bends[(line + i) % m]);
    turned.crests = crestSpots(ahead);
    if (turned.crests.length < kind.CRESTS) return null;
  }
  return turned;
}

// A layout turned about its middle
function spun(shape, by) {
  if (!shape) return null;
  const cos = Math.cos(by);
  const sin = Math.sin(by);
  const {corners, straight, crests} = shape;
  const turned = shape.map(({x, z}) => ({
    x: x * cos - z * sin,
    z: x * sin + z * cos,
  }));
  return Object.assign(turned, {corners, straight, crests});
}

// About half its sides given a bend one way and back, so they snake
function sway(pts, random) {
  const out = [];
  const n = pts.length;
  const longest = pts.reduce(
    (best, p, i) => {
      const q = pts[(i + 1) % n];
      const l = Math.hypot(q.x - p.x, q.z - p.z);
      return l > best.l ? {i, l} : best;
    },
    {i: 0, l: 0}
  ).i;
  pts.forEach((p, i) => {
    out.push(p);
    const q = pts[(i + 1) % n];
    const l = Math.hypot(q.x - p.x, q.z - p.z);
    const plain = random() < 0.45;
    const by = (0.09 + 0.07 * random()) * l * (random() < 0.5 ? 1 : -1);
    if (plain || i === longest || l < 330) return;
    for (const [t, side] of [
      [0.34, by],
      [0.66, -by],
    ]) {
      out.push({
        x: p.x + (q.x - p.x) * t - ((q.z - p.z) / l) * side,
        z: p.z + (q.z - p.z) * t + ((q.x - p.x) / l) * side,
        r: 120,
      });
    }
  });
  return out;
}

// Where there's room for a hump: the points at their lips
function crestSpots(bends) {
  const n = bends.length;
  const {BEFORE, AFTER, MOST} = CREST;
  const spots = [];
  // (clear of the grid and the first few seconds)
  for (let i = 30; i < n - 45 && spots.length < MOST; i++) {
    let turn = 0;
    for (let k = -BEFORE; k <= AFTER && turn < 1; k++) {
      // (it may bend a little by the time you're down)
      turn = Math.max(
        turn,
        Math.abs(bends[(i + k) % n]) * (k > 12 ? 300 : 600)
      );
    }
    if (turn >= 1) continue;
    spots.push(i);
    i += 70;
  }
  return spots;
}
// How much higher each point is for them
function crestLift(y, spots = []) {
  const n = y.length;
  const {HIGH, UP, DOWN} = CREST;
  const lift = new Float64Array(n);
  for (const at of spots) {
    // (lower where the land falls away beyond: that's a jump already)
    const falls = y[at] - y[(at + 20) % n];
    const high = HIGH * Math.max(0.3, Math.min(1, 1 - falls / 14));
    for (let k = -UP; k <= DOWN; k++) {
      const h = k <= 0 ? Math.pow(1 + k / UP, 1.6) : 1 - smooth(k / DOWN);
      lift[(at + k + n) % n] = Math.max(lift[(at + k + n) % n], h * high);
    }
  }
  return lift;
}
const ring2 = ({c, r}) => ({x: c, z: r});

function eased(a) {
  const n = a.length;
  const out = new Float64Array(n);
  let before = a[n - 1];
  for (let i = 0; i < n; i++) {
    const v = a[i];
    out[i] = (before + 2 * v + a[i + 1 < n ? i + 1 : 0]) / 4;
    before = v;
  }
  return out;
}

// The closed line through `pts` again, its points `step` apart (or as near
// as makes a whole number of them)
function even(pts, step) {
  const n = pts.length;
  const run = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    run.push(run[i] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const count = Math.max(3, Math.round(run[n] / step));
  const out = [];
  let i = 0;
  for (let k = 0; k < count; k++) {
    const d = (k / count) * run[n];
    while (run[i + 1] <= d) i++;
    const t = (d - run[i]) / (run[i + 1] - run[i]);
    const a = pts[i];
    const b = pts[(i + 1) % n];
    out.push({x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t});
  }
  return out;
}

/** How sharply a closed line bends at each point (1 / radius, + rightward). */
export function bendsOf(pts) {
  const n = pts.length;
  const R = 2;
  return pts.map((p, i) => {
    const a = pts[(i + n - R) % n];
    const b = pts[(i + R) % n];
    const l =
      (Math.hypot(p.x - a.x, p.z - a.z) + Math.hypot(b.x - p.x, b.z - p.z)) / 2;
    return turnAt(a, p, b) / l;
  });
}

/** Its corners: {at (the point in the middle), turn (radians, + right)}. */
export function cornersOf(bends) {
  const n = bends.length;
  const sharp = (i) => Math.abs(bends[i % n]) > 1 / 520;
  const corners = [];
  let from = 0;
  while (from < n && sharp(from)) from++;
  for (let i = from; i < from + n;) {
    if (!sharp(i)) {
      i++;
      continue;
    }
    const way = Math.sign(bends[i % n]);
    let e = i;
    let turn = 0;
    while (e < from + n && sharp(e) && Math.sign(bends[e % n]) === way) {
      turn += bends[e % n] * TRACK.STEP;
      e++;
    }
    if (Math.abs(turn) > 0.55) corners.push({at: ((i + e) >> 1) % n, turn});
    i = e;
  }
  return corners;
}

/**
 * A region's track in this world, or null if there's nowhere for one.
 * `random` (0 to 1 each call) draws it, `height(x, z)` is the land without it, `blocked(x, z)` whether something's in the way.
 */
export function traceTrack(region, random, height, blocked, water, k = 0) {
  const kind = {...TRACK, ...region};
  const {LOOK, WINDOW, FINE, SPREAD} = kind;
  const [X0, X1] = region.X;
  const [Z0, Z1] = region.Z;
  // Open ground: the flattest and driest, nearer the region's FROM if it's much
  // the same
  const wide = Math.round((X1 - X0) / LOOK) + 1;
  const deep = Math.round((Z1 - Z0) / LOOK) + 1;
  const H = new Float32Array(wide * deep);
  const no = new Uint8Array(wide * deep);
  for (let k = 0; k < H.length; k++) {
    const x = X0 + (k % wide) * LOOK;
    const z = Z0 + Math.floor(k / wide) * LOOK;
    H[k] = height(x, z);
    no[k] = blocked(x, z) ? 1 : 0;
  }
  const places = [];
  for (let r = 0; r + WINDOW <= deep; r++) {
    for (let c = 0; c + WINDOW <= wide; c++) {
      let bad = 0;
      for (let q = 0; q < WINDOW; q++) {
        for (let p = 0; p < WINDOW; p++) {
          const k = (r + q) * wide + c + p;
          if (H[k] < water + 2) bad += 65;
          bad += no[k] * 90;
          if (p) bad += Math.abs(H[k] - H[k - 1]) / 2;
          if (q) bad += Math.abs(H[k] - H[k - wide]) / 2;
        }
      }
      const x = X0 + (c + (WINDOW - 1) / 2) * LOOK;
      const z = Z0 + (r + (WINDOW - 1) / 2) * LOOK;
      places.push({
        x,
        z,
        bad:
          bad / (WINDOW * WINDOW) +
          Math.hypot(x - region.FROM[0], z - region.FROM[1]) / 450,
      });
    }
  }
  places.sort((a, b) => a.bad - b.bad);
  const picks = [];
  for (const p of places) {
    if (picks.every((q) => Math.hypot(p.x - q.x, p.z - q.z) > 1200)) {
      picks.push(p);
    }
    if (picks.length === 16) break;
  }

  const pool = [];
  for (let t = 0; t < 6 * kind.POOL && pool.length < kind.POOL; t++) {
    const shape = drawLayout(random, kind);
    if (shape) pool.push(shape);
  }

  // The next place is looked at only if the last ones won't quite do
  const N = Math.round((2 * SPREAD) / FINE) + 1;
  let best = null;
  for (let q = 0; q < picks.length; q++) {
    if (best && (best.bad < kind.GOOD || q >= kind.PLACES)) break;
    const {x: cx, z: cz} = picks[q];
    // (each looked up the first time a layout needs it)
    const land = new Float32Array(N * N).fill(NaN);
    const shutAt = new Int8Array(N * N).fill(-1);
    const xOf = (k) => cx - SPREAD + (k % N) * FINE;
    const zOf = (k) => cz - SPREAD + Math.floor(k / N) * FINE;
    const heightOf = (k) => {
      if (Number.isNaN(land[k])) land[k] = height(xOf(k), zOf(k));
      return land[k];
    };
    const shut = (k) => {
      if (shutAt[k] < 0) shutAt[k] = blocked(xOf(k), zOf(k)) ? 1 : 0;
      return shutAt[k];
    };
    const cell = (x, z) => {
      const i = Math.floor((x - cx + SPREAD) / FINE);
      const j = Math.floor((z - cz + SPREAD) / FINE);
      return i < 1 || j < 1 || i > N - 3 || j > N - 3 ? -1 : j * N + i;
    };
    const landAt = (x, z, k) => {
      const u = (x - cx + SPREAD) / FINE - (k % N);
      const v = (z - cz + SPREAD) / FINE - Math.floor(k / N);
      return (
        (heightOf(k) * (1 - u) + heightOf(k + 1) * u) * (1 - v) +
        (heightOf(k + N) * (1 - u) + heightOf(k + N + 1) * u) * v
      );
    };
    for (let t = 0; t < kind.TRIES; t++) {
      const shape = kind.POOL
        ? spun(pool[t % pool.length], random() * 2 * Math.PI)
        : drawLayout(random, kind);
      if (!shape) continue;
      const mx = cx + (random() - 0.5) * 500;
      const mz = cz + (random() - 0.5) * 500;
      const pts = [];
      for (const p of shape) {
        const x = p.x + mx;
        const z = p.z + mz;
        const k = cell(x, z);
        if (
          k < 0 ||
          shut(k) ||
          shut(k + 1) ||
          shut(k + N) ||
          shut(k + N + 1) ||
          shut(k - 1) ||
          shut(k - N)
        ) {
          break;
        }
        pts.push({x, z, k});
      }
      if (pts.length < shape.length) continue;
      const ground = pts.map((p) => landAt(p.x, p.z, p.k));
      const y = gradeTrack(ground, water, kind);
      let bad = 0;
      ground.forEach((g, i) => {
        const off = Math.abs(g - y[i]);
        bad += off + (g < water + 1 ? 90 : 0);
        if (off > 20) bad += (off - 20) * kind.DEEP;
      });
      // (as good on the land, the one with more corners and a long straight)
      bad = bad / pts.length + picks[q].bad * 0.25;
      bad -= shape.corners * 0.35 + Math.min(700, shape.straight) / 110;
      if (!best || bad < best.bad) best = {bad, pts, crests: shape.crests};
    }
  }
  if (!best) return null;
  const y = gradeTrack(
    best.pts.map((p) => height(p.x, p.z)),
    water,
    kind
  );
  const bank = bankOf(best.pts, kind.BANK);
  // (its inner edge stays on the ground laid for it)
  const lift = crestLift(y, best.crests).map(
    (v, i) => v + Math.abs(bank[i]) * kind.HALF
  );
  const track = finishTrack(best.pts, y, lift);
  track.bank = bank;
  track.core = kind.CORE;
  track.kind = kind.KIND;
  track.half = kind.HALF;
  track.curb = kind.CURB;
  track.shoulder = kind.SHOULDER;
  track.dirt = kind.KIND === 'rally';
  track.crests = best.crests ?? [];
  track.name = region.NAME;
  track.region = k; // which of TRACK_REGIONS
  track.bad = best.bad;
  return track;
}

// The tarmac's height over the ground under each point: over its small
// bumps, no steeper than GRADE, and out of the water
function gradeTrack(ground, water, {STEP, GRADE, OVER_WATER, EVEN}) {
  const n = ground.length;
  const around = (arr, r) => {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += arr[(k + n) % n];
    return arr.map((_, i) => {
      const mean = sum / (2 * r + 1);
      sum += arr[(i + r + 1) % n] - arr[(i - r + n) % n];
      return mean;
    });
  };
  let y = ground.map((g) => Math.max(g, water + OVER_WATER));
  y = around(around(y, EVEN[0]), EVEN[1]);
  const rise = GRADE * STEP;
  const limited = (sign) => {
    const a = y.slice();
    const pick = sign > 0 ? Math.max : Math.min;
    for (let i = 1; i < 2 * n; i++) {
      a[i % n] = pick(a[i % n], a[(i - 1) % n] - rise * sign);
    }
    for (let i = 2 * n - 2; i >= 0; i--) {
      a[i % n] = pick(a[i % n], a[(i + 1) % n] - rise * sign);
    }
    return a;
  };
  const above = limited(1);
  const below = limited(-1);
  y = above.map((v, i) => (v + below[i]) / 2);
  return around(around(y, EVEN[2]), EVEN[3]).map((v) =>
    Math.max(v, water + OVER_WATER)
  );
}

// How far it leans at each point: how steeply it falls to the right, so + in
// a bend that way
function bankOf(pts, most) {
  let bank = Float64Array.from(bendsOf(pts), (k) =>
    most ? Math.max(-1, Math.min(1, k * LEAN_AT)) * most : 0
  );
  for (let pass = 0; most && pass < 30; pass++) bank = eased(bank);
  return bank;
}

// (the ground's laid for `y`, and the road is `lift` over that)
function finishTrack(pts, y, lift) {
  const {CELL, REACH} = TRACK;
  const n = pts.length;
  const x = Float64Array.from(pts, (p) => p.x);
  const z = Float64Array.from(pts, (p) => p.z);
  const minX = Math.min(...x);
  const maxX = Math.max(...x);
  const minZ = Math.min(...z);
  const maxZ = Math.max(...z);
  // Looked up on a grid round it: how far the line is, how high the ground
  // is laid for it (run together between two stretches of it) and the
  // nearest point
  const x0 = Math.floor((minX - REACH) / CELL - 1) * CELL;
  const z0 = Math.floor((minZ - REACH) / CELL - 1) * CELL;
  const cols = Math.ceil((maxX + REACH - x0) / CELL) + 2;
  const rows = Math.ceil((maxZ + REACH - z0) / CELL) + 2;
  const most = REACH + CELL;
  const far = new Float32Array(cols * rows).fill(most * most);
  const nearest = new Int16Array(cols * rows).fill(-1);
  const bed = new Float32Array(cols * rows);
  const weight = new Float32Array(cols * rows);
  const R = Math.ceil(REACH / CELL) + 1;
  for (let i = 0; i < n; i++) {
    const c0 = Math.round((x[i] - x0) / CELL);
    const r0 = Math.round((z[i] - z0) / CELL);
    for (let r = Math.max(0, r0 - R); r <= Math.min(rows - 1, r0 + R); r++) {
      for (let c = Math.max(0, c0 - R); c <= Math.min(cols - 1, c0 + R); c++) {
        const dx = x0 + c * CELL - x[i];
        const dz = z0 + r * CELL - z[i];
        const d2 = dx * dx + dz * dz;
        if (d2 > most * most) continue;
        const k = r * cols + c;
        const w = 1 / ((d2 + 60) * (d2 + 60) * (d2 + 60));
        bed[k] += y[i] * w;
        weight[k] += w;
        if (d2 < far[k]) {
          nearest[k] = i;
          far[k] = d2;
        }
      }
    }
  }
  for (let k = 0; k < bed.length; k++) {
    far[k] = Math.min(REACH, Math.sqrt(far[k]));
    if (weight[k]) bed[k] /= weight[k];
  }
  return {
    n,
    x,
    z,
    y: Float64Array.from(y, (v, i) => v + lift[i]),
    lift,
    bends: Float32Array.from(bendsOf(pts)),
    length: n * TRACK.STEP,
    minX,
    maxX,
    minZ,
    maxZ,
    cx: (minX + maxX) / 2,
    cz: (minZ + maxZ) / 2,
    field: {x0, z0, cols, rows, far, bed, nearest},
  };
}

const _look = {far: 0, bed: 0, k: 0};
function look(track, x, z) {
  const {x0, z0, cols, rows, far, bed} = track.field;
  const u = (x - x0) / TRACK.CELL;
  const v = (z - z0) / TRACK.CELL;
  if (!(u >= 0 && v >= 0 && u < cols - 1 && v < rows - 1)) return null;
  const c = Math.floor(u);
  const r = Math.floor(v);
  const k = r * cols + c;
  if (
    far[k] >= TRACK.REACH &&
    far[k + 1] >= TRACK.REACH &&
    far[k + cols] >= TRACK.REACH &&
    far[k + cols + 1] >= TRACK.REACH
  ) {
    return null;
  }
  const s = u - c;
  const t = v - r;
  const mix = (a, i) => a[i] + (a[i + 1] - a[i]) * s;
  _look.far = mix(far, k) + (mix(far, k + cols) - mix(far, k)) * t;
  // (a corner of the cell out of reach has no height of its own)
  let sum = 0;
  let w = 0;
  for (const [i, share] of [
    [k, (1 - s) * (1 - t)],
    [k + 1, s * (1 - t)],
    [k + cols, (1 - s) * t],
    [k + cols + 1, s * t],
  ]) {
    if (!bed[i]) continue;
    sum += bed[i] * share;
    w += share;
  }
  if (w <= 0) return null;
  _look.bed = sum / w;
  _look.k = far[k] <= far[k + 1] ? k : k + 1;
  return _look;
}

/** Roughly how far (x, z) is from its middle line, up to `most`. */
export function trackDistance(track, x, z, most = 150) {
  const p = look(track, x, z);
  return p ? Math.min(most, p.far) : most;
}

/** The ground at (x, z), `n` before, cut or filled for the track. */
export function carveTrack(track, n, x, z) {
  const p = look(track, x, z);
  if (!p) return n;
  const {REACH, SINK} = TRACK;
  const t = 1 - smooth((p.far - track.core) / (REACH - track.core));
  return t > 0 ? n + (p.bed - SINK - n) * t : n;
}

const _on = {f: 0, across: 0, y: 0, tx: 0, tz: 1, slope: 0};
/**
 * Where (x, z) is on the track: f (points along from the start line), how far
 * across to the right of the middle, the tarmac's height, which way it runs
 * (tx, tz) and its slope that way. Null beyond `reach` (up to 60 or so) of
 * the middle. The same object each time.
 */
export function onTrack(track, x, z, reach = track.half) {
  const {field, n} = track;
  const c = Math.round((x - field.x0) / TRACK.CELL);
  const r = Math.round((z - field.z0) / TRACK.CELL);
  if (c < 0 || r < 0 || c >= field.cols || r >= field.rows) return null;
  const k = r * field.cols + c;
  const near = field.nearest[k];
  if (near < 0 || field.far[k] > reach + TRACK.CELL) return null;
  let best = Infinity;
  for (let q = near - 5; q < near + 5; q++) {
    const i = (q + n) % n;
    const j = (i + 1) % n;
    const dx = track.x[j] - track.x[i];
    const dz = track.z[j] - track.z[i];
    const l2 = dx * dx + dz * dz;
    const t = Math.max(
      0,
      Math.min(1, ((x - track.x[i]) * dx + (z - track.z[i]) * dz) / l2)
    );
    const ox = x - track.x[i] - dx * t;
    const oz = z - track.z[i] - dz * t;
    const d = Math.hypot(ox, oz);
    if (d >= best) continue;
    best = d;
    const l = Math.sqrt(l2);
    _on.f = i + t;
    _on.tx = dx / l;
    _on.tz = dz / l;
    _on.across = oz * _on.tx - ox * _on.tz;
    const bank = track.bank[i] + (track.bank[j] - track.bank[i]) * t;
    _on.y =
      track.y[i] +
      (track.y[j] - track.y[i]) * t -
      bank * Math.max(-track.half, Math.min(track.half, _on.across));
    _on.slope = (track.y[j] - track.y[i]) / l;
  }
  return best <= reach ? _on : null;
}

/**
 * The road's surface where `on` (onTrack) is: lowers its y down the shoulder,
 * if it has one, and returns how steeply it rises to the right.
 */
export function trackEdge(track, on) {
  const out = Math.abs(on.across) - track.half;
  const i = Math.floor(on.f) % track.n;
  if (out <= 0) return -track.bank[i];
  if (!track.shoulder) return 0;
  const fall = edgeDrop(track, i, Math.sign(on.across)) / track.shoulder;
  on.y -= fall * out;
  return -fall * Math.sign(on.across);
}
/** How far the shoulder falls from the road's edge on that side (1: right). */
export const edgeDrop = (track, i, side) =>
  EDGE + track.lift[i] - track.bank[i] * side * track.half;
/** The same where the road lies level on the ground. */
export const EDGE = TRACK.SINK + 1.4;

/** The track `f` points along, `across` to the right: x, y, z, tx, tz, slope, bank. */
export function trackAt(track, f, across = 0, out = {}) {
  const {n} = track;
  const g = ((f % n) + n) % n;
  const i = Math.floor(g) % n;
  const t = g - Math.floor(g);
  const at = (a, k) => a[(i + k + n) % n];
  // (eased between the points, so nothing turns with a jerk)
  const slope = (a) => {
    const d0 = at(a, 1) - at(a, -1);
    return d0 + (at(a, 2) - at(a, 0) - d0) * t;
  };
  const dx = slope(track.x);
  const dz = slope(track.z);
  const l = Math.hypot(dx, dz);
  out.tx = dx / l;
  out.tz = dz / l;
  out.slope = slope(track.y) / l;
  out.x =
    at(track.x, 0) + (at(track.x, 1) - at(track.x, 0)) * t - out.tz * across;
  out.z =
    at(track.z, 0) + (at(track.z, 1) - at(track.z, 0)) * t + out.tx * across;
  out.bank = at(track.bank, 0) + (at(track.bank, 1) - at(track.bank, 0)) * t;
  out.y =
    at(track.y, 0) +
    (at(track.y, 1) - at(track.y, 0)) * t -
    out.bank * Math.max(-track.half, Math.min(track.half, across));
  return out;
}

/** Where you start: on the grid, a little behind the line, facing down it. */
export function trackGrid(track) {
  const p = trackAt(track, -7, 0, {});
  return {x: p.x, y: p.y, z: p.z, yaw: Math.atan2(-p.tx, -p.tz)};
}

// Buggy horizontal footprint as two circles (front & rear) along forward (fx, fz)
const BARRIER_SPAN = 2.5;
const BARRIER_RADIUS = 2.75;

/**
 * Tests a buggy at (x, y, z) facing (fx, fz) against solid oriented barrier
 * boxes beside a track ({x, z, tx, tz, halfSide, halfAlong, top}). On hit,
 * writes inward unit normal (pointing from buggy into barrier) and penetration
 * into `out` ({x, z, pen}) and returns true.
 */
export function trackBarrierHit(barriers, x, z, y, fx, fz, out = {}) {
  if (!barriers || !barriers.length) return false;
  let bestPen = 0;
  let bestNx = 0;
  let bestNz = 0;
  const r = BARRIER_RADIUS;
  const r2 = r * r;
  for (let i = 0; i < barriers.length; i++) {
    const b = barriers[i];
    if (y >= b.top - 0.4) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    const reach = b.halfSide + b.halfAlong + BARRIER_SPAN + r + 1;
    if (dx * dx + dz * dz > reach * reach) continue;
    const rx = -b.tz;
    const rz = b.tx;
    for (let k = -1; k <= 1; k += 2) {
      const px = dx + fx * (BARRIER_SPAN * k);
      const pz = dz + fz * (BARRIER_SPAN * k);
      const s = px * rx + pz * rz;
      const a = px * b.tx + pz * b.tz;
      const cs = Math.max(-b.halfSide, Math.min(b.halfSide, s));
      const ca = Math.max(-b.halfAlong, Math.min(b.halfAlong, a));
      const ds = s - cs;
      const da = a - ca;
      const d2 = ds * ds + da * da;
      if (d2 >= r2) continue;
      let pen;
      let ns;
      let na;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pen = r - d;
        ns = -ds / d;
        na = -da / d;
      } else {
        const fs = b.halfSide - Math.abs(s);
        const fa = b.halfAlong - Math.abs(a);
        if (fs <= fa) {
          pen = r + fs;
          ns = s >= 0 ? -1 : 1;
          na = 0;
        } else {
          pen = r + fa;
          ns = 0;
          na = a >= 0 ? -1 : 1;
        }
      }
      if (pen > bestPen) {
        bestPen = pen;
        bestNx = rx * ns + b.tx * na;
        bestNz = rz * ns + b.tz * na;
      }
    }
  }
  if (bestPen <= 0) return false;
  out.x = bestNx;
  out.z = bestNz;
  out.pen = bestPen;
  return true;
}
