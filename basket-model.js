// --- IN A HOT AIR BALLOON'S BASKET: THE MODEL ---
// The basket you ride in (balloon-ride.js), drawn in place of that balloon's
// plain one (hot-air-model.js): woven wicker with a padded rim, poles and
// ropes up to the mouth, the burner on its frame, and a few things brought
// along. Measured as the balloon is: the middle of its envelope at the
// origin.
import {Builder} from './rail-models.js';
import {box} from './ferry-models.js';
import {beam} from './cable-models.js';

const WICKER = [0xb9834a, 0xa87440, 0xc79257, 0x9b693a];
const WICKER_DARK = 0x74491f;
const LEATHER = 0x8a4b2d;
const LEATHER_LIGHT = 0xa35d39;
const BOARDS = [0x9a7a58, 0x8f7050, 0xa38360];
const ROPE = 0xcbb07c;
const STEEL = 0x8b929a;
const STEEL_DARK = 0x5f666e;
const BRASS = 0xd8ab55;
const TANK = 0xd9dde0;
const RED = 0xc8493a;
const BLANKET = [0x2f8f93, 0xf3e6c8, 0xe08a4a];
const GLOW = 0xfff0c4;

/** The basket: its floor and rim, half its width at each, the burner's
 *  frame, and the mouth of the envelope the ropes go to. */
export const BASKET = {
  FLOOR: -50.2,
  RIM: -46.3,
  LOW: 2.7,
  HIGH: 3.15,
  FRAME: -40.6,
  MOUTH: {Y: -37.6, R: 6.1},
};

/** Where your eyes are, and which way you look first (0 is ahead): from the
 *  back of the basket over its front, and the other way about. */
export const BASKET_SEATS = [
  {x: 0, y: -43.6, z: -2.1, yaw: 0, pitch: -0.05},
  {x: 0, y: -43.6, z: 2.1, yaw: Math.PI, pitch: -0.05},
];

export function basketModel() {
  const b = new Builder();
  const {FLOOR, RIM, LOW, HIGH, FRAME, MOUTH} = BASKET;
  const inside = [0, (FLOOR + RIM) / 2, 0];

  // Four woven sides: over and under, each strand a little in or out
  const rows = 11;
  const cols = 16;
  // (a corner of side s: t across it, up from the floor to the rim)
  const on = (s, t, up, deep) => {
    const w = LOW + (HIGH - LOW) * up - deep;
    const a = (t * 2 - 1) * w;
    const y = FLOOR + (RIM - FLOOR) * up;
    return [
      [a, y, w],
      [w, y, -a],
      [-a, y, -w],
      [-w, y, a],
    ][s];
  };
  for (let s = 0; s < 4; s++) {
    b.quad(
      on(s, 0, 0, 0),
      on(s, 1, 0, 0),
      on(s, 1, 1, 0),
      on(s, 0, 1, 0),
      WICKER_DARK,
      inside,
      true
    );
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const over = (r + c) % 2;
        const [u0, u1] = [(r + 0.06) / rows, (r + 0.94) / rows];
        const [t0, t1] = [(c - 0.1) / cols, (c + 1.1) / cols];
        const mid = (c + 0.5) / cols;
        const deep = over ? 0.13 : 0.06;
        const hex = WICKER[(r * 3 + c * 5 + s) % 4];
        // (each strand bulges in the middle)
        for (const [from, to, d0, d1] of [
          [Math.max(0, t0), mid, 0.03, deep],
          [mid, Math.min(1, t1), deep, 0.03],
        ]) {
          b.quad(
            on(s, from, u0, d0),
            on(s, to, u0, d1),
            on(s, to, u1, d1),
            on(s, from, u1, d0),
            hex,
            inside,
            true
          );
        }
      }
    }
  }
  // The floor's boards, dark in between
  box(b, -LOW, LOW, FLOOR - 0.4, FLOOR - 0.2, -LOW, LOW, WICKER_DARK);
  for (let i = 0; i < 9; i++) {
    const w = (LOW * 2) / 9;
    const x = -LOW + i * w;
    box(
      b,
      x + 0.02,
      x + w - 0.02,
      FLOOR - 0.2,
      FLOOR + 0.05,
      -LOW,
      LOW,
      BOARDS[(i * 7) % 3]
    );
  }

  // The rim: a padded roll of leather, laced every so often
  const roll = 0.34;
  for (let s = 0; s < 4; s++) {
    const [p, q] = [on(s, 0, 1, 0), on(s, 1, 1, 0)];
    const at = (t, a) => {
      const out = [p[0] + (q[0] - p[0]) * t, 0, p[2] + (q[2] - p[2]) * t];
      const side = [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ][s];
      return [
        out[0] + side[0] * Math.cos(a) * roll,
        RIM + 0.1 + Math.sin(a) * roll,
        out[2] + side[1] * Math.cos(a) * roll,
      ];
    };
    const round = 8;
    const laps = 14;
    for (let i = 0; i < laps; i++) {
      const lace = i % 2;
      for (const [t0, t1, hex] of [
        [i / laps, (i + 0.86) / laps, lace ? LEATHER : LEATHER_LIGHT],
        [(i + 0.86) / laps, (i + 1) / laps, WICKER_DARK],
      ]) {
        for (let k = 0; k < round; k++) {
          const [a0, a1] = [k, k + 1].map((n) => (n / round) * Math.PI * 2);
          const mid = at((t0 + t1) / 2, 0);
          const c = at((t0 + t1) / 2, Math.PI);
          b.quad(at(t0, a0), at(t1, a0), at(t1, a1), at(t0, a1), hex, [
            (mid[0] + c[0]) / 2,
            RIM + 0.1,
            (mid[2] + c[2]) / 2,
          ]);
        }
      }
    }
  }

  // A pole at each corner, sleeved in leather, to the burner's frame, and
  // ropes on from there to the mouth
  const frame = 1.75;
  const corners = [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ];
  corners.forEach(([sx, sz], i) => {
    const foot = [sx * HIGH, RIM, sz * HIGH];
    const head = [sx * frame, FRAME, sz * frame];
    const part = (t) => foot.map((v, k) => v + (head[k] - v) * t);
    beam(b, foot, head, 0.17, STEEL);
    beam(b, part(0), part(0.5), 0.26, LEATHER);
    for (const t of [0.12, 0.27, 0.42]) {
      beam(b, part(t), part(t + 0.03), 0.31, BRASS);
    }
    const [nx, nz] = corners[(i + 1) % 4];
    beam(b, head, [nx * frame, FRAME, nz * frame], 0.18, STEEL_DARK);
    // Two ropes from each corner of the rim, spreading to the mouth
    for (const turn of [-0.28, 0.28]) {
      const a = Math.atan2(sx, sz) + turn;
      beam(
        b,
        head,
        [Math.sin(a) * MOUTH.R, MOUTH.Y, Math.cos(a) * MOUTH.R],
        0.08,
        ROPE
      );
    }
  });
  // The burner across the frame: two cans with coils round them, and a
  // handle to pull
  beam(b, [-frame, FRAME, 0], [frame, FRAME, 0], 0.16, STEEL_DARK);
  can(b, 0, 0, FRAME - 0.85, FRAME - 0.05, 0.7, STEEL, [
    [0.2, BRASS],
    [0.5, STEEL_DARK],
    [0.8, BRASS],
  ]);
  beam(b, [0, FRAME - 0.7, 0], [0.75, FRAME - 1.25, 0], 0.09, RED);
  // (its hoses, down one pole)
  for (const s of [-1, 1]) {
    beam(
      b,
      [s * 0.5, FRAME - 0.5, 0],
      [s * frame, FRAME - 0.35, -frame],
      0.09,
      0x3a3f45
    );
    beam(
      b,
      [s * frame, FRAME - 0.35, -frame],
      [s * (HIGH - 0.3), RIM, 0.3 - HIGH],
      0.09,
      0x3a3f45
    );
  }

  // Along for the ride: gas bottles, a hamper, a blanket, a map on the rim
  for (const [x, z] of [
    [-1.95, -1.95],
    [1.95, 1.95],
  ]) {
    can(b, x, z, FLOOR + 0.05, FLOOR + 2.7, 0.62, TANK, [
      [0.14, RED],
      [0.82, LEATHER],
      [0.45, LEATHER],
    ]);
    can(b, x, z, FLOOR + 2.7, FLOOR + 3.05, 0.2, BRASS, []);
  }
  box(b, 0.9, 2.45, FLOOR + 0.05, FLOOR + 1.2, -2.4, -1.4, WICKER[2]);
  box(b, 0.82, 2.53, FLOOR + 1.2, FLOOR + 1.42, -2.46, -1.34, WICKER_DARK);
  box(b, 1.2, 1.32, FLOOR + 0.2, FLOOR + 1.46, -1.36, -1.3, LEATHER);
  box(b, 2.02, 2.14, FLOOR + 0.2, FLOOR + 1.46, -1.36, -1.3, LEATHER);
  // A striped blanket over the front rim, and one over the back
  for (const s of [-1, 1]) {
    const stripes = 7;
    const x0 = s > 0 ? -2.35 : 0.75;
    for (let i = 0; i < stripes; i++) {
      const [x, x1] = [x0 + i * 0.23, x0 + (i + 1) * 0.23];
      const hex = BLANKET[[0, 1, 0, 2, 0, 1, 0][i]];
      const fold = [
        [HIGH - 0.52, RIM - 1.35 - (i % 2) * 0.05],
        [HIGH - 0.44, RIM - 0.05],
        [HIGH - 0.27, RIM + 0.43],
        [HIGH + 0.22, RIM + 0.47],
        [HIGH + 0.44, RIM + 0.05],
      ];
      for (let k = 0; k < fold.length - 1; k++) {
        const [w0, y0] = fold[k];
        const [w1, y1] = fold[k + 1];
        b.quad(
          [x, y0, s * w0],
          [x1, y0, s * w0],
          [x1, y1, s * w1],
          [x, y1, s * w1],
          hex,
          [x, RIM - 0.4, s * (HIGH + 0.1)]
        );
      }
    }
  }
  shade(b);
  // A lantern hung from two of the poles
  const LAMP = 2.15;
  for (const s of [-1, 1]) {
    beam(
      b,
      [s * 2.6, -43.9, s * 2.6],
      [s * LAMP, -43.95, s * LAMP],
      0.07,
      STEEL_DARK
    );
    beam(
      b,
      [s * LAMP, -43.95, s * LAMP],
      [s * LAMP, -44.3, s * LAMP],
      0.05,
      STEEL_DARK
    );
  }
  const from = b.col.length;
  for (const s of [-1, 1]) {
    const [x, y, z] = [s * LAMP, -44.35, s * LAMP];
    box(b, x - 0.17, x + 0.17, y - 0.5, y - 0.08, z - 0.17, z + 0.17, GLOW);
  }
  for (let i = from; i < b.col.length; i++) b.col[i] *= 1.3;
  for (const s of [-1, 1]) {
    const [x, y, z] = [s * LAMP, -44.35, s * LAMP];
    box(b, x - 0.23, x + 0.23, y - 0.08, y + 0.05, z - 0.23, z + 0.23, BRASS);
    box(b, x - 0.23, x + 0.23, y - 0.6, y - 0.5, z - 0.23, z + 0.23, BRASS);
  }
  return b.geometry(false);
}

// Something round, eight-sided, with bands [how far up it, color]
function can(b, x, z, y0, y1, r, hex, bands) {
  const ring = (y, wide) =>
    [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      return [x + Math.sin(a) * wide, y, z + Math.cos(a) * wide];
    });
  const wall = (lo, hi, wide, color) => {
    const [p, q] = [ring(lo, wide), ring(hi, wide)];
    for (let i = 0; i < 8; i++) {
      b.quad(p[i], p[i + 1], q[i + 1], q[i], color, [x, (lo + hi) / 2, z]);
      for (const [c, y] of [
        [p, lo],
        [q, hi],
      ]) {
        const mid = [x, y, z];
        b.quad(c[i], c[i + 1], mid, mid, color, [x, (lo + hi) / 2, z]);
      }
    }
  };
  wall(y0, y1, r, hex);
  const tall = y1 - y0;
  for (const [t, color] of bands) {
    wall(y0 + tall * (t - 0.05), y0 + tall * (t + 0.05), r * 1.08, color);
  }
}

// The light, painted on: open sky above, darker down by the floor
function shade(b) {
  const {FLOOR, RIM} = BASKET;
  for (let i = 0; i < b.pos.length; i += 3) {
    const high = Math.max(
      0,
      Math.min(1, (b.pos[i + 1] - FLOOR) / (RIM - FLOOR))
    );
    const up = b.nrm[i + 1];
    let light = 0.5 + 0.34 * high + 0.18 * Math.max(0, up);
    if (up < -0.5) light *= 0.72;
    light *= 1 + 0.08 * b.nrm[i] + 0.05 * b.nrm[i + 2];
    for (let k = 0; k < 3; k++) b.col[i + k] *= Math.min(1.06, light);
  }
}
