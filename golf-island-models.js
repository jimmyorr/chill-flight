// --- THE GOLF ISLAND: WHAT'S BUILT ON IT ---
// The clubhouse by the harbor with its pier, the grass landing strip and the
// footbridge to hole 5's green, in one model. golf-island.js says where.
// Measured from the clubhouse's floor ({x, y, z} of clubhousePlace), east +x.
import {Builder} from './rail-models.js';
import {box as corners} from './ferry-models.js';
import {
  BRIDGE,
  CLUBHOUSE,
  PIER,
  STRIP,
  islandHeight,
  toWorld,
} from './golf-island.js';

const WALL = 0xf3ead2;
const TRIM = 0xfdfaf0;
const ROOF = [0xc4513b, 0xb94833];
const STONE = 0xb9ad98;
const GLASS = 0x35566b;
const DOOR = 0x2f6a5a;
const WOOD = [0xa67c52, 0x9a7249, 0xb0865b];
const POST = 0x77573a;
const GRASS = [0x8cb95a, 0x82ae53];
const WEAR = [0xc7b483, 0xbfab7a];
const CHALK = 0xf7f4ea;
const WATER = 40;

// By its middle and half its size each way
const box = (b, x, y, z, w, h, d, hex) =>
  corners(b, x - w, x + w, y - h, y + h, z - d, z + d, hex);

/** Where the clubhouse stands. */
export function clubhousePlace() {
  const {x, z} = toWorld(CLUBHOUSE.x, CLUBHOUSE.y);
  return {x, y: islandHeight(x, z), z};
}

/** The clubhouse alone: long, low and white under a hipped red roof, with a
 *  porch all along the side that looks at the last green (-z). */
export function clubhouseModel() {
  const b = new Builder();
  const [W, D, H] = [46, 24, 15]; // Half its length and depth, and its walls
  box(b, 0, -3, 0, W + 4, 4, D + 14, STONE);
  box(b, 0, 1 + H / 2, 4, W, H / 2, D - 4, WALL);
  // The roof, over the porch as well
  const E = 5;
  const [low, high] = [H + 1, H + 17];
  const eaves = [
    [-W - E, low, -D - 9],
    [W + E, low, -D - 9],
    [W + E, low, D + E],
    [-W - E, low, D + E],
  ];
  const ridge = [
    [-W + 20, high, -2],
    [W - 20, high, -2],
  ];
  const inside = [0, low, 0];
  b.quad(eaves[0], eaves[1], ridge[1], ridge[0], ROOF[0], inside);
  b.quad(eaves[2], eaves[3], ridge[0], ridge[1], ROOF[1], inside);
  b.tri(eaves[1], eaves[2], ridge[1], ROOF[0], inside);
  b.tri(eaves[3], eaves[0], ridge[0], ROOF[1], inside);
  b.quad(...eaves, TRIM, [0, high, 0]);
  // A little lantern on top, and the chimney
  box(b, 0, high + 2, -2, 5, 3.5, 5, TRIM);
  const cap = [
    [-7, high + 5, -9],
    [7, high + 5, -9],
    [7, high + 5, 5],
    [-7, high + 5, 5],
  ];
  for (let k = 0; k < 4; k++) {
    b.tri(cap[k], cap[(k + 1) % 4], [0, high + 13, -2], ROOF[k % 2], [
      0,
      high,
      -2,
    ]);
  }
  box(b, W - 14, high - 1, 12, 3.4, 7, 3.4, STONE);
  // Windows and doors, front and back
  for (const x of [-36, -22, 22, 36]) {
    for (const [z, out] of [
      [0, -1],
      [D, 1],
    ]) {
      box(b, x, 9, z, 4.6, 4.4, 0.5, TRIM);
      box(b, x, 9, z + out * 0.3, 3.7, 3.5, 0.5, GLASS);
    }
  }
  for (const x of [-4.2, 4.2]) box(b, x, 6.6, 0, 3.8, 5.6, 0.6, DOOR);
  for (const x of [-W, W]) box(b, x, 9, 4, 0.5, 4, 9, GLASS);
  // The porch
  for (let x = -W; x <= W; x += W / 3) {
    box(b, x, H / 2 + 1, -D - 6, 0.9, H / 2, 0.9, TRIM);
  }
  for (const side of [-1, 1]) {
    box(b, side * (W / 2 + 4), 5, -D - 6, W / 2 - 4, 0.5, 0.5, TRIM);
    // Benches
    box(b, side * 14, 3, -5, 6, 0.5, 1.8, WOOD[0]);
  }
  return b.geometry();
}

/** The footbridge and the strip, as laid on the island, and a small pier on a
 *  day when the ferry's landing isn't there in its place. */
export function islandWorksModel(pier = true) {
  const b = new Builder();
  const o = clubhousePlace();
  const place = (x, y, high) => {
    const p = toWorld(x, y);
    return [p.x - o.x, high - o.y, p.z - o.z];
  };
  // The pier: planks on posts, with a wider end to tie up at
  const deck = WATER + 5;
  const plank = (x, z0, z1, half, k) => {
    const [px, py, pz] = place(x, (z0 + z1) / 2, deck);
    box(b, px, py, pz, half, 0.6, ((z1 - z0) / 2) * 3.7, WOOD[k % 3]);
  };
  let k = 0;
  for (let y = PIER.from; pier && y < PIER.to; y += 2) {
    plank(PIER.x, y, y + 2, y > PIER.to - 12 ? 46 : 9, k++);
  }
  for (let y = PIER.from + 12; pier && y <= PIER.to; y += 12) {
    for (const x of y > PIER.to - 12 ? [-11, -2, 2, 11] : [-2, 2]) {
      const [px, , pz] = place(PIER.x + x, y, deck);
      box(b, px, deck - o.y - 5, pz, 0.9, 10, 0.9, POST);
    }
  }
  // The footbridge, hanging a little in the middle
  const [from, to] = BRIDGE.map(([x, y]) => {
    const p = toWorld(x, y);
    return [p.x - o.x, islandHeight(p.x, p.z) - o.y + 1.5, p.z - o.z];
  });
  const N = 26;
  const at = (t, side, up) => {
    const p = from.map((v, i) => v + (to[i] - v) * t);
    p[0] += side;
    p[1] += up - 5 * Math.sin(Math.PI * t);
    return p;
  };
  for (let i = 0; i < N; i++) {
    const [p, q] = [i / N, (i + 0.86) / N];
    const under = at(p, 0, -20);
    b.quad(
      at(p, -4, 0),
      at(p, 4, 0),
      at(q, 4, 0),
      at(q, -4, 0),
      WOOD[i % 3],
      under
    );
    b.quad(
      at(p, -4, -0.6),
      at(p, 4, -0.6),
      at(q, 4, -0.6),
      at(q, -4, -0.6),
      POST,
      at(p, 0, 20)
    );
    for (const side of [-4, 4]) {
      const [r, s] = [i / N, (i + 1) / N];
      for (const away of [-9, 9]) {
        b.quad(
          at(r, side, 4.6),
          at(s, side, 4.6),
          at(s, side, 5.4),
          at(r, side, 5.4),
          TRIM,
          at(r, side + away, 5)
        );
        if (i % 4 === 0) {
          b.quad(
            at(r, side, 0),
            at(r + 0.012, side, 0),
            at(r + 0.012, side, 5),
            at(r, side, 5),
            POST,
            at(r, side + away, 2)
          );
        }
      }
    }
  }
  // The strip: mown, worn down the middle, with a chalk line along its edges
  const [ax, ay] = STRIP.from;
  const [ux, uy] = [STRIP.to[0] - ax, STRIP.to[1] - ay];
  const long = Math.hypot(ux, uy);
  const on = (s, c, lift) => {
    const x = ax + (ux * s - uy * c) / long;
    const y = ay + (uy * s + ux * c) / long;
    const p = toWorld(x, y);
    return place(x, y, islandHeight(p.x, p.z) + lift);
  };
  const STEPS = 40;
  for (let i = 0; i < STEPS; i++) {
    const [s, t] = [(i / STEPS) * long, ((i + 1) / STEPS) * long];
    const lane = (c, d, color, lift) => {
      const p = on(s, c, lift);
      b.quad(p, on(s, d, lift), on(t, d, lift), on(t, c, lift), color, [
        p[0],
        p[1] - 50,
        p[2],
      ]);
    };
    lane(-STRIP.MOWN, STRIP.MOWN, GRASS[i % 2], 0.5);
    if (i > 1 && i < STEPS - 2) {
      lane(-3.2, 3.2, WEAR[(i * 7) % 3 ? 0 : 1], 0.75);
    }
    if (i % 4 < 2) for (const c of [-8.2, 7.8]) lane(c, c + 0.4, CHALK, 0.8);
  }
  return b.geometry();
}
