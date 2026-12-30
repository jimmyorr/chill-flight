// --- INSIDE THE TRAIN: THE MODEL ---
// One of the steam train's carriages as seen from a seat in it, for the ride
// (train-ride.js), which draws it in place of that carriage's outside. A
// dining car: wide windows between timber posts, tied curtains, green velvet
// seats facing across little tables, and brass lamps. Measured as the
// carriage is: +z its front, y 0 the rails.
import {Builder} from './rail-models.js';
import {box} from './ferry-models.js';
import {beam} from './cable-models.js';

const TIMBER = 0x96603c;
const TIMBER_DARK = 0x6b4029;
const PANEL = 0xb5814f;
const CREAM = 0xf3e6c8;
const BRASS = 0xd8ab55;
const VELVET = 0x3f7762;
const VELVET_LIGHT = 0x528c74;
const CARPET = 0x9a4038;
const CARPET_EDGE = 0xb98a55;
const CURTAIN = 0xb8604c;
const CURTAIN_FOLD = 0xa34f40;
const CLOTH = 0xf6efe0;
const CUP = 0x7ba7b8;
const GLOW = 0xfff0c4;
const TEA = 0x9a5a2c;
const INK = 0x4a4642;
const CASES = [0x8a4b2d, 0x4d6a72, 0xc09a5c, 0x7c3b3f, 0x5d6b45];

/** The room: half its width and length, floor, sill, top of the windows,
 *  ceiling, and how far apart the windows are. */
export const ROOM = {
  W: 4.5,
  L: 25.6,
  FLOOR: 3.4,
  SILL: 7.1,
  TOP: 11,
  CEILING: 12.6,
  BAY: 8.53,
};

/** The rider's eye: this far from the aisle's middle and above the floor, in
 *  the seat's place along the carriage. */
export const RIDER = {x: 2.2, y: 5.75, z: 1.1};

// Something turned on a lathe: eight sides, from r0 at y0 to r1 at y1
export function turned(b, x, z, y0, r0, y1, r1, hex) {
  const at = (i, y, r) => {
    const a = (i * Math.PI) / 4;
    return [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
  };
  const inside = [x, (y0 + y1) / 2, z];
  for (let i = 0; i < 8; i++) {
    b.quad(
      at(i, y0, r0),
      at(i + 1, y0, r0),
      at(i + 1, y1, r1),
      at(i, y1, r1),
      hex,
      inside
    );
    // (its top: two corners each in the middle)
    const mid = [x, y1, z];
    b.quad(at(i, y1, r1), at(i + 1, y1, r1), mid, mid, hex, inside);
  }
}

// An upholstered pad: a face from corner o along u and v, puffed out by n with
// its edges rounded off
export function pad(b, o, u, v, n, hex, edge = 0.14) {
  const lens = [u, v].map((d) => Math.hypot(...d));
  const at = (s, t, h) => o.map((p, i) => p + u[i] * s + v[i] * t + n[i] * h);
  const [ds, dt] = lens.map((l) => edge / l);
  const low = [at(0, 0, 0), at(1, 0, 0), at(1, 1, 0), at(0, 1, 0)];
  const high = [
    at(ds, dt, 1),
    at(1 - ds, dt, 1),
    at(1 - ds, 1 - dt, 1),
    at(ds, 1 - dt, 1),
  ];
  const from = at(0.5, 0.5, -3);
  b.quad(...high, hex, from);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.quad(low[i], low[j], high[j], high[i], hex, at(0.5, 0.5, -0.2));
  }
}

// Something round between two points, r0 through at p and r1 at q
export function limb(b, p, q, r0, r1, hex, round = true) {
  const d = q.map((v, i) => v - p[i]);
  const l = Math.hypot(...d);
  const flat = Math.hypot(d[0], d[2]) || 1;
  // (across it, level, and across both)
  const u =
    Math.hypot(d[0], d[2]) > 0.01 ? [d[2] / flat, 0, -d[0] / flat] : [1, 0, 0];
  const w = [
    (d[1] * u[2] - d[2] * u[1]) / l,
    (d[2] * u[0] - d[0] * u[2]) / l,
    (d[0] * u[1] - d[1] * u[0]) / l,
  ];
  // (both ends rounded off, or just open)
  const ends = [
    [0, r0],
    [l, r1],
  ];
  if (round) {
    ends.unshift([-0.4 * r0, r0 * 0.45]);
    ends.push([l + 0.4 * r1, r1 * 0.45]);
  }
  const at = ([far, r], k) => {
    const a = (k / 6) * Math.PI * 2;
    return p.map(
      (v, i) =>
        v + (d[i] / l) * far + (u[i] * Math.cos(a) + w[i] * Math.sin(a)) * r
    );
  };
  const mid = p.map((v, i) => (v + q[i]) / 2);
  for (let e = 1; e < ends.length; e++) {
    const [f, g] = [ends[e - 1], ends[e]];
    for (let k = 0; k < 6; k++) {
      b.quad(at(f, k), at(f, k + 1), at(g, k + 1), at(g, k), hex, mid);
    }
  }
}

// The light in the room, painted on: it comes in at the windows, so what
// faces up or along is lighter than what faces down, and it's dimmer by the
// floor. Lamps keep their color.
function lit(g) {
  const {position: p, normal: n, color: c} = g.attributes;
  for (let i = 0; i < p.count; i++) {
    if (c.getX(i) > 0.99) continue;
    const up = n.getY(i);
    const face =
      up > 0.5 ? 1.04 : up < -0.3 ? 0.9 : 0.78 + 0.13 * Math.abs(n.getZ(i));
    const low = Math.min(1, Math.max(0, (p.getY(i) - ROOM.FLOOR) / 4));
    const k = face * (0.66 + 0.34 * low);
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  return g;
}

// Bags on the racks, left and right: where along, how long, high and deep, and
// which of CASES
const BAGS = {
  LEFT: [
    [-19, 2.2, 0.6, 0.85, 0],
    [-10.8, 1.7, 0.5, 0.8, 2],
    [6.2, 2.1, 0.58, 0.85, 1],
    [8.4, 1.2, 0.42, 0.75, 3],
    [18.5, 1.9, 0.55, 0.8, 4],
  ],
  RIGHT: [
    [-17, 1.9, 0.55, 0.85, 4],
    [-7.4, 2.2, 0.6, 0.85, 3],
    [-5.3, 1.2, 0.45, 0.8, 0],
    [10.5, 2, 0.58, 0.85, 2],
    [20, 1.7, 0.5, 0.8, 1],
  ],
};

// What else is on a table, a little different on each
export function laid(b, s, z, top, n, x = s * 2.75) {
  if (n % 2) {
    // A slice of cake on a plate
    turned(b, x, z - 0.55, top, 0.2, top + 0.04, 0.34, CREAM);
    box(
      b,
      x - 0.17,
      x + 0.17,
      top + 0.04,
      top + 0.16,
      z - 0.65,
      z - 0.45,
      0xd9a45f
    );
    box(
      b,
      x - 0.17,
      x + 0.17,
      top + 0.16,
      top + 0.21,
      z - 0.65,
      z - 0.45,
      CREAM
    );
    box(
      b,
      x - 0.17,
      x + 0.17,
      top + 0.21,
      top + 0.3,
      z - 0.65,
      z - 0.45,
      CURTAIN
    );
  } else {
    // A teapot
    turned(b, x, z - 0.55, top, 0.17, top + 0.16, 0.27, CUP);
    turned(b, x, z - 0.55, top + 0.16, 0.27, top + 0.36, 0.13, CUP);
    turned(b, x, z - 0.55, top + 0.36, 0.05, top + 0.43, 0.05, BRASS);
    beam(
      b,
      [x + 0.2, top + 0.14, z - 0.55],
      [x + 0.42, top + 0.34, z - 0.55],
      0.08,
      CUP
    );
    beam(
      b,
      [x - 0.24, top + 0.28, z - 0.55],
      [x - 0.4, top + 0.22, z - 0.55],
      0.06,
      CUP
    );
    beam(
      b,
      [x - 0.4, top + 0.24, z - 0.55],
      [x - 0.27, top + 0.09, z - 0.55],
      0.06,
      CUP
    );
  }
  // Two flowers in a bud vase by the window
  const [vx, vz] = [x + s * 0.95, z + 0.62];
  turned(b, vx, vz, top, 0.1, top + 0.26, 0.05, CREAM);
  for (const [dx, dz, high, hue] of [
    [0.07, 0.04, 0.55, CURTAIN],
    [-0.06, -0.05, 0.46, 0xe8b84f],
  ]) {
    beam(b, [vx, top + 0.24, vz], [vx + dx, top + high, vz + dz], 0.03, VELVET);
    turned(
      b,
      vx + dx,
      vz + dz,
      top + high - 0.04,
      0.05,
      top + high + 0.06,
      0.1,
      hue
    );
  }
}

export function carriageRoom() {
  const b = new Builder();
  const {W, L, FLOOR, SILL, TOP, CEILING, BAY} = ROOM;
  // Carpet, with a border
  box(b, -W, W, FLOOR - 0.4, FLOOR, -L, L, CARPET_EDGE);
  box(b, -1.1, 1.1, FLOOR, FLOOR + 0.04, -L, L, CARPET);
  for (const x of [-0.98, 0.98]) {
    box(b, x - 0.05, x + 0.05, FLOOR, FLOOR + 0.07, -L, L, CARPET_EDGE);
  }
  for (let z = -L + 1.2; z < L; z += 1.8) {
    const y = FLOOR + 0.07;
    const diamond = (r, up, hex) =>
      b.quad(
        [-r * 0.7, y + up, z],
        [0, y + up, z - r],
        [r * 0.7, y + up, z],
        [0, y + up, z + r],
        hex,
        [0, 0, z]
      );
    diamond(0.8, 0, CARPET_EDGE);
    diamond(0.5, 0.03, VELVET);
  }
  // The ceiling, rounded down to the walls
  const arch = [
    [W, TOP + 0.5],
    [W - 0.7, TOP + 1.25],
    [W - 2.2, CEILING],
    [0, CEILING + 0.25],
  ];
  for (const s of [-1, 1]) {
    for (let i = 0; i < arch.length - 1; i++) {
      const [x0, y0] = arch[i];
      const [x1, y1] = arch[i + 1];
      b.quad(
        [s * x0, y0, -L],
        [s * x0, y0, L],
        [s * x1, y1, L],
        [s * x1, y1, -L],
        CREAM,
        [0, 8, 0],
        true
      );
    }
    // Ribs across it over the posts, and a molding along
    for (let k = -2; k <= 2; k++) {
      for (let i = 0; i < arch.length - 1; i++) {
        const [p, q] = [arch[i], arch[i + 1]];
        const z = k * BAY;
        beam(b, [s * p[0], p[1], z], [s * q[0], q[1], z], 0.36, TIMBER);
      }
    }
    beam(
      b,
      [s * (W - 2.2), CEILING, -L],
      [s * (W - 2.2), CEILING, L],
      0.2,
      BRASS
    );
    // The luggage rack over the windows, and what's been put up there
    const rack = TOP + 0.42;
    for (const [d, thick] of [
      [0.62, 0.07],
      [0.88, 0.07],
      [1.14, 0.07],
      [1.42, 0.13],
    ]) {
      const x = s * (W - d);
      beam(b, [x, rack, 1 - L], [x, rack, L - 1], thick, BRASS);
    }
    for (let k = -5; k <= 5; k++) {
      const z = (k * BAY) / 2;
      beam(
        b,
        [s * (W - 0.4), rack - 0.1, z],
        [s * (W - 1.42), rack - 0.06, z],
        0.1,
        BRASS
      );
    }
    for (const [at, long, high, deep, hue] of s > 0 ? BAGS.LEFT : BAGS.RIGHT) {
      const [x0, x1] = [s * (W - 0.55), s * (W - 0.55 - deep)].sort(
        (p, q) => p - q
      );
      const y = rack + 0.05;
      box(b, x0, x1, y, y + high, at - long / 2, at + long / 2, CASES[hue]);
      for (const e of [-1, 1]) {
        const z = at + e * long * 0.3;
        box(
          b,
          x0 - 0.03,
          x1 + 0.03,
          y - 0.02,
          y + high + 0.03,
          z - 0.07,
          z + 0.07,
          hue ? TIMBER_DARK : CREAM
        );
      }
      const front = s * (W - 0.55 - deep);
      beam(
        b,
        [front - s * 0.06, y + high * 0.62, at - 0.2],
        [front - s * 0.06, y + high * 0.62, at + 0.2],
        0.09,
        BRASS
      );
    }
    const wall = (y0, y1, t, z0, z1, hex) =>
      box(b, s > 0 ? W - t : -W, s > 0 ? W : -W + t, y0, y1, z0, z1, hex);
    // Panelling under the windows, the sill, and a beam over them
    wall(FLOOR, SILL, 0.25, -L, L, PANEL);
    wall(FLOOR, FLOOR + 0.6, 0.4, -L, L, TIMBER_DARK);
    wall(SILL - 0.2, SILL + 0.1, 0.75, -L, L, TIMBER);
    wall(TOP, TOP + 0.6, 0.45, -L, L, TIMBER);
    wall(TOP + 0.6, TOP + 0.75, 0.6, -L, L, BRASS);
    for (let k = -3; k <= 3; k++) {
      const z = k * BAY;
      // The posts between the windows
      const half = Math.abs(k) === 3 ? 1.1 : 0.62;
      wall(SILL, TOP, 0.4, z - half, z + half, TIMBER);
      wall(SILL + 0.1, TOP, 0.5, z - half * 0.45, z + half * 0.45, TIMBER_DARK);
      // Curtains, drawn back and tied
      for (const e of [-1, 1]) {
        const edge = z + e * half;
        if (Math.abs(edge) > L - 1) continue;
        const folds = 4;
        for (let j = 0; j < folds; j++) {
          const a = (w, t) => edge + e * (w * (t / folds));
          const x = s * (W - 0.3 - (j % 2) * 0.12);
          const x2 = s * (W - 0.3 - ((j + 1) % 2) * 0.12);
          for (const [y0, w0, y1, w1] of [
            [TOP - 0.05, 1.15, SILL + 1.5, 0.42],
            [SILL + 1.5, 0.42, SILL + 0.12, 0.62],
          ]) {
            for (const toward of [false, true]) {
              b.quad(
                [x, y0, a(w0, j)],
                [x2, y0, a(w0, j + 1)],
                [x2, y1, a(w1, j + 1)],
                [x, y1, a(w1, j)],
                j % 2 ? CURTAIN : CURTAIN_FOLD,
                [s * 40, 8, edge],
                toward
              );
            }
          }
        }
        box(
          b,
          s * (W - 0.42) - 0.16,
          s * (W - 0.42) + 0.16,
          SILL + 1.42,
          SILL + 1.6,
          Math.min(edge, edge + e * 0.47),
          Math.max(edge, edge + e * 0.47),
          BRASS
        );
      }
      // A lamp on each post
      if (Math.abs(k) < 3) {
        const x = s * (W - 0.95);
        beam(b, [s * (W - 0.4), 9, z], [x, 9.1, z], 0.12, BRASS);
        turned(b, x, z, 8.9, 0.1, 9.3, 0.2, BRASS);
        turned(b, x, z, 9.3, 0.46, 10.05, 0.24, GLOW);
      }
    }
    // The seats back to back at the posts, and a table under each window
    const seat = (x0, x1, y0, y1, z0, z1, hex) =>
      box(
        b,
        Math.min(s * x0, s * x1),
        Math.max(s * x0, s * x1),
        y0,
        y1,
        z0,
        z1,
        hex
      );
    for (let k = -2; k <= 2; k++) {
      const z = k * BAY;
      seat(1.35, 4.1, FLOOR + 2.3, FLOOR + 4.7, z - 0.32, z + 0.32, VELVET);
      seat(1.35, 4.1, FLOOR + 4.7, FLOOR + 4.95, z - 0.4, z + 0.4, TIMBER);
      // (a cloth over it for your head)
      seat(2.1, 3.35, FLOOR + 3.95, FLOOR + 5, z - 0.52, z + 0.52, CLOTH);
      seat(
        1.2,
        1.4,
        FLOOR + 0.4,
        FLOOR + 4.98,
        z - 0.43,
        z + 0.43,
        TIMBER_DARK
      );
      for (const e of [-1, 1]) {
        const z0 = Math.min(z + e * 0.3, z + e * 2.1);
        const z1 = Math.max(z + e * 0.3, z + e * 2.1);
        seat(1.35, 4.1, FLOOR + 1.6, FLOOR + 2.1, z0, z1, VELVET);
        // Buttoned pads up the back and on the seat
        for (let i = 0; i < 4; i++) {
          const x = s * (1.42 + i * 0.665);
          pad(
            b,
            [x, FLOOR + 2.25, z + e * 0.32],
            [s * 0.655, 0, 0],
            [0, 2.42, 0],
            [0, 0, e * 0.16],
            i % 2 ? VELVET : VELVET_LIGHT
          );
        }
        for (const x of [1.4, 2.76]) {
          pad(
            b,
            [s * x, FLOOR + 2.1, z + e * 0.34],
            [s * 1.32, 0, 0],
            [0, 0, e * 1.78],
            [0, 0.2, 0],
            VELVET_LIGHT,
            0.2
          );
        }
        // An arm by the aisle
        const [a0, a1] = [z + e * 0.4, z + e * 1.95].sort((p, q) => p - q);
        seat(1.13, 1.47, FLOOR + 3.3, FLOOR + 3.48, a0, a1, TIMBER);
        const post = z + e * 1.78;
        seat(
          1.2,
          1.4,
          FLOOR + 0.4,
          FLOOR + 3.3,
          post - 0.11,
          post + 0.11,
          TIMBER_DARK
        );
        seat(1.35, 4.1, FLOOR, FLOOR + 1.6, z0, z1 - 0.1, TIMBER_DARK);
      }
    }
    for (let k = -2; k < 2; k++) {
      const z = (k + 0.5) * BAY;
      seat(2.2, 4.2, FLOOR + 3.0, FLOOR + 3.16, z - 1.25, z + 1.25, CLOTH);
      seat(2.15, 4.2, FLOOR + 2.7, FLOOR + 3.0, z - 1.3, z + 1.3, CLOTH);
      turned(b, s * 3.15, z, FLOOR, 0.5, FLOOR + 0.2, 0.15, BRASS);
      turned(b, s * 3.15, z, FLOOR + 0.2, 0.13, FLOOR + 2.7, 0.13, BRASS);
      // Tea for one: a cup on its saucer, and a little lamp by the window
      const top = FLOOR + 3.16;
      turned(b, s * 2.8, z + 0.5, top, 0.2, top + 0.05, 0.3, CREAM);
      turned(b, s * 2.8, z + 0.5, top + 0.05, 0.11, top + 0.28, 0.17, CUP);
      turned(b, s * 2.8, z + 0.5, top + 0.28, 0.13, top + 0.285, 0.13, TEA);
      box(
        b,
        s * 2.8 - 0.03,
        s * 2.8 + 0.03,
        top + 0.12,
        top + 0.23,
        z + 0.65,
        z + 0.76,
        CUP
      );
      laid(b, s, z, top, k + (s > 0 ? 2 : 4));
      turned(b, s * 3.75, z, top, 0.2, top + 0.08, 0.16, BRASS);
      turned(b, s * 3.75, z, top + 0.08, 0.05, top + 0.45, 0.05, BRASS);
      turned(b, s * 3.75, z, top + 0.42, 0.33, top + 0.8, 0.17, GLOW);
    }
  }
  // Round lamps down the middle of the ceiling
  for (let k = -2; k < 3; k++) {
    const [z, y] = [(k - 0.5) * BAY + (k > 0 ? BAY : 0), CEILING + 0.2];
    if (k === 0) continue;
    turned(b, 0, z, y - 0.18, 0.42, y, 0.5, BRASS);
    turned(b, 0, z, y - 0.55, 0.2, y - 0.18, 0.36, GLOW);
  }
  // The ends, with a door in each
  for (const s of [-1, 1]) {
    const wall = (x0, x1, y0, y1, t, hex) =>
      box(b, x0, x1, y0, y1, s > 0 ? L - t : -L, s > 0 ? L : -L + t, hex);
    wall(-W, W, FLOOR, CEILING + 0.3, 0.2, PANEL);
    wall(-1.5, 1.5, FLOOR, 11.3, 0.35, TIMBER_DARK);
    wall(-1.2, 1.2, FLOOR + 0.3, 11, 0.45, TIMBER);
    wall(-0.8, 0.8, 7.6, 10.3, 0.5, 0x7fa6c4);
    wall(-0.05, 0.05, 7.6, 10.3, 0.55, TIMBER_DARK);
    wall(-0.8, 0.8, 9.3, 9.4, 0.54, TIMBER_DARK);
    wall(0.85, 1.05, 7, 7.3, 0.7, BRASS);
    // A picture either side of it: hills, and the sea with a sail
    for (const [x, sky, land] of [
      [-2.95, 0xbfd8dc, 0x7f9f6a],
      [2.95, 0xf0d9b0, 0x5f97a8],
    ]) {
      wall(x - 1.0, x + 1.0, 8, 9.9, 0.3, BRASS);
      wall(x - 0.86, x + 0.86, 8.7, 9.76, 0.34, sky);
      wall(x - 0.86, x + 0.86, 8.14, 8.8, 0.37, land);
      wall(x + 0.1, x + 0.5, 8.7, 9.3, 0.4, CREAM);
    }
    // And a clock over it
    const face = (r, t, hex) => {
      const n = 14;
      const z = s * (L - t);
      const rim = (i, d) => [
        Math.sin((i / n) * Math.PI * 2) * r,
        11.95 + Math.cos((i / n) * Math.PI * 2) * r,
        z + s * d,
      ];
      for (let i = 0; i < n; i++) {
        b.quad(rim(i, 0), rim(i + 1, 0), [0, 11.95, z], [0, 11.95, z], hex, [
          0,
          11.95,
          z + s,
        ]);
        b.quad(rim(i, 0), rim(i + 1, 0), rim(i + 1, 0.3), rim(i, 0.3), hex, [
          0,
          11.95,
          z,
        ]);
      }
    };
    face(0.55, 0.42, BRASS);
    face(0.45, 0.46, CLOTH);
    const hands = s * (L - 0.5);
    beam(b, [0, 11.95, hands], [0.2, 12.12, hands], 0.06, INK);
    beam(b, [0, 11.95, hands], [-0.05, 12.32, hands], 0.05, INK);
  }
  return lit(b.geometry(false));
}
