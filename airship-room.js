// --- ABOARD THE AIRSHIP: THE MODEL ---
// The gondola from inside, for the ride (airship-ride.js): a lounge of wicker
// chairs under brass lamps, and up a step the bridge, with its wheel and
// dials and glass on three sides. It takes the place of the airship's own
// gondola (airship-models.js), which is left out meanwhile, and is measured as
// the ship is: the middle of the hull at the origin, +z its front.
import {Builder} from './rail-models.js';
import {box} from './ferry-models.js';
import {beam} from './cable-models.js';
import {turned} from './ride-models.js';

const WOOD = 0x96603c;
const WOOD_DARK = 0x6b4029;
const BOARDS = [0xa9744a, 0x9f6b42, 0xb27d52];
const PANEL = 0x3b7f86;
const PANEL_DARK = 0x2d656c;
const CREAM = 0xf3e8cf;
const BRASS = 0xd8ab55;
const RED = 0xb04a3a;
const WICKER = 0xc9995c;
const WICKER_DARK = 0xa87a44;
const CUSHION = 0xe9d9b4;
const CLOTH = 0xf6efe0;
const LEAF = [0x4d8a4e, 0x3f7743, 0x5f9b57];
const GLOW = 0xfff0c4;
const SILVER = 0xe8dcc2; // (the hull)

/** The two rooms: half their widths, where along the ship they are, floors,
 *  sills and tops of the windows, and ceilings. */
export const GONDOLA = {
  LOUNGE: {W: 8.2, Z0: 6, Z1: 48, FLOOR: -43.8, SILL: -40.9, TOP: -35.2},
  BRIDGE: {W: 6.1, Z0: 48, Z1: 61.6, FLOOR: -42.8, SILL: -40.4, TOP: -33.9},
  CEILING: {LOUNGE: -33.4, BRIDGE: -32.4},
  BAY: 7,
};

/** Where your eyes are, and which way you look first (0 is ahead, + to the
 *  left): on the bridge, then at a window on the left and on the right. */
export const GONDOLA_SEATS = [
  {x: -1.7, y: -36.7, z: 51.2, yaw: 0.04, pitch: -0.12},
  {x: 5.1, y: -37.9, z: 27.4, yaw: 1.2, pitch: -0.14},
  {x: -5.1, y: -37.9, z: 27.4, yaw: -1.2, pitch: -0.14},
];

export function gondolaRoom() {
  const b = new Builder();
  const {LOUNGE, BRIDGE, CEILING, BAY} = GONDOLA;
  // Floors of long boards, and a runner down the middle
  for (const [room, wide] of [
    [LOUNGE, 1.17],
    [BRIDGE, 1.22],
  ]) {
    const n = Math.round((room.W * 2) / wide);
    const w = (room.W * 2) / n;
    for (let i = 0; i < n; i++) {
      const x = -room.W + i * w;
      box(
        b,
        x,
        x + w,
        room.FLOOR - 0.15,
        room.FLOOR,
        room.Z0,
        room.Z1,
        BOARDS[(i * 5) % 3]
      );
    }
  }
  const step = BRIDGE.FLOOR;
  box(b, -6.1, 6.1, LOUNGE.FLOOR, step - 0.05, 47.6, 48.1, WOOD_DARK, WOOD);
  const rug = LOUNGE.FLOOR + 0.04;
  box(b, -1.9, 1.9, LOUNGE.FLOOR, rug, 8, 46.6, BRASS);
  box(b, -1.6, 1.6, LOUNGE.FLOOR, rug + 0.03, 8.3, 46.3, RED);

  // The walls: panels below, posts between the windows, a beam over them
  for (const s of [-1, 1]) {
    for (const [room, high] of [
      [LOUNGE, CEILING.LOUNGE],
      [BRIDGE, CEILING.BRIDGE],
    ]) {
      const {W, FLOOR, SILL, TOP} = room;
      // (they end inside the wall between the rooms, not flush with it, or the
      // two would flicker: scripts/coplanar.js)
      const Z0 = room === BRIDGE ? room.Z0 - 0.1 : room.Z0;
      const Z1 = room === LOUNGE ? room.Z1 - 0.15 : room.Z1;
      const wall = (y0, y1, t, z0, z1, hex) =>
        box(b, s > 0 ? W - t : -W, s > 0 ? W : -W + t, y0, y1, z0, z1, hex);
      wall(FLOOR, SILL, 0.2, Z0, Z1, PANEL);
      wall(FLOOR, FLOOR + 0.5, 0.34, Z0, Z1, WOOD_DARK);
      wall(SILL - 0.16, SILL + 0.08, 0.62, Z0, Z1, WOOD);
      wall(TOP, high, 0.2, Z0, Z1, CREAM);
      wall(TOP - 0.1, TOP + 0.34, 0.4, Z0, Z1, WOOD);
      const bays = Math.round((Z1 - Z0) / BAY);
      for (let i = 0; i <= bays; i++) {
        const z = Z0 + ((Z1 - Z0) * i) / bays;
        const half = i === 0 || i === bays ? 0.5 : 0.24;
        const z0 = Math.max(Z0, z - half);
        const z1 = Math.min(Z1, z + half);
        wall(SILL, TOP, 0.3, z0, z1, WOOD);
        wall(FLOOR + 0.5, SILL - 0.16, 0.28, z0, z1, PANEL_DARK);
        // A brass rail along the glass, on little brackets
        if (i > 0) continue;
        const x = s * (W - 0.55);
        beam(b, [x, SILL + 0.85, Z0], [x, SILL + 0.85, Z1], 0.1, BRASS);
      }
    }
  }

  // Ceilings, with ribs across
  box(b, -8.2, 8.2, CEILING.LOUNGE, CEILING.LOUNGE + 0.2, 6, 48, CREAM);
  box(b, -6.1, 6.1, CEILING.BRIDGE, CEILING.BRIDGE + 0.2, 48, 61.6, CREAM);
  for (let z = 13; z < 48; z += 7) {
    const y = CEILING.LOUNGE;
    box(b, -8.2, 8.2, y - 0.22, y, z - 0.2, z + 0.2, WOOD);
  }

  // The hull outside, over the windows
  for (const s of [-1, 1]) {
    for (const [w, y, z0, z1] of [
      [8.2, -34.2, 5, 48],
      [6.1, -33.4, 48, 62],
    ]) {
      b.quad(
        [s * w, y, z0],
        [s * w, y, z1],
        [s * 17, y + 1.4, z1],
        [s * 17, y + 1.4, z0],
        SILVER,
        [0, 0, 30]
      );
    }
  }

  // (it steps up from the lounge to the bridge: the step overlaps both, as
  // specks of sky would show through where edges only meet)
  for (const s of [-1, 1]) {
    b.quad(
      [s * 6.1, -34.75, 47.9],
      [s * 17.1, -32.95, 47.9],
      [s * 17.1, -31.8, 47.9],
      [s * 6.1, -33.2, 47.9],
      SILVER,
      [0, 0, 30]
    );
  }

  // Between lounge and bridge: open in the middle, wood round it
  const {Z0: door} = BRIDGE;
  for (const s of [-1, 1]) {
    const [x0, x1] = [s * 4.4, s * 8.2].sort((p, q) => p - q);
    box(b, x0, x1, LOUNGE.FLOOR, CEILING.LOUNGE, door - 0.3, door, CREAM);
    box(
      b,
      Math.min(s * 4.1, s * 4.5),
      Math.max(s * 4.1, s * 4.5),
      LOUNGE.FLOOR,
      CEILING.LOUNGE,
      door - 0.45,
      door + 0.1,
      WOOD
    );
  }
  box(b, -4.42, 4.42, -34, -33.2, door - 0.48, door + 0.13, WOOD);
  box(b, -6.1, 6.1, -33.35, CEILING.BRIDGE, door - 0.1, door + 0.05, CREAM);

  // The back of the lounge: a door, and a map of the tour on the wall
  const back = LOUNGE.Z0;
  box(b, -8.2, 8.2, LOUNGE.FLOOR, CEILING.LOUNGE, back - 0.2, back, CREAM);
  box(b, -8.2, 8.2, LOUNGE.FLOOR, LOUNGE.SILL, back, back + 0.15, PANEL);
  box(b, -1.7, 1.7, LOUNGE.FLOOR, -35.4, back, back + 0.3, WOOD_DARK);
  box(b, -1.4, 1.4, LOUNGE.FLOOR + 0.2, -35.7, back, back + 0.4, WOOD);
  turned(b, 1, back + 0.5, -39.8, 0.14, -39.5, 0.14, BRASS);
  box(b, 3, 7, -39.6, -36.2, back, back + 0.2, BRASS);
  box(b, 3.2, 6.8, -39.4, -36.4, back, back + 0.24, 0x7fb0c4);
  box(b, 3.8, 5.9, -39, -37.2, back, back + 0.28, 0x9dbb74);
  box(b, 4.6, 6.4, -38.2, -36.7, back, back + 0.32, 0xd9c58c);

  // The front of the bridge: glass from the console up, three panes wide
  const {W, Z1, SILL, TOP, FLOOR} = BRIDGE;
  box(b, -W, W, FLOOR, SILL, Z1 - 0.2, Z1, PANEL);
  box(b, -W, W, TOP + 0.05, CEILING.BRIDGE, Z1 - 0.2, Z1, CREAM);
  box(b, -W, W, TOP - 0.1, TOP + 0.34, Z1 - 0.4, Z1, WOOD);
  for (const x of [-2.1, 2.1]) {
    box(b, x - 0.16, x + 0.16, SILL, TOP, Z1 - 0.3, Z1, WOOD);
  }
  for (const s of [-1, 1]) {
    const [x0, x1] = [s * (W - 0.5), s * W].sort((p, q) => p - q);
    box(b, x0, x1, SILL, TOP, Z1 - 0.5, Z1, WOOD);
  }
  // The console under it: dials, levers, and a compass on its post
  box(b, -5.2, 5.2, FLOOR, -40.5, Z1 - 2.1, Z1 - 0.2, WOOD_DARK);
  box(b, -5.4, 5.4, -40.5, -40.25, Z1 - 2.3, Z1 - 0.2, WOOD);
  for (const [x, r, face] of [
    [-4.3, 0.5, CLOTH],
    [-2.9, 0.62, GLOW],
    [-1.4, 0.5, CLOTH],
    [4.5, 0.5, CLOTH],
  ]) {
    const z = Z1 - 1.3;
    turned(b, x, z, -40.25, r, -40.02, r * 0.94, BRASS);
    turned(b, x, z, -40.02, r * 0.78, -39.99, r * 0.78, face);
    beam(b, [x, -39.97, z], [x + r * 0.5, -39.97, z + r * 0.4], 0.07, RED);
  }
  for (const [x, lean] of [
    [-0.2, 0.35],
    [0.35, -0.15],
  ]) {
    beam(b, [x, -40.3, Z1 - 1.5], [x, -39.1, Z1 - 1.5 + lean], 0.12, BRASS);
    turned(b, x, Z1 - 1.5 + lean, -39.2, 0.2, -38.85, 0.2, RED);
  }
  // The wheel, on its stand, a little to the left
  const [wx, wy, wz] = [2.5, -39.2, 57.2];
  turned(b, wx, wz + 0.5, FLOOR, 0.75, FLOOR + 0.3, 0.45, WOOD_DARK);
  turned(b, wx, wz + 0.5, FLOOR + 0.3, 0.3, wy + 0.35, 0.24, WOOD);
  beam(b, [wx, wy, wz + 0.6], [wx, wy, wz - 0.25], 0.3, BRASS);
  box(b, wx - 0.2, wx + 0.2, wy - 0.2, wy + 0.2, wz - 0.32, wz - 0.24, BRASS);
  const spokes = 8;
  const rim = (k, r) => {
    const a = ((k + 0.5) / spokes) * Math.PI * 2;
    return [wx + Math.sin(a) * r, wy + Math.cos(a) * r, wz];
  };
  for (let k = 0; k < spokes; k++) {
    beam(b, rim(k, 1.45), rim(k + 1, 1.45), 0.2, WOOD);
    beam(b, rim(k, 1.32), rim(k + 1, 1.32), 0.1, BRASS);
    beam(b, [wx, wy, wz], rim(k, 2), 0.13, k ? WOOD : BRASS);
  }

  // The lounge: chairs facing across little tables by the windows, a lamp on
  // each table, a fern in each corner
  for (const s of [-1, 1]) {
    for (const z of [16, 30.5]) {
      const y = LOUNGE.FLOOR;
      const x = s * 6.1;
      turned(b, x, z, y, 0.8, y + 0.15, 0.2, BRASS);
      turned(b, x, z, y + 0.15, 0.14, y + 2.75, 0.14, BRASS);
      turned(b, x, z, y + 2.75, 1.5, y + 2.92, 1.55, WOOD);
      turned(b, x, z, y + 2.92, 1.38, y + 2.95, 1.38, CLOTH);
      const top = y + 2.95;
      // (none on the tables you sit at: it would hang in the view)
      if (z < 20) {
        turned(b, x + s * 0.8, z, top, 0.24, top + 0.1, 0.18, BRASS);
        turned(b, x + s * 0.8, z, top + 0.1, 0.06, top + 0.55, 0.06, BRASS);
        turned(b, x + s * 0.8, z, top + 0.5, 0.4, top + 0.95, 0.2, GLOW);
      }
      turned(b, x - s * 0.4, z + 0.5, top, 0.2, top + 0.05, 0.32, CREAM);
      turned(b, x - s * 0.4, z + 0.5, top + 0.05, 0.12, top + 0.3, 0.18, PANEL);
      for (const e of [-1, 1]) chair(b, s * 5.7, z + e * 3.6, -e, y);
    }
    fern(b, s * 7, 7.6, LOUNGE.FLOOR);
    fern(b, s * 6.9, 46, LOUNGE.FLOOR);
  }
  light(b);

  // Lamps along the ceiling (they keep their color)
  for (const [x, y, z] of [
    [0, CEILING.LOUNGE, 16.5],
    [0, CEILING.LOUNGE, 27],
    [0, CEILING.LOUNGE, 37.5],
    [0, CEILING.BRIDGE, 55.5],
  ]) {
    turned(b, x, z, y - 0.5, 0.1, y, 0.35, BRASS);
    turned(b, x, z, y - 0.62, 0.62, y - 0.48, 0.66, BRASS);
    turned(b, x, z, y - 1.15, 0.24, y - 0.62, 0.56, GLOW);
  }
  return b.geometry(false);
}

// A round-backed wicker chair at (x, z), facing `way` along the ship
function chair(b, x, z, way, y) {
  const deep = (d0, d1) => [z + way * d0, z + way * d1].sort((p, q) => p - q);
  const part = (x0, x1, y0, y1, d0, d1, hex) => {
    const [z0, z1] = deep(d0, d1);
    box(b, x + x0, x + x1, y + y0, y + y1, z0, z1, hex);
  };
  part(-1.45, 1.45, 0.25, 1.5, -1.2, 1.3, WICKER_DARK);
  part(-1.2, 1.2, 1.5, 1.95, -1, 1.3, CUSHION);
  // Its back in slats round a curve, and arms
  const slats = 9;
  for (let i = 0; i < slats; i++) {
    const at = (k) => {
      const a = ((k / slats) * 1.24 - 0.62) * Math.PI;
      return [x + Math.sin(a) * 1.55, z - way * (Math.cos(a) * 1.35 - 0.1)];
    };
    const [p, q] = [at(i + 0.04), at(i + 0.96)];
    const high = 3.3 + 1.1 * Math.cos(((i + 0.5) / slats - 0.5) * 2.4);
    for (const toward of [false, true]) {
      b.quad(
        [p[0], y + 1.2, p[1]],
        [q[0], y + 1.2, q[1]],
        [q[0], y + high, q[1]],
        [p[0], y + high, p[1]],
        i % 2 ? WICKER : WICKER_DARK,
        [x, y + 2, z],
        toward
      );
    }
    beam(b, [p[0], y + high, p[1]], [q[0], y + high, q[1]], 0.16, WICKER);
  }
}

// Fronds over a brass pot
function fern(b, x, z, y) {
  turned(b, x, z, y, 0.55, y + 1.3, 0.8, BRASS);
  const fronds = 11;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + (i % 2) * 0.2;
    const far = 1.1 + ((i * 7) % 5) * 0.12;
    const high = 1.5 + ((i * 3) % 4) * 0.35;
    const at = (t, w) => [
      x + Math.sin(a) * far * t + Math.cos(a) * w,
      y + 1.25 + high * Math.sin(t * 2.3),
      z + Math.cos(a) * far * t - Math.sin(a) * w,
    ];
    for (const [t0, w0, t1, w1] of [
      [0, 0.04, 0.55, 0.2],
      [0.55, 0.2, 1, 0.02],
    ]) {
      for (const toward of [false, true]) {
        b.quad(
          at(t0, -w0),
          at(t0, w0),
          at(t1, w1),
          at(t1, -w1),
          LEAF[i % 3],
          [x, y, z],
          toward
        );
      }
    }
  }
}

// The light, painted on: it comes in at the windows, so it's dimmer by the
// floor and in the middle of the lounge, and on what faces down
function light(b) {
  for (let i = 0; i < b.pos.length; i += 3) {
    if (b.col[i] > 0.99) continue; // (lamps)
    const [x, y, z] = [b.pos[i], b.pos[i + 1], b.pos[i + 2]];
    const up = b.nrm[i + 1];
    const face =
      up > 0.5 ? 1.05 : up < -0.3 ? 0.94 : 0.8 + 0.12 * Math.abs(b.nrm[i + 2]);
    const floor = z > 48 ? GONDOLA.BRIDGE.FLOOR : GONDOLA.LOUNGE.FLOOR;
    const low = Math.min(1, Math.max(0, (y - floor) / 4));
    const out = z > 48 ? 1 : 0.86 + 0.14 * Math.min(1, Math.abs(x) / 8);
    const k = face * (0.68 + 0.32 * low) * out;
    for (let c = 0; c < 3; c++) b.col[i + c] *= k;
  }
}
