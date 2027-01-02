// --- THE CABLE CAR'S MODELS ---
// Built here, not baked: the cabin, and everything of the line that stands
// still (the ropes, the lattice towers, the valley station, and the station
// and lodge at the top) as one mesh. The panes and bulbs are a second
// geometry for the houses' window material, which lights them by night.
//
// The still parts are measured from the valley station's ground, along the
// world's axes. A station's own +z is the way its cabins leave.
import * as THREE from 'three';
import {Builder} from './rail-models.js';
import {
  box,
  bulb,
  bulbs,
  glassGeometry,
  panes,
  railing,
} from './ferry-models.js';
import {CABLE, RUN, ropeAt, runAt, runLength} from './cable-logic.js';
import {onRound} from './round-logic.js';

const RED = 0xb23a2e;
const CREAM = 0xf1e6cc;
const STEEL = 0x5e6a70;
const DARK = 0x33302e;
const STONE = 0x8d8a82;
const STONE_LIGHT = 0xa5a196;
const TIMBER = 0x8a5a38;
const TIMBER_DARK = 0x5f3d29;
const PLASTER = 0xefe4cd;
const SNOW = 0xf4f6fb;

// A square bar from one point to another
export function beam(b, p, q, thick, hex) {
  const along = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
  const up = new THREE.Vector3(0, 1, 0);
  if (Math.abs(along.y) > along.length() * 0.95) up.set(0, 0, 1);
  const u = up
    .clone()
    .cross(along)
    .setLength(thick / 2);
  const v = along
    .clone()
    .cross(u)
    .setLength(thick / 2);
  const at = (o, s, t) => [
    o[0] + u.x * s + v.x * t,
    o[1] + u.y * s + v.y * t,
    o[2] + u.z * s + v.z * t,
  ];
  const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
  const ring = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (let k = 0; k < 4; k++) {
    const [s0, t0] = ring[k];
    const [s1, t1] = ring[(k + 1) % 4];
    b.quad(
      at(p, s0, t0),
      at(q, s0, t0),
      at(q, s1, t1),
      at(p, s1, t1),
      hex,
      mid
    );
  }
}

// --- A CABIN ---
/** Where a cabin's body is, down from the rope. */
export const CABIN = {TOP: 8, FLOOR: CABLE.HANG, W: 4.4, L: 5.6};
/** {body, glass}, its grip on the rope at the origin, facing +z. */
export function cabinModel() {
  const b = new Builder();
  const g = new Builder();
  const {TOP, FLOOR, W, L} = CABIN;
  box(b, -0.5, 0.5, -0.8, 0.8, -1.8, 1.8, DARK);
  beam(b, [0, 0, 0], [0, -TOP, 0], 0.7, STEEL);
  beam(b, [0, -TOP + 0.2, -3], [0, -TOP + 0.2, 3], 0.6, STEEL);
  // The body bulges at the sills: rings of [half width, half length, y]
  const rings = [
    [W - 1.4, L - 1.4, -FLOOR],
    [W - 0.2, L - 0.2, -FLOOR + 1.6],
    [W, L, -FLOOR + 4.4],
    [W - 0.1, L - 0.1, -FLOOR + 5.1],
    [W - 0.7, L - 0.7, -TOP - 1.4],
    [W - 1.8, L - 1.8, -TOP],
  ];
  const colors = [RED, RED, CREAM, RED, CREAM];
  const c = [0, -(FLOOR + TOP) / 2, 0];
  // Corners cut off, so eight sides
  const ring = ([w, l, y]) => {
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
  for (let i = 0; i < rings.length - 1; i++) {
    const lo = ring(rings[i]);
    const hi = ring(rings[i + 1]);
    for (let k = 0; k < 8; k++) {
      const n = (k + 1) % 8;
      b.quad(lo[k], lo[n], hi[n], hi[k], colors[i], c);
      if (i !== 3) continue;
      // The glass, between corner posts, a little proud
      const mix = (p, q, t, up) => {
        const x = p[0] + (q[0] - p[0]) * t;
        const z = p[2] + (q[2] - p[2]) * t;
        const m = 1 + 0.1 / Math.hypot(x, z);
        return [x * m, up, z * m];
      };
      const y0 = rings[3][2] + 0.25;
      const y1 = rings[4][2] - 0.2;
      const panesIn = k % 2 ? 1 : 2;
      for (let j = 0; j < panesIn; j++) {
        const t0 = j / panesIn + 0.06;
        const t1 = (j + 1) / panesIn - 0.06;
        g.quad(
          mix(lo[k], lo[n], t0, y0),
          mix(lo[k], lo[n], t1, y0),
          mix(hi[k], hi[n], t1, y1),
          mix(hi[k], hi[n], t0, y1),
          DARK,
          c
        );
      }
    }
  }
  // A lamp under the floor, to tell a cabin by from far off at night
  bulb(g, 0, -FLOOR - 0.7, 0, 1.1);
  const cap = ring(rings[5]);
  const bottom = ring(rings[0]);
  for (const [a, y, hex] of [
    [cap, -TOP, CREAM],
    [bottom, -FLOOR, DARK],
  ]) {
    for (let k = 0; k < 8; k++) {
      b.quad(a[k], a[(k + 1) % 8], [0, y, 0], [0, y, 0], hex, c);
    }
  }
  return {body: b.geometry(), glass: glassGeometry(g)};
}

// --- THE STATIONS ---
/** A station: its hall's half width, and its front and back along the line. */
export const STATION = {W: 19, FRONT: 16, BACK: -26, FLOOR: 5.4, EAVES: 31};

// A pitched roof with its ridge along z, eaves out past the walls, and a
// layer on it (snow, or the tiles themselves)
function gable(b, x0, x1, z0, z1, eaves, rise, hex, thick, fascia) {
  const mid = (x0 + x1) / 2;
  const under = [mid, eaves - 10, (z0 + z1) / 2];
  const above = [mid, eaves + rise + 40, (z0 + z1) / 2];
  for (const x of [x0, x1]) {
    const lo = (y, z) => [x, eaves + y, z];
    const hi = (y, z) => [mid, eaves + rise + y, z];
    b.quad(
      lo(thick, z0),
      lo(thick, z1),
      hi(thick, z1),
      hi(thick, z0),
      hex,
      under
    );
    b.quad(lo(0, z0), lo(0, z1), hi(0, z1), hi(0, z0), fascia, above);
    b.quad(lo(0, z0), lo(0, z1), lo(thick, z1), lo(thick, z0), hex, under);
    for (const z of [z0, z1]) {
      b.quad(lo(0, z), hi(0, z), hi(thick, z), lo(thick, z), hex, under);
      // A bargeboard along the edge below it
      const o = z + (z === z1 ? 0.15 : -0.15);
      b.quad(lo(-1.4, o), hi(-1.4, o), hi(0.1, o), lo(0.1, o), fascia, [
        mid,
        eaves,
        (z0 + z1) / 2,
      ]);
    }
  }
}
// The wall under a gable, across z
function gableEnd(b, x0, x1, z, eaves, rise, hex, from) {
  const mid = (x0 + x1) / 2;
  b.quad(
    [x0, eaves, z],
    [x1, eaves, z],
    [mid, eaves + rise, z],
    [mid, eaves + rise, z],
    hex,
    from
  );
}

// The hall the cabins turn round in, open at the front
function hall(b, g, rope) {
  const {W, FRONT, BACK, FLOOR, EAVES} = STATION;
  const deep = -70;
  // On a stone footing that goes well into the slope
  box(b, -W - 1, W + 1, deep, FLOOR, BACK - 1, FRONT + 2, STONE, STONE_LIGHT);
  const wall = 1.6;
  for (const s of [-1, 1]) {
    const x0 = s > 0 ? W - wall : -W;
    box(b, x0, x0 + wall, FLOOR, 14, BACK, FRONT - 6, PLASTER);
    box(b, x0, x0 + wall, 14, EAVES, BACK, FRONT - 6, TIMBER);
    // Posts carrying the roof out over the front (stopping under the lintel)
    box(
      b,
      x0,
      x0 + wall,
      FLOOR,
      EAVES - wall,
      FRONT - wall,
      FRONT,
      TIMBER_DARK
    );
    beam(
      b,
      [x0 + 0.8, 20, FRONT - 6],
      [x0 + 0.8, EAVES - wall, FRONT - 1],
      1,
      TIMBER_DARK
    );
  }
  // Back wall between the side walls so no corner faces overlap
  box(b, -W + wall, W - wall, FLOOR, 14, BACK, BACK + wall, PLASTER);
  box(b, -W + wall, W - wall, 14, EAVES, BACK, BACK + wall, TIMBER);
  const rise = 10.9;
  // Both faces of the back gable so it's closed seen from inside the hall too
  gableEnd(b, -W, W, BACK, EAVES, rise, TIMBER, [0, EAVES, 0]);
  gableEnd(b, -W, W, BACK + wall, EAVES, rise, TIMBER, [0, EAVES, BACK - 10]);
  box(b, -W, W, EAVES - wall, EAVES, FRONT - wall, FRONT, TIMBER_DARK);
  gable(
    b,
    -W - 4,
    W + 4,
    BACK - 4,
    FRONT + 5,
    EAVES - 2.3,
    rise + 2.3,
    SNOW,
    1.7,
    TIMBER_DARK
  );
  // The panes in the long side walls (open front stays clear) and the back
  panes(b, g, {w: W, z0: BACK, z1: FRONT - 6}, 18, 25, 7, 4.6, false);
  for (let i = -1; i <= 1; i++) {
    const x = i * 9;
    const z = BACK - 0.14;
    b.quad(
      [x - 2.8, 16.6, z + 0.08],
      [x + 2.8, 16.6, z + 0.08],
      [x + 2.8, 25.4, z + 0.08],
      [x - 2.8, 25.4, z + 0.08],
      TIMBER_DARK,
      [x, 20, 0]
    );
    g.quad(
      [x - 2.3, 17, z],
      [x + 2.3, 17, z],
      [x + 2.3, 25, z],
      [x - 2.3, 25, z],
      DARK,
      [x, 20, 0]
    );
  }
  // The wheel the rope goes round, on its shaft
  const r = CABLE.WHEEL;
  const n = 14;
  for (let k = 0; k < n; k++) {
    const p = (j, rr, y) => {
      const a = (j / n) * Math.PI * 2;
      return [Math.cos(a) * rr, rope + y, Math.sin(a) * rr];
    };
    b.quad(
      p(k, r, -0.7),
      p(k + 1, r, -0.7),
      p(k + 1, r, 0.7),
      p(k, r, 0.7),
      RED,
      [0, rope, 0]
    );
    b.quad(
      p(k, r - 2, -0.6),
      p(k + 1, r - 2, -0.6),
      p(k + 1, r - 2, 0.6),
      p(k, r - 2, 0.6),
      RED,
      [0, rope, 0],
      true
    );
    for (const [y, core] of [
      [0.6, rope - 5],
      [-0.6, rope + 5],
    ]) {
      b.quad(
        p(k, r, y),
        p(k + 1, r, y),
        p(k + 1, r - 2, y),
        p(k, r - 2, y),
        RED,
        [0, core, 0]
      );
    }
    if (k % 2 === 0) beam(b, p(k, 1, 0), p(k, r - 1.8, 0), 0.7, RED);
  }
  box(b, -1.2, 1.2, rope - 2, EAVES + 10.8, -1.2, 1.2, STEEL);
}

// The lodge beside the top station: stone below, timber above, balconies
// under deep snowy eaves, and a terrace looking down the mountain
/** Where the lodge is, from the top station (its +z down the line). */
export const LODGE = {X: 45, W: 20, Z0: -30, Z1: 14};
function lodge(b, g) {
  const {X, W, Z0, Z1} = LODGE;
  const x0 = X - W;
  const x1 = X + W;
  const floor = STATION.FLOOR;
  const mid = (Z0 + Z1) / 2;
  const at = [X, 20, mid];
  box(b, x0 - 1, x1 + 1, -80, floor, Z0 - 1, Z1 + 1, STONE, STONE_LIGHT);
  box(b, x0, x1, floor, 15, Z0, Z1, STONE_LIGHT);
  box(b, x0 - 0.6, x1 + 0.6, 15, 16, Z0 - 0.6, Z1 + 0.6, TIMBER_DARK);
  box(b, x0, x1, 16, 36, Z0, Z1, TIMBER);
  const rise = 15;
  for (const z of [Z0, Z1]) gableEnd(b, x0, x1, z, 36, rise, TIMBER, at);
  gable(
    b,
    x0 - 6,
    x1 + 6,
    Z0 - 6,
    Z1 + 8,
    34.4,
    rise + 3.2,
    SNOW,
    2.1,
    TIMBER_DARK
  );
  // The chimney
  box(b, X + 8, X + 12, 38, 56, mid - 2, mid + 2, STONE);
  box(b, X + 7.5, X + 12.5, 56, 57.4, mid - 2.5, mid + 2.5, SNOW);
  // Rows of panes on every side
  const pane = (p, along, out, w, y0, y1) => {
    const q = (t, d, y) => [
      p[0] + along[0] * t + out[0] * d,
      y,
      p[2] + along[2] * t + out[2] * d,
    ];
    const h = w / 2;
    b.quad(
      q(-h - 0.6, 0.08, y0 - 0.6),
      q(h + 0.6, 0.08, y0 - 0.6),
      q(h + 0.6, 0.08, y1 + 0.6),
      q(-h - 0.6, 0.08, y1 + 0.6),
      CREAM,
      at
    );
    for (const s of [-1, 1]) {
      const a = s < 0 ? -h : 0.25;
      const c = s < 0 ? -0.25 : h;
      g.quad(
        q(a, 0.18, y0),
        q(c, 0.18, y0),
        q(c, 0.18, y1),
        q(a, 0.18, y1),
        DARK,
        at
      );
    }
  };
  for (const [y0, y1] of [
    [8, 12.6],
    [19, 24],
    [28.5, 33],
  ]) {
    for (let i = 0; i < 5; i++) {
      const x = x0 + 4 + ((W * 2 - 8) * i) / 4;
      pane([x, 0, Z1], [1, 0, 0], [0, 0, 1], 4.4, y0, y1);
      pane([x, 0, Z0], [1, 0, 0], [0, 0, -1], 4.4, y0, y1);
      const z = Z0 + 5 + ((Z1 - Z0 - 10) * i) / 4;
      pane([x1, 0, z], [0, 0, 1], [1, 0, 0], 4.4, y0, y1);
    }
  }
  pane([X, 0, Z1], [1, 0, 0], [0, 0, 1], 5, 38.5, 43.5);
  // Balconies across the front
  for (const y of [16, 26]) {
    box(b, x0 - 1, x1 + 1, y, y + 0.9, Z1, Z1 + 5, TIMBER_DARK);
    box(b, x0 - 1, x1 + 1, y + 0.9, y + 4, Z1 + 4.5, Z1 + 5, TIMBER_DARK);
    box(b, x0 - 1.2, x1 + 1.2, y + 4, y + 4.5, Z1 + 4.2, Z1 + 5.3, CREAM);
  }
  // The terrace, on posts over the drop, with bulbs strung over it
  const front = Z1 + 34;
  box(
    b,
    x0 - 1,
    x1 + 1,
    floor - 1.6,
    floor,
    Z1 + 1,
    front,
    TIMBER_DARK,
    0xb08a5e
  );
  for (const x of [x0 + 1, X, x1 - 1]) {
    for (const z of [Z1 + 16, front - 1]) {
      box(b, x - 0.9, x + 0.9, -80, floor - 1.6, z - 0.9, z + 0.9, TIMBER_DARK);
    }
  }
  railing(b, W, Z1 + 1, front - 0.6, floor, X);
  const poles = [];
  for (const x of [x0 + 1, x1 - 1]) {
    for (const z of [Z1 + 18, front - 1.4]) {
      box(
        b,
        x - 0.35,
        x + 0.35,
        floor,
        floor + 13,
        z - 0.35,
        z + 0.35,
        TIMBER_DARK
      );
      poles.push([x, floor + 12.6, z]);
    }
  }
  const [p, q, r, s] = poles;
  const eave = [
    [x0 + 1, 24, Z1 + 5.4],
    [x1 - 1, 24, Z1 + 5.4],
  ];
  for (const [from, to] of [
    [eave[0], p],
    [p, q],
    [q, s],
    [eave[1], r],
    [r, s],
    [p, r],
    [eave[0], r],
  ]) {
    bulbs(b, g, from, to, 1.6);
  }
  // Tables under red umbrellas
  for (const [i, j] of [
    [-0.62, 0.3],
    [0, 0.42],
    [0.6, 0.26],
    [-0.35, 0.72],
    [0.4, 0.74],
  ]) {
    const x = X + i * W;
    const z = Z1 + 5 + j * 28;
    box(b, x - 1.7, x + 1.7, floor + 2, floor + 2.4, z - 1.7, z + 1.7, CREAM);
    box(b, x - 0.2, x + 0.2, floor, floor + 7.6, z - 0.2, z + 0.2, DARK);
    for (let k = 0; k < 8; k++) {
      const e = (n) => [
        x + Math.cos((n * Math.PI) / 4) * 4,
        floor + 6.4,
        z + Math.sin((n * Math.PI) / 4) * 4,
      ];
      const tip = [x, floor + 8.4, z];
      const hex = k % 2 ? CREAM : RED;
      b.quad(e(k), e(k + 1), tip, tip, hex, [x, floor, z]);
      b.quad(e(k), e(k + 1), tip, tip, hex, [x, floor, z], true);
    }
  }
}

// Round the valley station: its sign, lamps along the way in, and a few
// snowy pines
function yard(b, g) {
  const {W, BACK, EAVES} = STATION;
  const z = BACK - 0.5;
  box(b, -13.4, 13.4, 26.6, 34.6, z - 0.5, z, CREAM);
  box(b, -12.8, 12.8, 27.2, 34, z - 0.7, z - 0.5, RED);
  // A white mountain on it (offset in z so the two peaks don't z-fight)
  for (const [x, w, h, oz] of [
    [-3.4, 4.6, 5.4, 0.86],
    [2.6, 5.4, 4, 0.94],
  ]) {
    b.quad(
      [x - w, 27.6, z - oz],
      [x + w, 27.6, z - oz],
      [x, 27.6 + h, z - oz],
      [x, 27.6 + h, z - oz],
      SNOW,
      [x, 29, 0]
    );
  }
  bulbs(b, g, [-W - 3, EAVES - 1.6, BACK - 5], [0, EAVES + 9.2, BACK - 5], 1);
  bulbs(b, g, [0, EAVES + 9.2, BACK - 5], [W + 3, EAVES - 1.6, BACK - 5], 1);
  for (const [x, back] of [
    [-13, -48],
    [13, -48],
    [-13, -74],
    [13, -74],
  ]) {
    box(b, x - 0.4, x + 0.4, -30, 16, back - 0.4, back + 0.4, DARK);
    box(b, x - 1.7, x + 1.7, 18.4, 19.2, back - 1.7, back + 1.7, SNOW);
    bulb(g, x, 17.1, back, 1.2);
  }
  for (const [x, back, size] of [
    [-34, -30, 1.15],
    [-41, -8, 0.85],
    [-29, -52, 0.8],
    [35, -34, 1],
    [31, -58, 1.2],
    [43, -16, 0.75],
  ]) {
    pine(b, x, back, size);
  }
}

function pine(b, x, z, size) {
  const trunk = 0.9 * size;
  box(
    b,
    x - trunk,
    x + trunk,
    -30,
    9 * size,
    z - trunk,
    z + trunk,
    TIMBER_DARK
  );
  // Tiers of green, each with snow lying on the upper half
  for (const [y, w, h] of [
    [5, 9.5, 13],
    [13, 7.4, 12],
    [21, 5, 12],
  ]) {
    const tier = (y0, r0, y1, r1, hex, turn) => {
      for (let k = 0; k < 7; k++) {
        const p = (j, r, up) => {
          const a = (j / 7) * Math.PI * 2 + turn;
          return [
            x + Math.cos(a) * r * size,
            up * size,
            z + Math.sin(a) * r * size,
          ];
        };
        const c = [x, y * size, z];
        b.quad(
          p(k, r0, y0),
          p(k + 1, r0, y0),
          p(k + 1, r1, y1),
          p(k, r1, y1),
          hex,
          c
        );
      }
    };
    tier(y, w, y + h * 0.45, w * 0.55, 0x2f6b4f, y);
    tier(y + h * 0.42, w * 0.64, y + h, 0, SNOW, y);
  }
}

/** One station on its own: {body, glass}, y 0 its ground. */
export function stationModel(top) {
  const b = new Builder();
  const g = new Builder();
  hall(b, g, top ? CABLE.LODGE_ROPE : CABLE.VALLEY_ROPE);
  if (top) lodge(b, g);
  else yard(b, g);
  return {body: b, glass: g};
}

// --- TOWERS AND ROPES ---
// A lattice mast `h` high, into `b` through `at` (its own axes to b's)
function tower(b, h, at) {
  const line = (p, q, t, hex) => beam(b, at(p), at(q), t, hex);
  const w = (y) => 1.7 + (h - y) * 0.075;
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const levels = Math.max(3, Math.round(h / 11));
  const top = h - 2.5;
  const y = (i) => top * (1 - Math.pow(1 - i / levels, 1.15));
  for (const [x, z] of corners) {
    line(
      [x * w(-24), -24, z * w(-24)],
      [x * w(top), top, z * w(top)],
      1.1,
      STEEL
    );
  }
  for (let i = 0; i < levels; i++) {
    const y0 = y(i);
    const y1 = y(i + 1);
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k];
      const [cx, cz] = corners[(k + 1) % 4];
      const a = (v) => [ax * w(v), v, az * w(v)];
      const c = (v) => [cx * w(v), v, cz * w(v)];
      line(a(y0), c(y1), 0.55, STEEL);
      line(c(y0), a(y1), 0.55, STEEL);
      line(a(y1), c(y1), 0.6, STEEL);
    }
  }
  // The arm, and the rollers under each rope
  const r = CABLE.WHEEL;
  line([-r - 1.5, h - 2.2, 0], [r + 1.5, h - 2.2, 0], 1.8, RED);
  line([-r, h - 2, 0], [0, h + 4, 0], 0.7, RED);
  line([r, h - 2, 0], [0, h + 4, 0], 0.7, RED);
  line([0, h - 2, 0], [0, h + 4, 0], 0.9, RED);
  for (const s of [-r, r]) {
    line([s, h - 0.7, -4.5], [s, h - 0.7, 4.5], 1, DARK);
  }
}

/** Everything that stands still on a line: {body, glass}. */
export function lineModel(line) {
  const b = new Builder();
  const g = new Builder();
  const base = line.y0;
  const place = (s, y, turned) => {
    const f = turned ? -1 : 1;
    const x0 = line.dx * s;
    const z0 = line.dz * s;
    return (p) => [
      x0 + (line.dz * p[0] + line.dx * p[2]) * f,
      y + p[1],
      z0 + (-line.dx * p[0] + line.dz * p[2]) * f,
    ];
  };
  for (const top of [false, true]) {
    const model = stationModel(top);
    const m = new THREE.Matrix4()
      .makeRotationY(line.yaw + (top ? Math.PI : 0))
      .setPosition(
        top ? line.x1 - line.x0 : 0,
        top ? line.y1 - base : 0,
        top ? line.z1 - line.z0 : 0
      );
    b.model(model.body.geometry(false), m);
    g.model(model.glass.geometry(false), m);
  }
  for (const {s, y, height} of line.rope.slice(1, -1)) {
    const at = place(s, y - height - base, false);
    tower(b, height, at);
    bulb(g, ...at([0, height + 5, 0]), 1.3);
  }
  // The ropes, sagging between them
  const rope = (side) => {
    const n = Math.round(line.length / 24);
    const at = (i) => {
      const s = (i / n) * line.length;
      return place(s, ropeAt(line, s) - base)([side, 0, 0]);
    };
    for (let i = 0; i < n; i++) beam(b, at(i), at(i + 1), 0.8, DARK);
  };
  rope(-CABLE.WHEEL);
  rope(CABLE.WHEEL);
  return {body: b.geometry(), glass: glassGeometry(g)};
}

/** Boxes that cast the shadows of the stations and towers: matrices of a
 *  unit box. */
export function shadowBoxes(line) {
  const out = [];
  const add = (x, y, z, w, h, l) => {
    out.push(
      new THREE.Matrix4()
        .makeRotationY(line.yaw)
        .scale(new THREE.Vector3(w, h, l))
        .setPosition(x, y, z)
    );
  };
  const {W, FRONT, BACK, EAVES} = STATION;
  const hall = [W * 2 + 6, EAVES + 26, FRONT - BACK];
  const mid = (FRONT + BACK) / 2;
  const {x0, z0, y0, x1, z1, y1, dx, dz} = line;
  add(x0 + dx * mid, y0 + 7, z0 + dz * mid, ...hall);
  add(x1 - dx * mid, y1 + 7, z1 - dz * mid, ...hall);
  const back = (LODGE.Z0 + LODGE.Z1) / 2;
  add(
    x1 - dx * back - dz * LODGE.X,
    y1 + 12,
    z1 - dz * back + dx * LODGE.X,
    LODGE.W * 2 + 6,
    66,
    LODGE.Z1 - LODGE.Z0
  );
  for (const {s, y, height} of line.rope.slice(1, -1)) {
    const x = x0 + dx * s;
    const z = z0 + dz * s;
    add(x, y - height / 2, z, 4, height, 4);
    add(x, y - 2, z, CABLE.WHEEL * 2 + 3, 2, 2.5);
  }
  return out;
}

function loftHead(b, y0, z0, rings, sides, color) {
  const at = ([y, w, d, off = 0], k) => {
    const a = ((k + 0.5) / sides) * Math.PI * 2;
    return [Math.cos(a) * w, y0 + y, z0 + Math.sin(a) * d + off];
  };
  for (let i = 1; i < rings.length; i++) {
    const [p, q] = [rings[i - 1], rings[i]];
    const mid = y0 + (p[0] + q[0]) / 2;
    const off = z0 + ((p[3] ?? 0) + (q[3] ?? 0)) / 2;
    const from = [0, mid, off];
    for (let k = 0; k < sides; k++) {
      b.quad(at(p, k), at(p, k + 1), at(q, k + 1), at(q, k), color, from);
    }
  }
}

// --- THE SKIERS ---
/** A skier, crouched into a turn, facing +z with the skis on y 0. The jacket
 *  and helmet are white, for each one's own color. */
export function skierModel() {
  const b = new Builder();
  const PANTS = 0x2f3440;
  for (const s of [-1, 1]) {
    const x = s * 0.62;
    box(b, x - 0.24, x + 0.24, 0, 0.18, -2.9, 2.8, DARK);
    beam(b, [x, 0.1, 2.7], [x, 0.6, 3.5], 0.36, DARK);
    beam(b, [x, 0.2, -0.1], [x, 1.7, 0.75], 0.62, PANTS);
    beam(b, [x, 1.6, 0.75], [x * 0.6, 2.7, -0.4], 0.74, PANTS);
    // Arms out, poles trailing
    beam(b, [s * 0.75, 4.1, 0.35], [s * 1.5, 3.1, 0.9], 0.46, 0xffffff);
    beam(b, [s * 1.5, 3.1, 0.9], [s * 1.35, 2.9, 1.6], 0.42, 0xffffff);
    beam(b, [s * 1.35, 3.1, 1.7], [s * 1.9, 0.9, -1.2], 0.12, DARK);
  }
  beam(b, [0, 2.6, -0.45], [0, 4.4, 0.5], 1.5, 0xffffff);
  // Rounded head, helmet, and curved goggles matching the playable skier
  const y0 = 4.32;
  const z0 = 0.62;
  loftHead(
    b,
    y0,
    z0,
    [
      [0, 0.28, 0.28, 0.04],
      [0.2, 0.42, 0.44, 0.08],
      [0.52, 0.46, 0.48, 0.06],
    ],
    8,
    0xf0c49c
  );
  loftHead(
    b,
    y0,
    z0,
    [
      [0.22, 0.5, 0.42, -0.14],
      [0.54, 0.58, 0.62, 0],
      [0.88, 0.56, 0.6, 0],
      [1.16, 0.4, 0.44, -0.02],
      [1.28, 0.02, 0.02, -0.04],
    ],
    8,
    0xffffff
  );
  loftHead(
    b,
    y0,
    z0,
    [
      [0.42, 0.39, 0.15, 0.49],
      [0.76, 0.43, 0.15, 0.51],
      [0.78, 0.02, 0.02, 0.49],
    ],
    6,
    DARK
  );
  return b.geometry();
}

/** The slalom gates: pairs of poles with a panel, red and blue in turn, into
 *  one mesh measured like lineModel's. ground(x, z) is the land there. */
export function gatesModel(line, ground) {
  const b = new Builder();
  const at = {};
  const n = Math.floor((runLength(line) - RUN.GATE0 - 60) / RUN.GATES);
  // (where each is, and which corners are its own, to knock it over: ski-wreck.js)
  const gates = [];
  for (let k = 0; k <= n; k++) {
    const from = b.corners;
    const feet = [];
    let foot = 0;
    const hex = k % 2 ? 0x2b62b8 : 0xd2372c;
    const swing = (k % 2 ? 1 : -1) * RUN.SWING;
    for (const out of [1.35, 2.1]) {
      runAt(line, RUN.GATE0 + k * RUN.GATES, RUN.COURSE + swing * out, at);
      if (onRound(line, at.x, at.z)) continue;
      const y = ground(at.x, at.z) - line.y0;
      const x = at.x - line.x0;
      const z = at.z - line.z0;
      box(b, x - 0.22, x + 0.22, y - 6, y + 6.4, z - 0.22, z + 0.22, hex);
      feet.push({x: at.x, z: at.z});
      foot += y / 2;
      if (out > 2) continue;
      // The panel, across the run
      const w = (swing > 0 ? 1 : -1) * RUN.SWING * 0.75;
      runAt(line, RUN.GATE0 + k * RUN.GATES, RUN.COURSE + swing * out + w, at);
      const y2 = ground(at.x, at.z) - line.y0;
      const p = [x, y + 3.2, z];
      const q = [at.x - line.x0, y2 + 3.2, at.z - line.z0];
      for (const toward of [false, true]) {
        b.quad(
          p,
          q,
          [q[0], q[1] + 2.8, q[2]],
          [p[0], p[1] + 2.8, p[2]],
          hex,
          [x - 9, y, z - 9],
          toward
        );
      }
    }
    if (feet.length === 2) {
      gates.push({
        ...{from, count: b.corners - from, feet, hex},
        y: foot + line.y0,
      });
    }
  }
  const geo = b.geometry();
  geo.userData.gates = gates;
  return geo;
}

/** Half a gate, torn from the other: its pole at 0, knocked out of the snow,
 *  and its end of the panel, to +x (ski-wreck.js). */
export function gateHalf(hex) {
  const b = new Builder();
  box(b, -0.22, 0.22, -1, 6.4, -0.22, 0.22, hex);
  for (const toward of [false, true]) {
    // (ragged where it tore)
    for (const [y0, y1, x0, x1] of [
      [3.2, 4.1, 4.2, 5.3],
      [4.1, 5, 5.3, 4.1],
      [5, 6, 4.1, 5.2],
    ]) {
      b.quad(
        [0, y0, 0],
        [x0, y0, 0],
        [x1, y1, 0],
        [0, y1, 0],
        hex,
        [2, 4, -5],
        toward
      );
    }
  }
  return b.geometry();
}

/** The sign where a run round the mountain leaves the one straight down: a
 *  board pointing each way with ski trail colors/symbols (green circle for the
 *  longer easy run to the left, blue square for the steeper run to the right),
 *  facing +z, its foot at 0; of plain wood if `wild`. */
export function forkSignModel(wild) {
  const b = signPost();
  for (const way of [-1, 1]) signBoard(b, way, wild);
  return b.geometry();
}

const SIGN_WOOD = 0x6b4630;
function signPost() {
  const b = new Builder();
  box(b, -0.42, 0.42, -5, 13.0, -0.42, 0.42, SIGN_WOOD);
  box(b, -0.62, 0.62, 13.0, 13.45, -0.62, 0.62, 0xf4f7ff);
  return b;
}

// Which way (-1 left easy round run, +1 right steeper run): height, length,
// trail color, and whether the symbol is a circle (vs square)
const SIGN_BOARDS = {
  [-1]: {y: 10.9, long: 7.6, paint: 0x248f45, circle: true},
  1: {y: 7.2, long: 6.8, paint: 0x2462be, circle: false},
};
function signBoard(b, way, wild) {
  const FACE = 0xf5f7fa;
  const INK = 0x222933;
  const {y, long, paint, circle} = SIGN_BOARDS[way];
  const hex = wild ? 0x8a6242 : paint;
  const HALF = 1.5;
  const [from, to, tip] = [-way * 2.2, way * long, way * (long + 1.8)];
  const [x0, x1] = [Math.min(from, to), Math.max(from, to)];
  box(b, x0, x1, y - HALF, y + HALF, 0.42, 0.8, hex);
  // Pointed tip and snow cap along the top
  for (const z of [0.42, 0.8]) {
    b.quad(
      [to, y - HALF, z],
      [tip, y, z],
      [tip, y, z],
      [to, y + HALF, z],
      hex,
      [to, y, 0.61]
    );
  }
  box(b, x0, x1, y + HALF, y + HALF + 0.32, 0.36, 0.86, 0xf4f7ff);
  // Inset white face on resort signs so the green circle / blue square read
  // cleanly at speed while the colored border and tip still pop on snow
  const front = (p, q, r, s, col) => b.quad(p, q, r, s, col, [to, y, -5]);
  if (!wild) {
    const pad = 0.26;
    const fx0 = x0 + (way < 0 ? 0.1 : pad);
    const fx1 = x1 - (way > 0 ? 0.1 : pad);
    front(
      [fx0, y - HALF + pad, 0.85],
      [fx1, y - HALF + pad, 0.85],
      [fx1, y + HALF - pad, 0.85],
      [fx0, y + HALF - pad, 0.85],
      FACE
    );
  }
  const zMark = wild ? 0.86 : 0.91;
  // Trail difficulty badge near the post end: green circle or blue square
  const sx = -way * 0.45;
  if (circle) {
    const r = 0.96;
    const sides = 16;
    for (let k = 0; k < sides; k++) {
      const a0 = (k / sides) * Math.PI * 2;
      const a1 = ((k + 1) / sides) * Math.PI * 2;
      front(
        [sx, y, zMark],
        [sx + Math.cos(a0) * r, y + Math.sin(a0) * r, zMark],
        [sx + Math.cos(a1) * r, y + Math.sin(a1) * r, zMark],
        [sx, y, zMark],
        paint
      );
    }
  } else {
    const r = 0.86;
    front(
      [sx - r, y - r, zMark],
      [sx + r, y - r, zMark],
      [sx + r, y + r, zMark],
      [sx - r, y + r, zMark],
      paint
    );
  }
  // Direction arrow pointing toward the tip
  const arrowCol = wild ? 0x4a2f1f : INK;
  const [a, c] = [way * 1.45, way * (long - 0.55)];
  front(
    [a, y - 0.24, zMark],
    [c, y - 0.24, zMark],
    [c, y + 0.24, zMark],
    [a, y + 0.24, zMark],
    arrowCol
  );
  front(
    [c, y - 0.85, zMark],
    [c + way * 1.4, y, zMark],
    [c + way * 1.4, y, zMark],
    [c, y + 0.85, zMark],
    arrowCol
  );
  return b;
}

// What of a model lies on one side of the plane through `p` square to `n`
// (the side n points to)
function cutAway(b, p, n) {
  const out = new Builder();
  const side = (q) =>
    (q[0] - p[0]) * n[0] + (q[1] - p[1]) * n[1] + (q[2] - p[2]) * n[2];
  for (let i = 0; i < b.corners; i += 3) {
    const face = [0, 3, 6].map((k) => b.pos.slice(i * 3 + k, i * 3 + k + 3));
    const kept = [];
    face.forEach((q, k) => {
      const r = face[(k + 1) % 3];
      const d = side(q);
      const e = side(r);
      if (d >= 0) kept.push(q);
      if (d >= 0 !== e >= 0) {
        kept.push(q.map((v, m) => v + ((r[m] - v) * d) / (d - e)));
      }
    });
    for (let k = 1; k + 1 < kept.length; k++) {
      for (const q of [kept[0], kept[k], kept[k + 1]]) {
        out.pos.push(...q);
        out.col.push(...b.col.slice(i * 3, i * 3 + 3));
        out.nrm.push(...b.nrm.slice(i * 3, i * 3 + 3));
      }
    }
  }
  return out;
}

const SPLINTER = 0xc9975f; // (fresh wood, where it broke)
/** That sign in pieces, for when a skier goes through it (ski-wreck.js):
 *  [{geo (about its own middle), at: [x, y, z] (where that is on the sign),
 *  flat (which of its axes lies square to the snow: 'z' a board, 'y' none, a
 *  post), half (its thickness there)}], the stump, which stays, first. */
export function forkSignPieces(wild) {
  const pieces = [];
  const add = (b, flat, half) => {
    const geo = b.geometry();
    geo.computeBoundingBox();
    const c = geo.boundingBox.getCenter(new THREE.Vector3());
    geo.translate(-c.x, -c.y, -c.z);
    geo.computeBoundingSphere();
    pieces.push({geo, at: [c.x, c.y, c.z], flat, half});
  };
  // The post, snapped aslant low down and again between the boards
  const up = (y, tilt, b, sign) => {
    const out = cutAway(b, [0, y, 0], [-tilt * sign, sign, 0]);
    const e = 0.42;
    const h = e * tilt;
    out.quad(
      [-e, y - h, -e],
      [e, y + h, -e],
      [e, y + h, e],
      [-e, y - h, e],
      SPLINTER,
      [0, y + sign, 0]
    );
    return out;
  };
  const post = signPost();
  add(up(2.4, 1.3, post, -1), 'stump', 0);
  add(up(9, -1.2, up(2.4, 1.3, post, 1), -1), 'y', 0.42);
  add(up(9, -1.2, post, 1), 'y', 0.42);
  // Each board, split across the grain
  for (const way of [-1, 1]) {
    const {y, long} = SIGN_BOARDS[way];
    const x = way * long * 0.42;
    const tilt = 0.55 * way;
    const board = signBoard(new Builder(), way, wild);
    for (const sign of [-1, 1]) {
      const b = cutAway(board, [x, y, 0], [sign, tilt * sign, 0]);
      const h = 1.5 * tilt;
      b.quad(
        [x + h, y - 1.5, 0.42],
        [x + h, y - 1.5, 0.8],
        [x - h, y + 1.5, 0.8],
        [x - h, y + 1.5, 0.42],
        SPLINTER,
        [x + sign, y, 0.6]
      );
      add(b, 'z', 0.25);
    }
  }
  return pieces;
}

/** A small weathered timber alpine shelter / warming hut for backcountry bowls,
 *  facing +z, with a deep stone plinth so it roots cleanly into steep snow,
 *  snow-laden gable roof, stone chimney, warm amber windows, and crossed skis. */
export function backcountryHutModel() {
  const b = new Builder();
  const STONE = 0x565e6b;
  const STONE_HI = 0x6c7583;
  const LOG = 0x7d5639;
  const LOG_DARK = 0x523622;
  const SLATE = 0x3b4250;
  const SNOW = 0xf2f5fc;
  const GLOW = 0xffd782;
  const DOOR = 0x4b311f;

  // Deep stone foundation plinth so sloping snow never leaves floating corners
  box(b, -8.4, 8.4, -10, 0.5, -7.2, 7.8, STONE);
  // Warm timber walls and darker corner posts
  box(b, -7.6, 7.6, 0.5, 6.8, -6.4, 5.2, LOG);
  for (const sx of [-7.5, 7.5]) {
    for (const sz of [-6.3, 5.1]) {
      box(b, sx - 0.45, sx + 0.45, 0.5, 7.1, sz - 0.45, sz + 0.45, LOG_DARK);
    }
  }
  // Front wooden porch deck and overhang posts
  box(b, -7.8, 7.8, 0.25, 0.85, 5.2, 7.9, LOG_DARK);
  for (const sx of [-6.8, 6.8]) {
    box(b, sx - 0.35, sx + 0.35, 0.85, 6.9, 7.0, 7.7, LOG_DARK);
  }
  // Gable triangular end walls (front z = 5.2, back z = -6.4)
  for (const [z, away] of [
    [5.22, [0, 8, -4]],
    [-6.42, [0, 8, 4]],
  ]) {
    b.quad(
      [-7.6, 6.8, z],
      [7.6, 6.8, z],
      [0, 12.6, z],
      [0, 12.6, z],
      LOG,
      away
    );
  }
  // Steep pitched roof eaves + thick cozy snow blanket on both slopes
  const z0 = -7.6;
  const z1 = 8.6;
  const eaveX = 9.4;
  const eaveY = 5.7;
  const peakY = 13.0;
  for (const side of [-1, 1]) {
    const sx = side * eaveX;
    // Dark slate soffit underside (facing down)
    b.quad(
      [0, peakY - 0.55, z0],
      [0, peakY - 0.55, z1],
      [sx, eaveY - 0.55, z1],
      [sx, eaveY - 0.55, z0],
      SLATE,
      [0, 18, 0]
    );
    // Thick snow cap over the roof slope (facing up)
    b.quad(
      [0, peakY + 0.45, z0 - 0.15],
      [0, peakY + 0.45, z1 + 0.15],
      [sx * 1.02, eaveY + 0.35, z1 + 0.15],
      [sx * 1.02, eaveY + 0.35, z0 - 0.15],
      SNOW,
      [0, 5, 0]
    );
    // Roof edge fascia (front, back, and outer eave)
    for (const [zf, away] of [
      [z1 + 0.15, [0, 8, -2]],
      [z0 - 0.15, [0, 8, 2]],
    ]) {
      b.quad(
        [0, peakY - 0.55, zf],
        [sx, eaveY - 0.55, zf],
        [sx * 1.02, eaveY + 0.35, zf],
        [0, peakY + 0.45, zf],
        SLATE,
        away
      );
    }
    b.quad(
      [sx, eaveY - 0.55, z0],
      [sx, eaveY - 0.55, z1],
      [sx * 1.02, eaveY + 0.35, z1 + 0.15],
      [sx * 1.02, eaveY + 0.35, z0 - 0.15],
      SNOW,
      [0, eaveY, 0]
    );
  }
  // Stone chimney with snow lip
  box(b, 3.4, 5.6, 8.2, 14.5, -4.4, -2.2, STONE_HI);
  box(b, 3.2, 5.8, 14.5, 15.05, -4.6, -2.0, SNOW);
  // Front door + warm amber windows (proud of walls to avoid coplanar z-fighting)
  box(b, -1.6, 1.6, 0.85, 5.3, 5.18, 5.45, DOOR);
  for (const wx of [-4.6, 4.6]) {
    box(b, wx - 1.25, wx + 1.25, 2.6, 4.9, 5.18, 5.42, LOG_DARK);
    box(b, wx - 1.0, wx + 1.0, 2.85, 4.65, 5.42, 5.52, GLOW);
  }
  for (const sx of [-1, 1]) {
    const x0 = sx < 0 ? -7.82 : 7.58;
    const x1 = sx < 0 ? -7.58 : 7.82;
    const g0 = sx < 0 ? -7.9 : 7.82;
    const g1 = sx < 0 ? -7.82 : 7.9;
    box(b, x0, x1, 2.6, 4.9, -2.1, 1.1, LOG_DARK);
    box(b, g0, g1, 2.85, 4.65, -1.85, 0.85, GLOW);
  }
  // Pair of bright skis leaning by the porch door
  beam(b, [-2.9, 0.85, 6.2], [-2.0, 5.4, 5.55], 0.18, 0x2aa7a0);
  beam(b, [-2.2, 0.85, 6.2], [-3.0, 5.4, 5.55], 0.18, 0xe0452e);
  return b.geometry();
}

/** A rustic alpine stone cairn and weathered trail pole with a bright wind
 *  pennant pointing down an inviting backcountry drop-in (+z); no pennant if
 *  `wild`. */
export function backcountryCairnModel(wild) {
  const b = new Builder();
  const ROCK_A = 0x626a77;
  const ROCK_B = 0x7a8391;
  const ROCK_C = 0x525a66;
  const WOOD = 0x6d482f;
  const SNOW = 0xf2f5fc;
  const FLAG = 0xe85a36;
  const STRIPE = 0xfff3dc;

  // Deep stacked stone cairn base so it sits firmly in sloping snow
  box(b, -2.0, 2.0, -4.5, 1.4, -1.9, 1.9, ROCK_C);
  box(b, -1.5, 1.6, 1.2, 2.7, -1.4, 1.5, ROCK_A);
  box(b, -1.0, 1.1, 2.5, 3.7, -1.0, 1.0, ROCK_B);
  box(b, -0.75, 0.85, 3.6, 4.15, -0.75, 0.85, SNOW);
  // Weathered timber pole rising out of the cairn
  box(b, -0.26, 0.26, -3.5, 12.6, -0.26, 0.26, WOOD);
  box(b, -0.36, 0.36, 12.6, 12.95, -0.36, 0.36, SNOW);
  if (wild) return b.geometry();
  // High-contrast coral-red & cream wind pennant pointing +z (down the line),
  // with offset planes so back/front faces and stripe never z-fight
  for (const side of [-1, 1]) {
    const fx = side * 0.03;
    const sx = side * 0.08;
    const away = [-side * 4, 10.8, 1];
    b.quad(
      [fx, 12.2, 0.26],
      [fx, 9.6, 0.26],
      [fx, 10.6, 4.8],
      [fx, 11.4, 4.8],
      FLAG,
      away
    );
    b.quad(
      [sx, 11.45, 0.28],
      [sx, 10.55, 0.28],
      [sx, 10.85, 3.3],
      [sx, 11.15, 3.3],
      STRIPE,
      away
    );
  }
  return b.geometry();
}
