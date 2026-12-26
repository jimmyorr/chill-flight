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

export function carriageRoom() {
  const b = new Builder();
  const {W, L, FLOOR, SILL, TOP, CEILING, BAY} = ROOM;
  // Carpet, with a border
  box(b, -W, W, FLOOR - 0.4, FLOOR, -L, L, CARPET_EDGE);
  box(b, -1.1, 1.1, FLOOR, FLOOR + 0.04, -L, L, CARPET);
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
        seat(1.35, 4.1, FLOOR + 1.6, FLOOR + 2.2, z0, z1, VELVET_LIGHT);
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
      turned(b, s * 3.75, z, top, 0.2, top + 0.08, 0.16, BRASS);
      turned(b, s * 3.75, z, top + 0.08, 0.05, top + 0.45, 0.05, BRASS);
      turned(b, s * 3.75, z, top + 0.42, 0.33, top + 0.8, 0.17, GLOW);
    }
  }
  // The ends, with a door in each
  for (const s of [-1, 1]) {
    const wall = (x0, x1, y0, y1, t, hex) =>
      box(b, x0, x1, y0, y1, s > 0 ? L - t : -L, s > 0 ? L : -L + t, hex);
    wall(-W, W, FLOOR, CEILING + 0.3, 0.2, PANEL);
    wall(-1.5, 1.5, FLOOR, 11.3, 0.35, TIMBER_DARK);
    wall(-1.2, 1.2, FLOOR + 0.3, 11, 0.45, TIMBER);
    wall(-0.8, 0.8, 7.6, 10.3, 0.5, 0x7fa6c4);
    wall(0.85, 1.05, 7, 7.3, 0.7, BRASS);
  }
  return lit(b.geometry(false));
}
