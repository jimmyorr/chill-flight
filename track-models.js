// --- THE RACE TRACKS: THEIR MODELS ---
// The whole of a track (track-logic.js) as one geometry: tarmac with the dark
// line the cars wear into it, white edges, red and white kerbs round the
// corners, a gravel verge down to the grass, the start line under its gantry,
// a grandstand and tyre walls. Painted by corner, for the small boats'
// material, so it's one draw call and no shader of its own. The rally's is a
// dirt road instead, rutted where the cars go, with straw bales, arrow boards
// and rocks along it, and a banner, a tent and a handful of people at its
// start. The alien one is a band of dark glass between two glowing lines, with
// a gate of standing stones and crystals round its bends.
import {Builder} from './rail-models.js';
import {EDGE, TRACK, cornersOf, edgeDrop, trackAt} from './track-logic.js';

const {HALF, CURB, SINK} = TRACK;
const TARMAC = [0x4b4c50, 0x505155];
const WORN = 0x3d3e42;
const WHITE = 0xe9e7df;
const RED = 0xc23b33;
const VERGE = 0x9c9276;
const GRAVEL = 0xc2b08a;
const EDGE_LINE = 1.1;
const WEAR = 4.6; // Half as wide as the worn line
const VERGE_WIDE = 13;
const CHECKS = 12; // Squares across the start line
const POST = HALF + CURB + 6; // How far out the gantry's posts are

// Where to stand things: `along` units on from point f, `side` to the right
// and `up` over the tarmac there
const placer = (track, f) => {
  const p = trackAt(track, f, 0, {});
  return (side, up, along = 0) => [
    p.x - p.tz * side + p.tx * along,
    // (level with the road's edge beyond it)
    p.y +
      up +
      p.slope * along -
      p.bank * Math.max(-track.half, Math.min(track.half, side)),
    p.z + p.tx * side + p.tz * along,
  ];
};

function box(b, at, s0, s1, u0, u1, a0, a1, hex, top = hex) {
  const mid = at((s0 + s1) / 2, (u0 + u1) / 2, (a0 + a1) / 2);
  b.quad(
    at(s0, u0, a0),
    at(s1, u0, a0),
    at(s1, u1, a0),
    at(s0, u1, a0),
    hex,
    mid
  );
  b.quad(
    at(s0, u0, a1),
    at(s1, u0, a1),
    at(s1, u1, a1),
    at(s0, u1, a1),
    hex,
    mid
  );
  b.quad(
    at(s0, u0, a0),
    at(s0, u0, a1),
    at(s0, u1, a1),
    at(s0, u1, a0),
    hex,
    mid
  );
  b.quad(
    at(s1, u0, a0),
    at(s1, u0, a1),
    at(s1, u1, a1),
    at(s1, u1, a0),
    hex,
    mid
  );
  b.quad(
    at(s0, u1, a0),
    at(s1, u1, a0),
    at(s1, u1, a1),
    at(s0, u1, a1),
    top,
    mid
  );
}

function surface(b, track, line) {
  const {n, bends} = track;
  // Kerbs where it bends enough, a little before and after too
  const kerb = new Uint8Array(n);
  const trap = new Int8Array(n); // gravel: which side
  for (let i = 0; i < n; i++) {
    if (Math.abs(bends[i]) > 1 / 330) {
      for (let k = -2; k <= 2; k++) kerb[(i + k + n) % n] = 1;
    }
    if (Math.abs(bends[i]) > 1 / 190) {
      // (on the outside)
      for (let k = -4; k <= 5; k++) {
        trap[(i + k + n) % n] = -Math.sign(bends[i]);
      }
    }
  }
  const section = (i) => {
    const at = placer(track, i);
    const w = line[i % n];
    const out = HALF + CURB;
    return [
      at(-out - VERGE_WIDE, -SINK - 1.4),
      at(-out, 0),
      at(-HALF, 0),
      at(-HALF + EDGE_LINE, 0),
      at(w - WEAR, 0),
      at(w + WEAR, 0),
      at(HALF - EDGE_LINE, 0),
      at(HALF, 0),
      at(out, 0),
      at(out + VERGE_WIDE, -SINK - 1.4),
    ];
  };
  let p = section(0);
  for (let i = 0; i < n; i++) {
    const q = section(i + 1);
    const under = placer(track, i)(0, -30);
    const side = kerb[i] ? (i % 2 ? RED : WHITE) : VERGE;
    const paints = [
      trap[i] < 0 ? GRAVEL : VERGE,
      side,
      WHITE,
      TARMAC[(i >> 3) % 2],
      WORN,
      TARMAC[(i >> 3) % 2],
      WHITE,
      side,
      trap[i] > 0 ? GRAVEL : VERGE,
    ];
    // (the start line has its own tarmac)
    for (let k = 0; k < 9; k++) {
      if (i === 0 && k > 2 && k < 6) continue;
      b.quad(p[k], p[k + 1], q[k + 1], q[k], paints[k], under);
    }
    p = q;
  }
  // The start line: three rows of squares
  const from = trackAt(track, 0, 0, {});
  const to = trackAt(track, 1, 0, {});
  const spot = (s, t, up = 0) => [
    from.x + (to.x - from.x) * t - from.tz * s,
    from.y + (to.y - from.y) * t + up,
    from.z + (to.z - from.z) * t + from.tx * s,
  ];
  const wide = (2 * (HALF - EDGE_LINE)) / CHECKS;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < CHECKS; c++) {
      const s = -HALF + EDGE_LINE + c * wide;
      b.quad(
        spot(s, r / 3),
        spot(s + wide, r / 3),
        spot(s + wide, (r + 1) / 3),
        spot(s, (r + 1) / 3),
        (r + c) % 2 ? 0x1f2022 : WHITE,
        spot(s, 0, -20)
      );
    }
  }
  // and the grid behind it
  for (let k = 0; k < 6; k++) {
    const at = placer(track, n - 2 - k * 2);
    const s = k % 2 ? 8.5 : -8.5;
    const u = 0.14;
    const below = at(s, -20);
    b.quad(
      at(s - 4, u, 4),
      at(s + 4, u, 4),
      at(s + 4, u, 5),
      at(s - 4, u, 5),
      WHITE,
      below
    );
    for (const e of [-4, 3.3]) {
      b.quad(
        at(s + e, u, -2),
        at(s + e + 0.7, u, -2),
        at(s + e + 0.7, u, 4),
        at(s + e, u, 4),
        WHITE,
        below
      );
    }
  }
}

function gantry(b, track) {
  const at = placer(track, 0.5);
  for (const s of [-1, 1]) {
    const x = s * POST;
    box(b, at, x - 1.2, x + 1.2, -6, 24, -1.2, 1.2, 0x3b4148);
    box(b, at, x - 2.4, x + 2.4, -6, 2, -2.4, 2.4, RED, WHITE);
  }
  box(b, at, -POST - 1.2, POST + 1.2, 18, 25, -1.4, 1.4, 0x2c3138);
  // A checked band along both its faces
  const cols = 20;
  const wide = (2 * POST) / cols;
  for (const a of [-1.5, 1.5]) {
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < cols; c++) {
        if ((r + c) % 2) continue;
        const s = -POST + c * wide;
        const u = 19 + r * 2.5;
        b.quad(
          at(s, u, a),
          at(s + wide, u, a),
          at(s + wide, u + 2.5, a),
          at(s, u + 2.5, a),
          WHITE,
          at(s, u, 0)
        );
      }
    }
  }
}

// Steps of seats with people in them, facing the track, a roof over the back
const CROWD = [
  0xd9534a, 0xe8b23c, 0x4f86b5, 0xf0ece0, 0x5f9b6b, 0xe07f45, 0x6d5a86,
  0x2f3a45,
];
const STAND = {FROM: HALF + CURB + 21, ROWS: 6, DEEP: 4, RISE: 2.6, LONG: 96};
function grandstand(b, track, f, side) {
  const p = placer(track, f);
  const at = (s, u, a) => p(side * s, u, a);
  const {FROM, ROWS, DEEP, RISE, LONG} = STAND;
  const h = LONG / 2;
  for (let r = 0; r < ROWS; r++) {
    const s = FROM + r * DEEP;
    const u = 1.5 + r * RISE;
    box(b, at, s, s + DEEP, -9, u, -h, h, 0x8f959a, 0xb9bdbf);
    for (let k = 0; k * 3.2 < LONG - 3; k++) {
      // (an empty seat here and there)
      const roll =
        Math.abs(Math.sin(k * 12.9898 + r * 78.233) * 43758.5453) % 1;
      if (roll < 0.22) continue;
      const a = -h + 1.6 + k * 3.2;
      box(
        b,
        at,
        s + 1.4,
        s + 2.8,
        u,
        u + 2.3,
        a,
        a + 1.7,
        CROWD[Math.floor(roll * 997) % CROWD.length],
        [0xe3b48f, 0xa8744f, 0x5b3d2a, 0x3a2a20][Math.floor(roll * 577) % 4]
      );
    }
  }
  const back = FROM + ROWS * DEEP;
  const top = 1.5 + ROWS * RISE + 7;
  box(b, at, back, back + 1.2, -9, top, -h, h, 0x6f7a84);
  box(b, at, FROM + 4, back + 1.2, top, top + 0.9, -h, h, RED, WHITE);
}

// Stacks of tyres round the outside of the tight corners
const WALL = HALF + CURB + 22;
function tyreWall(b, track, i, side) {
  const at = placer(track, i);
  const s = side * WALL;
  box(b, at, s - 1.5, s + 1.5, -SINK - 5, 2.6, -4.6, 4.6, i % 2 ? WHITE : RED);
}

// --- THE RALLY ---
const DIRT = [0xc28d57, 0xbd8853];
const RUT = 0x99683b;
const LOOSE = [0xd6a566, 0xd19f60]; // Along its edges
const BANK = [0xcc955a, 0xc68f55];
const RUT_AT = 2.9; // Of each wheel's rut, from the middle of the line
const RUT_WIDE = 1.1;
const STRAW = 0xd9b04c;
const STRAW_TOP = 0xe6c469;
const WOOD = 0x6f5138;
const ROCKS = [0xa4744f, 0xb58460, 0x8d6245];

function dirtRoad(b, track, line) {
  const {n, half, shoulder, lift} = track;
  const section = (i) => {
    const at = placer(track, i);
    const w = line[i % n];
    const low = -EDGE - lift[i % n];
    // (it wanders a little, as a road nobody laid does)
    const wide = half - 2.2 + 0.8 * Math.sin(i * 0.7) * Math.sin(i * 0.31);
    // (the ruts can run right out to the edge)
    const out = RUT_AT + RUT_WIDE + 0.3;
    const left = Math.min(-wide, w - out);
    const right = Math.max(wide, w + out);
    return [
      at(-half - shoulder, low),
      at(-half, 0),
      at(left, 0),
      at(w - RUT_AT - RUT_WIDE, 0),
      at(w - RUT_AT + RUT_WIDE, 0),
      at(w + RUT_AT - RUT_WIDE, 0),
      at(w + RUT_AT + RUT_WIDE, 0),
      at(right, 0),
      at(half, 0),
      at(half + shoulder, low),
    ];
  };
  let p = section(0);
  for (let i = 0; i < n; i++) {
    const q = section(i + 1);
    const under = placer(track, i)(0, -40);
    const k2 = (i >> 2) % 2;
    const dirt = DIRT[(i >> 3) % 2];
    const paints = [
      BANK[k2],
      LOOSE[k2],
      dirt,
      RUT,
      dirt,
      RUT,
      dirt,
      LOOSE[1 - k2],
      BANK[1 - k2],
    ];
    for (let k = 0; k < 9; k++) {
      b.quad(p[k], p[k + 1], q[k + 1], q[k], paints[k], under);
    }
    p = q;
  }
}

// A boulder: a squashed, uneven box with its corners drawn in
function rock(b, at, s, a, size, hex) {
  const r = size;
  const lower = [
    [-1, -0.8],
    [0.8, -1],
    [1, 0.7],
    [-0.7, 1],
  ].map(([x, z]) => at(s + x * r, -3 - r, a + z * r));
  const waist = [
    [-1.1, -0.9],
    [0.9, -1.1],
    [1.05, 0.8],
    [-0.8, 1.05],
  ].map(([x, z], i) => at(s + x * r, r * (0.25 + 0.12 * (i % 3)), a + z * r));
  const top = [
    [-0.5, -0.4],
    [0.4, -0.55],
    [0.5, 0.35],
    [-0.35, 0.5],
  ].map(([x, z], i) => at(s + x * r, r * (0.95 - 0.1 * (i % 2)), a + z * r));
  const mid = at(s, 0, a);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.quad(lower[i], lower[j], waist[j], waist[i], hex, mid);
    b.quad(waist[i], waist[j], top[j], top[i], hex, mid);
  }
  b.quad(top[0], top[1], top[2], top[3], hex, mid);
}

// The banner over the start, on two poles
function banner(b, track) {
  const at = placer(track, 0.5);
  const x = track.half + 5;
  for (const s of [-1, 1]) {
    box(b, at, s * x - 0.7, s * x + 0.7, -9, 20, -0.7, 0.7, WOOD);
  }
  box(b, at, -x, x, 14, 19, -0.3, 0.3, 0xe08a2e);
  for (const a of [-0.45, 0.45]) {
    for (let c = 0; c < 18; c++) {
      const s = -x + (c * 2 * x) / 18;
      const w = (2 * x) / 18;
      const u = c % 2 ? 14 : 15.2;
      b.quad(
        at(s, u, a),
        at(s + w, u, a),
        at(s + w, u + 1.2, a),
        at(s, u + 1.2, a),
        WHITE,
        at(s, u, 0)
      );
    }
  }
}

// The few who came: a striped awning, a trestle table and people standing by
const CAMP = 20; // How far out from the road's edge
function camp(b, track, f, side, ground) {
  const p = placer(track, f);
  const at = (s, u, a) => p(side * s, u, a);
  const s0 = track.half + CAMP;
  const h = 7.5;
  // (dug in deeper than the ground falls away)
  for (const s of [s0, s0 + 12]) {
    for (const a of [-9, 9]) {
      box(b, at, s - 0.4, s + 0.4, ground - 6, h, a - 0.4, a + 0.4, WOOD);
    }
  }
  for (let k = 0; k < 5; k++) {
    const a = -10 + k * 4;
    const hex = k % 2 ? WHITE : 0x3f7f86;
    const mid = at(s0 + 6, h - 3, a + 2);
    b.quad(
      at(s0 - 1.5, h, a),
      at(s0 + 6, h + 3.4, a),
      at(s0 + 6, h + 3.4, a + 4),
      at(s0 - 1.5, h, a + 4),
      hex,
      mid
    );
    b.quad(
      at(s0 + 13.5, h, a),
      at(s0 + 6, h + 3.4, a),
      at(s0 + 6, h + 3.4, a + 4),
      at(s0 + 13.5, h, a + 4),
      hex,
      mid
    );
  }
  box(b, at, s0 + 5, s0 + 8, ground, ground + 2.2, -5, 5, WOOD, 0x9a7650);
  for (const [s, a, shirt, hair] of [
    [-4, -15, 0xd9534a, 0x3a2a20],
    [-3.4, -11.6, 0xf0ece0, 0xa8744f],
    [-4.6, 13, 0x4f86b5, 0x2b211b],
    [-3, 17, 0xe8b23c, 0x6b4a30],
    [3, -3, 0x5f9b6b, 0x3a2a20],
  ]) {
    const x = s0 + s;
    box(
      b,
      at,
      x - 0.5,
      x + 0.5,
      ground - 2,
      ground + 2,
      a - 0.7,
      a + 0.7,
      0x3c4654
    );
    box(
      b,
      at,
      x - 0.6,
      x + 0.6,
      ground + 2,
      ground + 4.2,
      a - 0.9,
      a + 0.9,
      shirt
    );
    box(
      b,
      at,
      x - 0.5,
      x + 0.5,
      ground + 4.3,
      ground + 5.4,
      a - 0.5,
      a + 0.5,
      0xc99472,
      hair
    );
  }
}

// A board with an arrow on it, for a corner to the right (or left)
function arrowBoard(b, track, i, side) {
  const at = placer(track, i);
  const s = side * (track.half + 5);
  for (const d of [-2.6, 2.6]) {
    box(b, at, s + d - 0.25, s + d + 0.25, -8, 3.4, 0, 0.5, WOOD);
  }
  box(b, at, s - 3.6, s + 3.6, 2.2, 5.6, -0.2, 0.2, 0xf0c231);
  // Two chevrons, on the face you come at, pointing round the corner
  for (const c of [-1.7, 1.1]) {
    const tip = -side * 1.5;
    for (const [u0, u1] of [
      [2.5, 3.9],
      [5.3, 3.9],
    ]) {
      const x = s + c * -side;
      b.quad(
        at(x, u0, -0.35),
        at(x - side * 0.9, u0, -0.35),
        at(x + tip - side * 0.9, u1, -0.35),
        at(x + tip, u1, -0.35),
        0x26231f,
        at(x, u0, 3)
      );
    }
  }
}

function rally(b, track, line, block, addBarrier) {
  const {n, bends, half, shoulder, lift} = track;
  dirtRoad(b, track, line);
  banner(b, track);
  for (const s of [-1, 1]) {
    block(0.5, s * (half + 5), 4, 0, 2, true);
    const sx = s * (half + 5);
    addBarrier(0.5, sx - 1.5, sx + 1.5, 14, -1.5, 1.5);
  }
  let turn = 0;
  for (let i = 0; i < n; i++) turn += bends[i];
  const f = (n - 4) % n;
  const side = turn > 0 ? -1 : 1;
  camp(b, track, f, side, -EDGE);
  for (const a of [-8, 8]) block(f, side * (half + CAMP + 6), 2, a, 8);

  // Bales round the outside of the tight corners, a board before each
  const busy = new Uint8Array(n);
  for (const {at, turn: t} of cornersOf(bends)) {
    if (Math.abs(t) < 0.95) continue;
    const out = -Math.sign(t);
    const run = [];
    for (let k = -8; k <= 8; k++) {
      const i = (at + k + n) % n;
      if (i < 14 || i > n - 16 || Math.abs(bends[i]) < 1 / 170) continue;
      run.push({i, k});
    }
    const first = run.length ? run[0].i : null;
    for (let r = 0; r < run.length; r++) {
      const {i, k} = run[r];
      busy[i] = 1;
      const s = out * (half + 7);
      const drop = ((EDGE + lift[i]) * 7) / shoulder;
      const p = placer(track, i);
      box(
        b,
        p,
        s - 1.6,
        s + 1.6,
        -drop - 2,
        2.2 - drop,
        -3.1,
        3.1,
        STRAW,
        STRAW_TOP
      );
      if (k % 3 === 0) {
        box(
          b,
          p,
          s - 1.4,
          s + 1.4,
          2.2 - drop,
          4.4 - drop,
          -2.6,
          2.6,
          STRAW,
          STRAW_TOP
        );
      }
      block(i, s, 1, 0, 3.2, true);
      const hasPrev = r > 0 && run[r - 1].k === k - 1;
      const hasNext = r + 1 < run.length && run[r + 1].k === k + 1;
      addBarrier(
        i,
        s - 1.6,
        s + 1.6,
        (k % 3 === 0 ? 4.4 : 2.2) - drop,
        hasPrev ? -8 : -3.1,
        hasNext ? 8 : 3.1
      );
    }
    if (first === null) continue;
    const i = (first - 6 + n) % n;
    if (i < 14 || i > n - 16 || busy[i]) continue;
    arrowBoard(b, track, i, out);
    busy[i] = 1;
    block(i, out * (half + 5), 2, 0, 2.5);
  }
  // Rocks here and there at the foot of its banks
  for (let i = 20; i < n - 20; i += 3) {
    const roll = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
    if (busy[i] || roll > 0.34) continue;
    const s = (i % 2 ? 1 : -1) * (half + shoulder - 2 + roll * 14);
    const size = 1.4 + ((roll * 53) % 1) * 2.4;
    const p = placer(track, i);
    const drop = EDGE + lift[i] - 1;
    rock(b, (x, u, a) => p(x, u - drop, a), s, 0, size, ROCKS[i % 3]);
    block(i, s, -drop + 1, 0, size + 0.4);
  }
}

// --- THE ALIEN TRACK ---
const GLASS = [0x2f2942, 0x352e4a, 0x2b263d];
const GLASS_WORN = 0x463c61;
const GLASS_EDGE = 0x4c4268;
const SLAG = [0x4a3f4f, 0x54475a, 0x413747]; // The rough rock it lies on
const STONES = [0x3d3a44, 0x47434f, 0x35323c];
const GLOW_AT = 2.2; // The glowing lines, in from its edges
const GLOW_WIDE = 0.8;

const noise = (i) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;

// Poured, not laid: long facets, a little unlike each other
function glassRoad(b, glow, track, line) {
  const {n, half, shoulder} = track;
  const section = (i) => {
    const at = placer(track, i);
    const k = i % n;
    // (the lines between the facets wander)
    const w = Math.max(-10, Math.min(10, line[k]));
    const a = w - 6 + 2 * Math.sin(k * 0.21);
    const c = w + 6 + 2 * Math.sin(k * 0.17 + 1);
    const rough = 1 + noise(k) * 0.25;
    return [
      at(-half - shoulder * rough, -edgeDrop(track, k, -1) * rough),
      at(-half, 0),
      at(-half + GLOW_AT, 0),
      at(-half + GLOW_AT + GLOW_WIDE, 0),
      at(a, 0),
      at(c, 0),
      at(half - GLOW_AT - GLOW_WIDE, 0),
      at(half - GLOW_AT, 0),
      at(half, 0),
      at(half + shoulder * rough, -edgeDrop(track, k, 1) * rough),
    ];
  };
  let p = section(0);
  for (let i = 0; i < n; i++) {
    const q = section(i + 1);
    const under = placer(track, i)(0, -60);
    const paints = [
      SLAG[i % 3],
      GLASS_EDGE,
      null,
      GLASS[(i >> 2) % 3],
      GLASS_WORN,
      GLASS[((i + 5) >> 2) % 3],
      null,
      GLASS_EDGE,
      SLAG[(i + 1) % 3],
    ];
    for (let k = 0; k < 9; k++) {
      const to = paints[k] === null ? glow : b;
      to.quad(p[k], p[k + 1], q[k + 1], q[k], paints[k] ?? WHITE, under);
    }
    p = q;
  }
}

// A standing stone: tall, uneven, leaning a little
function stone(b, at, s, a, foot, high, wide, k) {
  const lean = (noise(k) - 0.5) * 3;
  const ring = (u, r, drift) =>
    [
      [-1, -0.7],
      [0.9, -0.8],
      [1, 0.75],
      [-0.85, 0.8],
    ].map(([x, z], i) =>
      at(
        s + x * r + drift,
        u + (u > foot ? noise(k + i) * wide * 0.7 : 0),
        a + z * r * 0.75
      )
    );
  const low = ring(foot - 24, wide * 1.15, 0);
  const mid = ring(foot + high * 0.55, wide, lean * 0.5);
  const top = ring(foot + high, wide * 0.72, lean);
  const hex = STONES[k % 3];
  const within = at(s, foot + high / 2, a);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.quad(low[i], low[j], mid[j], mid[i], hex, within);
    b.quad(mid[i], mid[j], top[j], top[i], hex, within);
  }
  b.quad(top[0], top[1], top[2], top[3], STONES[(k + 1) % 3], within);
}

// Where the crystals beside it stand: {x, y, z, scale, k}
function besideBends(track, block) {
  const {n, bends, half, shoulder} = track;
  const spots = [];
  for (let i = 24; i < n - 24; i += 1 + Math.floor(noise(i) * 8)) {
    if (Math.abs(bends[i]) < 1 / 620) continue;
    // Mostly round the outside, for the bend to be seen coming
    const outside = noise(i * 3 + 1) < 0.8 ? 1 : -1;
    const side = -Math.sign(bends[i]) * outside;
    const scale = 0.7 + Math.pow(noise(i * 7 + 2), 3) * 1.9;
    const across = side * (half + shoulder + 5 + noise(i * 5) * 16);
    const up = -edgeDrop(track, i, side) - 1.5;
    const [x, y, z] = placer(track, i)(across, up);
    spots.push({x, y, z, scale, k: spots.length});
    block(i, across, up + 6, 0, 3 + scale * 2.5);
  }
  return spots;
}

function alien(b, glow, track, line, block, addBarrier) {
  const {half} = track;
  glassRoad(b, glow, track, line);
  // The start: a line of light, under a gate of three stones
  const at = placer(track, 0);
  const lay = 0.12;
  glow.quad(
    at(-half + 4, lay, -0.8),
    at(half - 4, lay, -0.8),
    at(half - 4, lay, 0.8),
    at(-half + 4, lay, 0.8),
    WHITE,
    at(0, -20)
  );
  const post = half + 6;
  for (const s of [-1, 1]) {
    box(b, at, s * post - 4, s * post + 4, -12, 34, -3.4, 3.4, STONES[s + 1]);
    block(0, s * post, 5, 0, 5, true);
    addBarrier(0, s * post - 4, s * post + 4, 34, -3.4, 3.4);
    // (marks cut in their faces, alight)
    for (const f of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const u = 6 + k * 6.4;
        const wide = 1 + noise(k * 3 + s) * 1.6;
        const z = f * 3.55;
        glow.quad(
          at(s * post - wide, u, z),
          at(s * post + wide, u, z),
          at(s * post + wide * 0.4, u + 2.6, z),
          at(s * post - wide * 0.4, u + 2.6, z),
          WHITE,
          at(s * post, u, 0)
        );
      }
    }
  }
  box(b, at, -post - 7, post + 7, 34, 42, -4.2, 4.2, STONES[0], STONES[1]);
  // and a broken ring of others round it
  for (let k = 0; k < 14; k++) {
    const turn = ((k + 0.5) / 14) * Math.PI * 2;
    const s = Math.cos(turn) * 66;
    const a = Math.sin(turn) * 66;
    if (Math.abs(s) < half + 16 || noise(k * 11) < 0.15) continue;
    const foot = -EDGE;
    stone(b, at, s, a, foot, 13 + noise(k * 5) * 12, 3.4, k);
    block(0, s, 3, a, 4);
  }
}

// The small crystals on the road, that hurry you along: {f, across}
function hurriers(track, line) {
  const {n, bends, half} = track;
  const spots = [];
  for (let i = 45; i < n - 30; i += 62 + Math.floor(noise(i) * 40)) {
    // Out by the edge, away from the easy way through
    const side = Math.sign(-bends[i] || -line[i]) || 1;
    const far = side * (half - 8);
    for (const k of [0, 5, 10]) spots.push({f: i + k, across: far});
  }
  return spots;
}

/**
 * Its geometry, and what's solid beside it: {geometry, solid: [{x, y, z,
 * radius, barrier}], barriers: [{x, z, tx, tz, halfSide, halfAlong, top}]},
 * and for the alien one `glow` (what shines), `crystals` and `hurry` (the ones
 * on the road). `line` is the racers' (racers-logic.js), worn into the tarmac.
 */
export function trackModel(track, line) {
  const {n, bends} = track;
  const b = new Builder();
  const solid = [];
  const barriers = [];
  const block = (f, side, up, along, radius, barrier = false) => {
    const [x, y, z] = placer(track, f)(side, up, along);
    solid.push({x, y, z, radius, barrier});
  };
  const addBarrier = (f, s0, s1, u1, a0, a1) => {
    const p = trackAt(track, f, 0, {});
    const sMid = (s0 + s1) / 2;
    const aMid = (a0 + a1) / 2;
    barriers.push({
      x: p.x - p.tz * sMid + p.tx * aMid,
      z: p.z + p.tx * sMid + p.tz * aMid,
      tx: p.tx,
      tz: p.tz,
      halfSide: Math.abs(s1 - s0) / 2,
      halfAlong: Math.abs(a1 - a0) / 2,
      top:
        p.y +
        u1 +
        p.slope * aMid -
        p.bank * Math.max(-track.half, Math.min(track.half, sMid)),
    });
  };
  if (track.kind === 'alien') {
    const glow = new Builder();
    alien(b, glow, track, line, block, addBarrier);
    return {
      geometry: b.geometry(),
      solid,
      barriers,
      glow: glow.geometry(),
      crystals: besideBends(track, block),
      hurry: hurriers(track, line),
    };
  }
  if (track.dirt) {
    rally(b, track, line, block, addBarrier);
    return {geometry: b.geometry(), solid, barriers};
  }
  surface(b, track, line);
  gantry(b, track);
  for (const s of [-1, 1]) {
    block(0.5, s * POST, 5, 0, 3, true);
    addBarrier(0.5, s * POST - 2.4, s * POST + 2.4, 24, -2.4, 2.4);
  }
  // The stand is on whichever side of the start has the room: the outside
  let turn = 0;
  for (let i = 0; i < n; i++) turn += bends[i];
  const stand = turn > 0 ? -1 : 1;
  const f = (n - 7) % n;
  grandstand(b, track, f, stand);
  for (let a = -40; a <= 40; a += 16) {
    block(f, stand * (STAND.FROM + 13), 6, a, 12, true);
  }
  addBarrier(
    f,
    stand * STAND.FROM,
    stand * (STAND.FROM + STAND.ROWS * STAND.DEEP + 1.2),
    1.5 + STAND.ROWS * STAND.RISE + 8,
    -STAND.LONG / 2,
    STAND.LONG / 2
  );
  for (const {at, turn: t} of cornersOf(bends)) {
    if (Math.abs(t) < 1.1) continue;
    const side = -Math.sign(t);
    const run = [];
    for (let k = -7; k <= 7; k++) {
      const i = (at + k + n) % n;
      // Clear of the start, and only where it does bend
      if (i < 16 || i > n - 20 || Math.abs(bends[i]) < 1 / 260) continue;
      run.push({i, k});
    }
    for (let r = 0; r < run.length; r++) {
      const {i, k} = run[r];
      tyreWall(b, track, i, side);
      block(i, side * WALL, 1, 0, 3.5, true);
      const s = side * WALL;
      const hasPrev = r > 0 && run[r - 1].k === k - 1;
      const hasNext = r + 1 < run.length && run[r + 1].k === k + 1;
      // Seamless overlap across the narrow block-to-block seams prevents corner
      // snagging when scraping along the wall, while end caps stay flush at 4.6
      addBarrier(
        i,
        s - 1.5,
        s + 1.5,
        2.6,
        hasPrev ? -8.5 : -4.6,
        hasNext ? 8.5 : 4.6
      );
    }
  }
  return {geometry: b.geometry(), solid, barriers};
}
