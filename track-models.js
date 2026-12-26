// --- THE RACE TRACK: ITS MODELS ---
// The whole of a track (track-logic.js) as one geometry: tarmac with the dark
// line the cars wear into it, white edges, red and white kerbs round the
// corners, a gravel verge down to the grass, the start line under its gantry,
// a grandstand and tyre walls. Painted by corner, for the small boats'
// material, so it's one draw call and no shader of its own.
import {Builder} from './rail-models.js';
import {TRACK, cornersOf, trackAt} from './track-logic.js';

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
    p.y + up + p.slope * along,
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

/**
 * Its geometry, and what's solid beside it: {geometry, solid: [{x, y, z,
 * radius}]}. `line` is the racers' (racers-logic.js), worn into the tarmac.
 */
export function trackModel(track, line) {
  const {n, bends} = track;
  const b = new Builder();
  const solid = [];
  const block = (f, side, up, along, radius) => {
    const [x, y, z] = placer(track, f)(side, up, along);
    solid.push({x, y, z, radius});
  };
  surface(b, track, line);
  gantry(b, track);
  for (const s of [-1, 1]) block(0.5, s * POST, 5, 0, 3);
  // The stand is on whichever side of the start has the room: the outside
  let turn = 0;
  for (let i = 0; i < n; i++) turn += bends[i];
  const stand = turn > 0 ? -1 : 1;
  const f = (n - 7) % n;
  grandstand(b, track, f, stand);
  for (let a = -40; a <= 40; a += 16) {
    block(f, stand * (STAND.FROM + 13), 6, a, 12);
  }
  for (const {at, turn: t} of cornersOf(bends)) {
    if (Math.abs(t) < 1.1) continue;
    const side = -Math.sign(t);
    for (let k = -7; k <= 7; k++) {
      const i = (at + k + n) % n;
      // Clear of the start, and only where it does bend
      if (i < 16 || i > n - 20 || Math.abs(bends[i]) < 1 / 260) continue;
      tyreWall(b, track, i, side);
      block(i, side * WALL, 1, 0, 3.5);
    }
  }
  return {geometry: b.geometry(), solid};
}
