// --- THE LOOKOUT ---
// The little wooden platform you watch the fireworks or the lantern festival
// from (watch.js): a bench, a table with a lantern and a mug, a picnic
// basket, and a low rail with a string of bulbs along it. The floor's top is
// at y 0, the view towards +z. It's only ever seen at night, so the lamps'
// light is painted on.
import * as THREE from 'three';
import {Builder} from './rail-models.js';
import {box, post} from './ferry-models.js';

const WOOD = 0x7d5f45;
const DARK_WOOD = 0x5a4433;
const IRON = 0x2f3a3a;
const RED = 0xb5483c;
const CREAM = 0xf0e4c8;
const WICKER = 0xb98f55;

const W = 6.5; // half its width
const D = [-4, 5]; // back and front

export const LOOKOUT = {
  EYE: {x: -1.3, y: 4.5, z: -0.9},
  CORNERS: [
    [-W, D[0]],
    [W, D[0]],
    [-W, D[1]],
    [W, D[1]],
    [0, 0],
  ],
};
const TABLE = {x: -4.3, z: 1.9};
const LANTERN = [TABLE.x - 0.25, 2.8, TABLE.z + 0.2];
// The bulbs' string, looped along the front rail
const LOOPS = 3;
const BULBS = 5; // in each loop
const string = (u) => {
  const in1 = (u * LOOPS) % 1;
  return [-W + 2 * W * u, 2.35 - 4 * 0.5 * in1 * (1 - in1), D[1] - 0.12];
};

// The night's own light, and the lamps'
const NIGHT = [0.13, 0.17, 0.34];
const LAMPS = [
  // [x, y, z, how bright]
  [...LANTERN, 5.5],
  ...[-W * 0.66, 0, W * 0.66].map((x) => [x, 1.8, D[1] - 0.4, 2.2]),
];
const WARM = [1, 0.66, 0.32];

export function lookoutModel() {
  const b = new Builder();
  const boards = 13;
  for (let i = 0; i < boards; i++) {
    const each = (2 * W) / boards;
    const x = -W + i * each;
    const hex = [0x9c8f70, 0x948768, 0xa39677][(i * 7) % 3];
    // (in lengths, so the light falls off along them)
    const lengths = 9;
    for (let k = 0; k < lengths; k++) {
      const z = D[0] + ((D[1] - D[0]) * k) / lengths;
      const to = z + (D[1] - D[0]) / lengths;
      box(b, x + 0.05, x + each - 0.05, -0.2, 0, z, to, hex);
    }
  }
  box(b, -W, W, -0.5, -0.1, D[0] + 0.1, D[1] - 0.1, DARK_WOOD);
  for (const x of [-W + 0.5, 0, W - 0.5]) {
    for (const z of [D[0] + 0.5, D[1] - 0.5]) {
      post(b, x, z, -14, -0.2, 0.32, 0.32, DARK_WOOD, 6);
    }
  }
  // A low rail along the front, its ends turned back
  for (const y of [1.3, 2.4]) {
    box(b, -W, W, y, y + 0.22, D[1] - 0.4, D[1] - 0.2, WOOD);
    for (const x of [-W + 0.2, W - 0.4]) {
      box(b, x, x + 0.2, y, y + 0.22, 1, D[1] - 0.4, WOOD);
    }
  }
  for (const x of [-W / 3, W / 3]) {
    box(b, x - 0.13, x + 0.13, 0, 2.5, D[1] - 0.43, D[1] - 0.17, WOOD);
  }
  for (const s of [-1, 1]) {
    box(b, s * 6.3 - 0.13, s * 6.3 + 0.13, 0, 2.5, 0.9, 1.16, WOOD);
    post(b, s * 6.2, D[1] - 0.3, 0, 2.8, 0.2, 0.17, WOOD, 6);
  }
  // The bench, a blanket over one end of it
  for (const z of [-1.85, -1.2, -0.55]) {
    box(b, -3.6, 3.6, 1.75, 1.95, z - 0.28, z + 0.28, WOOD);
  }
  for (const y of [2.6, 3.35]) {
    const z = -2.4 - (y - 2.6) * 0.2;
    box(b, -3.6, 3.6, y, y + 0.55, z - 0.1, z + 0.1, WOOD);
  }
  for (const x of [-3.1, 3.1]) {
    box(b, x - 0.13, x + 0.13, 0, 3.9, -2.42, -2.18, IRON);
    box(b, x - 0.13, x + 0.13, 0, 1.75, -0.7, -0.44, IRON);
  }
  for (let k = 0; k < 6; k++) {
    const x = 1.5 + k * 0.32;
    const hex = k % 2 ? CREAM : RED;
    box(b, x, x + 0.32, 1.95, 2.03, -2.1, -0.18, hex);
    box(b, x, x + 0.32, 0.9, 2.03, -0.26, -0.18, hex);
  }
  // The table, a mug and the lantern's frame
  const {x, z} = TABLE;
  post(b, x, z, 0, 0.6, 0.75, 0.2, IRON, 6);
  post(b, x, z, 0.6, 2.1, 0.16, 0.16, IRON, 6);
  post(b, x, z, 2.1, 2.3, 1, 1, WOOD, 14);
  post(b, x + 0.5, z - 0.35, 2.3, 2.85, 0.24, 0.26, RED, 8);
  post(b, x + 0.5, z - 0.35, 2.8, 2.86, 0.19, 0.19, 0x4a2f20, 8);
  post(b, x - 0.25, z + 0.2, 2.3, 2.45, 0.32, 0.32, IRON, 6);
  post(b, x - 0.25, z + 0.2, 3.2, 3.55, 0.34, 0.1, IRON, 6);
  // A picnic basket, its lid ajar over a cloth
  box(b, 3.9, 5.7, 0, 1.05, 1.9, 3.1, WICKER, CREAM);
  box(b, 3.85, 4.75, 1.08, 1.2, 1.85, 3.15, 0xa57d47);
  for (const at of [3.95, 5.55]) {
    box(b, at, at + 0.1, 0.9, 1.9, 2.42, 2.58, 0xa57d47);
  }
  box(b, 3.95, 5.65, 1.85, 1.97, 2.42, 2.58, 0xa57d47);
  light(b);
  // What gives the light, brighter than white so it glows
  const lit = b.col.length;
  post(b, LANTERN[0], LANTERN[2], 2.45, 3.2, 0.27, 0.27, 0xffffff, 6);
  const n = LOOPS * BULBS;
  for (let k = 0; k < n; k++) {
    const [bx, by, bz] = string((k + 0.5) / n);
    post(b, bx, bz, by - 0.38, by - 0.2, 0.05, 0.14, 0xffffff, 6);
    post(b, bx, bz, by - 0.2, by - 0.06, 0.14, 0.07, 0xffffff, 6);
  }
  for (let i = lit; i < b.col.length; i += 3) {
    b.col[i] = 1.25;
    b.col[i + 1] = 0.95;
    b.col[i + 2] = 0.55;
  }
  return b.geometry(false);
}

// Paints the light on what's built so far
function light(b) {
  const at = new THREE.Vector3();
  for (let i = 0; i < b.pos.length; i += 3) {
    const sky = 0.75 + 0.25 * b.nrm[i + 1];
    let lamp = 0;
    for (const [x, y, z, bright] of LAMPS) {
      at.set(x - b.pos[i], y - b.pos[i + 1], z - b.pos[i + 2]);
      const far = at.length();
      at.divideScalar(far || 1);
      const facing =
        at.x * b.nrm[i] + at.y * b.nrm[i + 1] + at.z * b.nrm[i + 2];
      lamp += (bright * (0.12 + Math.max(0, facing))) / (1.6 + far * far);
    }
    for (let k = 0; k < 3; k++) {
      b.col[i + k] *= NIGHT[k] * sky + WARM[k] * Math.min(1.1, lamp);
    }
  }
}
