// --- INSIDE A CABIN OF THE CABLE CAR: THE MODEL ---
// The cabin you ride back up in after skiing (lift-ride.js), drawn in place
// of that cabin's outside: a bench at either end, windows all round between
// timber posts, a lamp, and your skis in the corner. Measured as the cabin is
// (cable-models.js): its grip on the rope at the origin, +z its front.
import {Builder} from './rail-models.js';
import {box} from './ferry-models.js';
import {CABIN, beam} from './cable-models.js';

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
    const [c0, c1] = span(0.95, 2.8);
    for (const x of [-1.32, 1.32]) {
      box(b, x - 1.2, x + 1.2, Y0 + 2.15, Y0 + 2.42, c0, c1, CUSHION);
    }
    for (const x of [-2.3, 2.3]) {
      const [z0, z1] = span(1, 2.7);
      box(b, x - 0.13, x + 0.13, Y0, Y0 + 1.95, z0, z1, TIMBER_DARK);
    }
  }
  // Your skis and poles, leaning by the door
  for (const [x, hex, thick] of [
    [0, SKI, 0.34],
    [0.5, SKI, 0.34],
    [1.0, 0x2c3547, 0.12],
    [1.25, 0x2c3547, 0.12],
  ]) {
    const z = -0.65 + x;
    const top = thick > 0.2 ? HEAD - 0.6 : HEAD - 2.4;
    beam(b, [W - 1.3, Y0, z], [W - 0.75, top, z], thick, hex);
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
