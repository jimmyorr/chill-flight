// --- INSIDE A CABIN OF THE CABLE CAR: THE MODEL ---
// The cabin you ride back up in after skiing (lift-ride.js), drawn in place
// of that cabin's outside: a bench at either end, windows all round between
// timber posts, a lamp, and your skis in the corner. Measured as the cabin is
// (cable-models.js): its grip on the rope at the origin, +z its front.
import {Builder} from './rail-models.js';
import {box} from './ferry-models.js';
import {CABIN, beam} from './cable-models.js';
import {limb, pad, turned} from './ride-models.js';
import {skierHead} from './ski-models.js';

const RED = 0xb8432f;
const CREAM = 0xf3e6c8;
const TIMBER = 0xa06a42;
const TIMBER_LIGHT = 0xbd8755;
const TIMBER_DARK = 0x6e452d;
const FLOOR = [0x9a7a58, 0x8f7050, 0xa38360];
const BRASS = 0xd8ab55;
const CUSHION = 0x3f7762;
const SKI = 0x27b3b8;
const GLOW = 0xfff0c4;
const DARK = 0x2c3547;
const STEEL = 0x9aa4ae;

const {W, L, TOP, FLOOR: DROP} = CABIN;
/** Heights inside, down from the rope: the floor, the windows' bottom and
 *  top, and the ceiling. */
export const INSIDE = {
  FLOOR: -DROP + 0.5,
  SILL: -DROP + 4.7,
  HEAD: -TOP - 1.2,
  CEILING: -TOP - 0.45,
};

/** Where your eyes are on each bench, and which way you look first (0 is
 *  ahead, up the mountain, and the ski run is to the right): back down the
 *  valley, and up along the run. */
export const LIFT_SEATS = [
  {x: -0.6, y: -11.6, z: 3, yaw: Math.PI + 0.36, pitch: -0.15},
  {x: -0.6, y: -11.6, z: -3, yaw: -0.75, pitch: -0.08},
];

/** The room, its light painted on. */
export function liftRoom() {
  const b = new Builder();
  const {FLOOR: Y0, SILL, HEAD, CEILING} = INSIDE;
  // The walls lean in to the roof, corners cut off, so eight sides
  const ring = (w, l, y) => {
    const k = 1.5;
    return [
      [w, y, l - k],
      [w, y, k - l],
      [w - k, y, -l],
      [k - w, y, -l],
      [-w, y, k - l],
      [-w, y, l - k],
      [k - w, y, l],
      [w - k, y, l],
    ];
  };
  const low = ring(W - 0.45, L - 0.45, Y0);
  const sill = ring(W - 0.15, L - 0.15, SILL);
  const head = ring(W - 0.65, L - 0.65, HEAD);
  const roof = ring(W - 1.3, L - 1.3, CEILING);
  const out = (p, q) => [(p[0] + q[0]) * 3, p[1], (p[2] + q[2]) * 3];
  const mix = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
  for (let k = 0; k < 8; k++) {
    const n = (k + 1) % 8;
    // Boarded below the windows, in upright boards
    const boards = k === 0 || k === 4 ? 9 : k % 2 ? 3 : 6;
    for (let i = 0; i < boards; i++) {
      const [t0, t1] = [i / boards, (i + 1) / boards];
      b.quad(
        mix(low[k], low[n], t0),
        mix(low[k], low[n], t1),
        mix(sill[k], sill[n], t1),
        mix(sill[k], sill[n], t0),
        i % 2 ? TIMBER : TIMBER_LIGHT,
        out(low[k], low[n])
      );
    }
    const y = Y0 - 0.1; // (what shows between the boards)
    const [p, q] = [low[k], low[n]].map((c) => [c[0] * 1.03, y, c[2] * 1.03]);
    b.quad(p, q, [0, y, 0], [0, y, 0], TIMBER_DARK, [0, y - 9, 0]);
    b.quad(head[k], head[n], roof[n], roof[k], CREAM, out(head[k], head[n]));
    b.quad(roof[k], roof[n], [0, CEILING, 0], [0, CEILING, 0], CREAM, [
      0,
      CEILING + 9,
      0,
    ]);
    beam(b, sill[k], sill[n], 0.42, TIMBER_DARK);
    beam(b, head[k], head[n], 0.5, TIMBER_DARK);
    beam(b, sill[k], head[k], 0.36, RED);
    // (and one in the middle of the long sides)
    if (k % 4 === 0) {
      beam(
        b,
        mix(sill[k], sill[n], 0.5),
        mix(head[k], head[n], 0.5),
        0.26,
        RED
      );
    }
    beam(b, roof[k], [0, CEILING - 0.05, 0], 0.2, TIMBER);
  }
  // The floor, across
  const rows = 12;
  for (let i = 0; i < rows; i++) {
    const z0 = -L + 0.4 + ((2 * L - 0.8) * i) / rows;
    const z1 = z0 + (2 * L - 0.8) / rows - 0.06;
    const end = Math.max(Math.abs(z0), Math.abs(z1));
    const w = W - 0.4 - Math.max(0, end - (L - 1.9));
    box(b, -w, w, Y0 - 0.2, Y0, z0, z1, FLOOR[(i * 7) % 3]);
  }
  // A bench at each end: slats, a cushion, a back
  for (const s of [-1, 1]) {
    const z = (d) => s * (L - d);
    const span = (p, q) => [Math.min(z(p), z(q)), Math.max(z(p), z(q))];
    for (let i = 0; i < 3; i++) {
      const [z0, z1] = span(0.8 + i * 0.72, 1.44 + i * 0.72);
      box(b, -2.7, 2.7, Y0 + 1.95, Y0 + 2.15, z0, z1, TIMBER_LIGHT);
    }
    for (const x of [-1.32, 1.32]) {
      pad(
        b,
        [x - 1.24, Y0 + 2.15, z(0.95)],
        [2.48, 0, 0],
        [0, 0, z(2.85) - z(0.95)],
        [0, 0.34, 0],
        CUSHION,
        0.24
      );
      // (and one to lean back on)
      pad(
        b,
        [x - 1.24, Y0 + 2.6, z(0.62)],
        [2.48, 0, 0],
        [0, 1.55, z(0.5) - z(0.62)],
        [0, 0, z(0.95) - z(0.62)],
        CUSHION,
        0.24
      );
    }
    for (const x of [-2.3, 2.3]) {
      const [z0, z1] = span(1, 2.7);
      box(b, x - 0.13, x + 0.13, Y0, Y0 + 1.95, z0, z1, TIMBER_DARK);
    }
  }
  // Your skis and poles in a rack by the door
  const [foot, up] = [W - 1.35, W - 0.8];
  for (const z of [-0.65, -0.15]) {
    const high = HEAD - 0.7;
    beam(b, [foot, Y0, z], [up, high, z], 0.34, SKI);
    // (their tips curl over)
    beam(b, [up, high, z], [up - 0.2, high + 0.5, z], 0.3, SKI);
    box(
      b,
      foot - 0.02,
      foot + 0.42,
      Y0 + 2,
      Y0 + 2.9,
      z - 0.15,
      z + 0.15,
      DARK
    );
  }
  for (const z of [0.45, 0.85]) {
    const high = HEAD - 2.6;
    const lean = ((high - Y0) / (HEAD - 0.7 - Y0)) * (up - foot);
    limb(b, [foot, Y0, z], [foot + lean, high, z], 0.05, 0.06, STEEL);
    limb(
      b,
      [foot + lean, high, z],
      [foot + lean + 0.06, high + 0.55, z],
      0.11,
      0.1,
      DARK
    );
    turned(b, foot + 0.05, z, Y0 + 0.42, 0.24, Y0 + 0.48, 0.2, DARK);
  }
  beam(
    b,
    [W - 1.02, SILL - 0.35, -1.1],
    [W - 1.02, SILL - 0.35, 1.3],
    0.14,
    BRASS
  );
  // Your helmet and a flask on the other end of each bench
  const seat = Y0 + 2.49;
  for (const s of [-1, 1]) {
    const from = b.pos.length;
    const {position, normal, color} = skierHead().attributes;
    for (let i = 0; i < position.count; i++) {
      // (its neck and face left out: only what's above the ears)
      const t = i - (i % 3);
      const low = Math.min(...[0, 1, 2].map((k) => position.getY(t + k)));
      const front = Math.max(...[0, 1, 2].map((k) => position.getZ(t + k)));
      const shut = low < 0.3 || (front > 0.62 && low < 0.36);
      const k = shut ? 0 : 0.95;
      b.pos.push(
        1.9 + position.getX(i) * k,
        seat + (position.getY(i) - 0.3) * k,
        s * (L - 1.9) - s * position.getZ(i) * k
      );
      b.nrm.push(normal.getX(i), normal.getY(i), -s * normal.getZ(i));
      b.col.push(color.getX(i), color.getY(i), color.getZ(i));
    }
    // (turned to face in, so its corners go the other way round)
    if (s > 0) {
      for (const list of [b.pos, b.nrm, b.col]) {
        for (let i = from; i < list.length; i += 9) {
          for (let k = 0; k < 3; k++) {
            [list[i + 3 + k], list[i + 6 + k]] = [
              list[i + 6 + k],
              list[i + 3 + k],
            ];
          }
        }
      }
    }
    const z = s * (L - 1.5);
    turned(b, 0.98, z, seat, 0.19, seat + 0.8, 0.19, RED);
    turned(b, 0.98, z, seat + 0.8, 0.15, seat + 1.05, 0.13, STEEL);
  }
  // A map of the mountain, up on the boards across from the skis
  const wall = (y, d) => -(W - 0.45 + 0.3 * ((y - Y0) / (SILL - Y0))) + d;
  const on = (u, v, d) => [wall(Y0 + 1.7 + v, d), Y0 + 1.7 + v, 1.4 - u];
  const patch = (corners, d, hex) => {
    const [p, q, r, t] = corners.map(([u, v]) => on(u, v, d));
    b.quad(p, q, r, t ?? r, hex, [-40, Y0 + 2, 0]);
  };
  const sheet = (u0, u1, v0, v1) => [
    [u0, v0],
    [u1, v0],
    [u1, v1],
    [u0, v1],
  ];
  patch(sheet(0, 2.8, 0, 2.1), 0.06, TIMBER_DARK);
  patch(sheet(0.1, 2.7, 0.1, 2), 0.08, 0xa9cfe0);
  patch(
    [
      [0.1, 0.1],
      [2.7, 0.1],
      [1.7, 1.2],
      [0.6, 0.9],
    ],
    0.1,
    0x7f9fb8
  );
  patch(
    [
      [0.4, 0.1],
      [2.5, 0.1],
      [1.45, 1.85],
    ],
    0.12,
    CREAM
  );
  for (const [hex, line] of [
    [
      0x3f8f55,
      [
        [1.4, 1.65],
        [1.75, 1.25],
        [1.4, 0.9],
        [1.95, 0.5],
        [1.7, 0.18],
      ],
    ],
    [
      0x2f6fb0,
      [
        [1.4, 1.65],
        [1.2, 1.1],
        [1.3, 0.7],
        [1.0, 0.18],
      ],
    ],
    [
      RED,
      [
        [1.48, 1.7],
        [2.2, 0.18],
      ],
    ],
  ]) {
    for (let i = 1; i < line.length; i++) {
      beam(b, on(...line[i - 1], 0.14), on(...line[i], 0.14), 0.05, hex);
    }
  }
  // A brass rail along the side windows to hold on to
  for (const s of [-1, 1]) {
    const x = s * (W - 0.75);
    beam(b, [x, SILL + 0.75, -2.7], [x, SILL + 0.75, 2.7], 0.13, BRASS);
    for (const z of [-2.7, 2.7]) {
      beam(b, [x, SILL + 0.75, z], [x + s * 0.5, SILL + 0.2, z], 0.12, BRASS);
    }
  }
  shade(b);
  // The lamp in the middle of the ceiling
  const from = b.col.length;
  box(b, -0.42, 0.42, CEILING - 0.62, CEILING - 0.12, -0.42, 0.42, GLOW);
  for (let i = from; i < b.col.length; i++) b.col[i] *= 1.25;
  return b.geometry(false);
}

// Daylight comes in at the windows, so it's darker down by the floor, and
// under the benches
function shade(b) {
  const {FLOOR: Y0, SILL} = INSIDE;
  for (let i = 0; i < b.pos.length; i += 3) {
    const y = b.pos[i + 1];
    const up = b.nrm[i + 1];
    const high = Math.max(0, Math.min(1, (y - Y0) / (SILL - Y0)));
    let light = 0.56 + 0.3 * high + 0.14 * Math.max(0, up);
    if (up < -0.5) light = y > SILL ? 0.8 : 0.5;
    // (each side a little different, as if the sun came in at one)
    light *= 1 + 0.07 * b.nrm[i] + 0.05 * b.nrm[i + 2];
    for (let k = 0; k < 3; k++) b.col[i + k] *= Math.min(1.05, light);
  }
}
