// --- THE FERRY: ITS MODELS ---
// A little paddle steamer and the wooden landings it calls at, painted by
// corner for the small boats' material. +z is the bow, y 0 the waterline.
// The panes and the strings of bulbs are a second geometry, for the houses'
// window material, so they light up at dusk with the houses.
import * as THREE from 'three';
import {Builder} from './rail-models.js';

const WHITE = 0xf3ecdc;
const CREAM = 0xe9d9b4;
const RED = 0x9c3b32;
const GREEN = 0x2f5a47;
const DECK = 0xaa9c6c;
const WOOD = 0x7d5f45;
const DARK = 0x2b2826;
const BUFF = 0xd99a4a;
const ROOF = 0xd8cfbd;
const PILE = 0x6b5140;

/** Where things are on the ship (z from its middle, y from the water). */
export const FERRY_PARTS = {
  LENGTH: 150,
  FUNNEL: {y: 39, z: 3},
  LAMP: {y: 37, z: 47},
  WHEEL: {x: 14.5, y: 3.2, z: 0, r: 8.4},
  // Balls that make it solid: [x, y, z, radius]
  BALLS: [
    ...[-62, -44, -26, -8, 10, 28, 46, 62].map((z) => [0, 6, z, 12]),
    ...[-28, -12, 4, 20, 32].map((z) => [0, 17, z, 8]),
    [0, 32, 3, 5],
  ],
};

const SALOON = {w: 9.5, z0: -50, z1: 40, y0: 8, y1: 15};
const UPPER = {w: 6.6, z0: -30, z1: 20, y0: 16, y1: 22};
const BRIDGE = {w: 5.4, z0: 24, z1: 33, y0: 16, y1: 23.5};

export const box = (b, x0, x1, y0, y1, z0, z1, hex, top = hex) => {
  const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  const q = (p, r, s, t, h) => b.quad(p, r, s, t, h, c);
  q([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], top);
  q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], hex);
  for (const x of [x0, x1]) {
    q([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], hex);
  }
  for (const z of [z0, z1]) {
    q([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], hex);
  }
};
// A round post, tapering from r0 to r1, leaning back by `rake`
export const post = (b, x, z, y0, y1, r0, r1, hex, sides = 6, rake = 0) => {
  const at = (k, r, y, back) => {
    const a = (k / sides) * Math.PI * 2;
    return [x + Math.cos(a) * r, y, z + Math.sin(a) * r - back];
  };
  for (let k = 0; k < sides; k++) {
    b.quad(
      at(k, r0, y0, 0),
      at(k + 1, r0, y0, 0),
      at(k + 1, r1, y1, rake),
      at(k, r1, y1, rake),
      hex,
      [x, (y0 + y1) / 2, z - rake / 2]
    );
    b.quad(
      at(k, r1, y1, rake),
      at(k + 1, r1, y1, rake),
      [x, y1, z - rake],
      [x, y1, z - rake],
      hex,
      [x, y0, z]
    );
  }
};
// Half the hull's width along it, from -1 (stern) to 1 (bow)
const beam = (t) =>
  t > 0.2
    ? 11.5 * Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.2) / 0.8, 2.2)))
    : t < -0.6
      ? 11.5 * Math.sqrt(Math.max(0.02, 1 - Math.pow((-0.6 - t) / 0.402, 2.4)))
      : 11.5;
const sheer = (t) => 8 + 4.5 * Math.pow(Math.max(0, t), 3) + 1.4 * t * t;

function hull(b) {
  const N = 26;
  const Z = FERRY_PARTS.LENGTH / 2;
  const ring = (i) => {
    const t = -1 + (2 * i) / N;
    const w = beam(t);
    const top = sheer(t);
    const z = t * Z;
    // The bow rakes forward as it rises and the stern back, over the water,
    // and the sides draw in below
    const lean = (y) =>
      t > 0.7
        ? ((t - 0.7) / 0.3) * (y - 4) * 0.7
        : t < -0.8
          ? ((-0.8 - t) / 0.2) * (8 - y) * 1.1
          : 0;
    const p = (k, y) => [w * k, y, z + lean(y)];
    return [
      p(0.72, -3),
      p(0.93, 0.9),
      p(0.95, 1.7),
      p(1, top - 1.9),
      p(1.01, top),
      p(1.02, top + 1.5),
    ];
  };
  const PAINT = [RED, WHITE, GREEN, WHITE, WHITE];
  const mirror = (p) => [-p[0], p[1], p[2]];
  for (let i = 0; i < N; i++) {
    const a = ring(i);
    const c = ring(i + 1);
    const mid = [0, 3, (a[0][2] + c[0][2]) / 2];
    for (let k = 0; k < 5; k++) {
      const quad = [a[k], a[k + 1], c[k + 1], c[k]];
      b.quad(...quad, PAINT[k], mid);
      b.quad(...quad.map(mirror), PAINT[k], mid);
      // (the inside of the rail round the deck)
      if (k === 4) {
        b.quad(...quad, WHITE, mid, true);
        b.quad(...quad.map(mirror), WHITE, mid, true);
      }
    }
    b.quad(a[4], c[4], mirror(c[4]), mirror(a[4]), DECK, [0, -20, mid[2]]);
  }
  // The flat of the stern
  const s = ring(0);
  for (let k = 0; k < 5; k++) {
    b.quad(s[k], s[k + 1], mirror(s[k + 1]), mirror(s[k]), PAINT[k], [0, 3, 0]);
  }
}

// A railing round a deck: posts, a rail and a thin line below it
export function railing(b, w, z0, z1, y, middle = 0) {
  const bar = (x0, x1, za, zb) => {
    box(b, x0 - 0.12, x1 + 0.12, y + 2.5, y + 2.8, za - 0.12, zb + 0.12, WOOD);
    box(
      b,
      x0 - 0.07,
      x1 + 0.07,
      y + 1.3,
      y + 1.45,
      za - 0.07,
      zb + 0.07,
      WHITE
    );
  };
  for (const x of [middle - w, middle + w]) {
    bar(x, x, z0, z1);
    const n = Math.round((z1 - z0) / 6);
    for (let i = 0; i <= n; i++) {
      const z = z0 + ((z1 - z0) * i) / n;
      // (thinner than the rail they end in, so the two don't flicker)
      box(b, x - 0.1, x + 0.1, y, y + 2.6, z - 0.1, z + 0.1, WHITE);
    }
  }
  for (const z of [z0, z1]) bar(middle - w, middle + w, z, z);
}

// Panes in the side walls of a cabin, and optionally in its front and back
export function panes(b, g, c, y0, y1, each, width, ends = true) {
  const n = Math.floor((c.z1 - c.z0 - 3) / each);
  const start = (c.z0 + c.z1) / 2 - ((n - 1) * each) / 2;
  const pane = (at, across) => {
    const frame = (t, d, hex, into) => {
      const p = at(-across / 2 - t, y0 - t, d);
      const q = at(across / 2 + t, y0 - t, d);
      const r = at(across / 2 + t, y1 + t, d);
      const s = at(-across / 2 - t, y1 + t, d);
      into.quad(p, q, r, s, hex, at(0, (y0 + y1) / 2, -5));
    };
    frame(0.35, 0.06, WOOD, b);
    frame(0, 0.14, DARK, g);
  };
  for (let i = 0; i < n; i++) {
    const z = start + i * each;
    for (const s of [-1, 1]) {
      pane((a, y, d) => [s * (c.w + d), y, z + a], width);
    }
  }
  if (!ends) return;
  const across = Math.floor((c.w * 2 - 1) / each);
  for (let i = 0; i < across; i++) {
    const x = (i - (across - 1) / 2) * each;
    pane((a, y, d) => [x + a, y, c.z1 + d], width);
    pane((a, y, d) => [x + a, y, c.z0 - d], width);
  }
}

// Bulbs of radius r on a wire sagging from one point to another
export function bulbs(b, g, from, to, sag, r = 0.7) {
  const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const n = Math.round(d / 4.2);
  const at = (i) => {
    const t = i / n;
    return [
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * t - sag * 4 * t * (1 - t),
      from[2] + (to[2] - from[2]) * t,
    ];
  };
  for (let i = 0; i < n; i++) {
    const p = at(i);
    const q = at(i + 1);
    const mid = [p[0] - 1, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    for (const toward of [false, true]) {
      b.quad(
        p,
        q,
        [q[0], q[1] + 0.12, q[2]],
        [p[0], p[1] + 0.12, p[2]],
        DARK,
        mid,
        toward
      );
    }
    if (i === 0) continue;
    bulb(g, p[0], p[1] + 0.3 - r * 1.15, p[2], r);
  }
}
export function bulb(g, x, y, z, r = 0.7) {
  const c = [x, y, z];
  const at = (row, k) => {
    const up = ((row - 1.5) * Math.PI) / 3;
    const a = (k / 6) * Math.PI * 2;
    const out = Math.cos(up) * r;
    return [
      x + Math.cos(a) * out,
      y + Math.sin(up) * r * 1.15,
      z + Math.sin(a) * out,
    ];
  };
  for (let row = 0; row < 3; row++) {
    for (let k = 0; k < 6; k++) {
      g.quad(
        at(row, k),
        at(row, k + 1),
        at(row + 1, k + 1),
        at(row + 1, k),
        0xffffff,
        c
      );
    }
  }
}

// The panes' geometry, all glass and no frame (as the train's). The bulbs
// (white here) are half trim, so by day they're pale rather than window blue.
export function glassGeometry(g) {
  const geo = g.geometry();
  const {color} = geo.attributes;
  const n = geo.attributes.position.count;
  const plain = (size, v) =>
    new THREE.BufferAttribute(new Float32Array(n * size).fill(v), size);
  geo.deleteAttribute('color');
  const mask = plain(1, 0);
  for (let i = 0; i < n; i++) if (color.getX(i) > 0.99) mask.setX(i, 0.5);
  geo.setAttribute('aTrimMask', mask);
  geo.setAttribute('aTrimColor', plain(3, 1));
  geo.setAttribute('aGlassUv', plain(2, 0.2));
  return geo;
}

/** The steamer: {body, glass, wheel}. */
export function ferryModel() {
  const b = new Builder();
  const g = new Builder();
  hull(b);
  const cabin = (c, hex, roof) => {
    box(b, -c.w, c.w, c.y0, c.y1, c.z0, c.z1, hex, roof);
  };
  cabin(SALOON, WHITE, DECK);
  cabin(UPPER, CREAM, ROOF);
  cabin(BRIDGE, WOOD, ROOF);
  // The promenade deck, out over the saloon, and the roofs' eaves
  box(b, -11.2, 11.2, 15, 16, -58, 46, WHITE, DECK);
  box(b, -7.6, 7.6, 22, 22.7, -32, 22, WHITE, ROOF);
  box(b, -6.4, 6.4, 23.5, 24.2, 23, 34.6, WHITE, ROOF);
  railing(b, 10.9, -57.6, 45.6, 16);
  for (const x of [-10.4, 10.4]) {
    for (const z of [-56, 44]) post(b, x, z, 8, 15, 0.35, 0.35, WHITE, 5);
  }
  // An awning over the stern, striped
  for (let i = 0; i < 6; i++) {
    const z = -57 + i * 4;
    box(b, -9, 9, 22, 22.4, z, z + 4, i % 2 ? WHITE : RED);
  }
  for (const x of [-8.6, 8.6]) {
    for (const z of [-56, -45]) post(b, x, z, 16, 22, 0.25, 0.25, WHITE, 5);
  }
  panes(b, g, SALOON, 10.2, 13.4, 4.6, 2.5);
  panes(b, g, UPPER, 17.8, 20.6, 4.3, 2.3);
  panes(b, g, BRIDGE, 19, 22, 3, 2.2);
  // Funnel
  const {FUNNEL} = FERRY_PARTS;
  post(b, 0, FUNNEL.z + 1.6, 22, 34.5, 2.7, 2.6, BUFF, 12, 1.2);
  post(b, 0, FUNNEL.z + 0.4, 34.5, FUNNEL.y, 2.75, 2.85, DARK, 12, 0.4);
  // Paddle boxes: a round-topped drum each side, painted as a rising sun
  const {WHEEL} = FERRY_PARTS;
  const R = 10.5;
  const M = 12;
  for (const s of [-1, 1]) {
    const x0 = s * 10.8;
    const x1 = s * 18.4;
    const c = [s * 14.5, 4, WHEEL.z];
    const rim = (k, r = R) => {
      const a = (k / M) * Math.PI;
      return [5 + Math.sin(a) * r, WHEEL.z + Math.cos(a) * r];
    };
    for (let k = 0; k < M; k++) {
      const [ya, za] = rim(k);
      const [yb, zb] = rim(k + 1);
      b.quad([x0, ya, za], [x1, ya, za], [x1, yb, zb], [x0, yb, zb], GREEN, c);
      const [yc, zc] = rim(k, 3);
      const [yd, zd] = rim(k + 1, 3);
      b.quad(
        [x1, ya, za],
        [x1, yb, zb],
        [x1, yd, zd],
        [x1, yc, zc],
        k % 2 ? WHITE : RED,
        c
      );
      b.quad([x1, yc, zc], [x1, yd, zd], [x1, 5, 0], [x1, 5, 0], BUFF, c);
    }
    // The guards the boxes stand on, tapering into the hull
    const y = 5;
    for (const e of [-1, 1]) {
      b.quad(
        [x0, y, e * R],
        [x1, y, e * R],
        [x0, y, e * 24],
        [x0, y, e * 24],
        DECK,
        [c[0], 0, e * 15]
      );
      b.quad(
        [x1, y, e * R],
        [x0, y, e * 24],
        [x0, y - 1, e * 24],
        [x1, y - 1, e * R],
        WHITE,
        [x0, y, 0]
      );
    }
  }
  // Masts, and bulbs from the bow over them to the stern
  post(b, 0, 48, 10, 40, 0.55, 0.3, WOOD, 6);
  post(b, 0, -40, 16, 38, 0.5, 0.3, WOOD, 6);
  bulbs(b, g, [0, 15, 76], [0, 39.5, 48], 2);
  bulbs(b, g, [0, 39.5, 48], [0, 38, 5], 5);
  bulbs(b, g, [0, 38, 1], [0, 37.5, -40], 5);
  bulbs(b, g, [0, 37.5, -40], [0, 12, -74], 2);
  // Along the promenade deck's sides too, between poles on its rail. You may
  // sit close by (FERRY_SEATS), so these are small
  const POLES = 6;
  for (const x of [-10.9, 10.9]) {
    const pole = (i) => 45.6 - (i / POLES) * 103.2;
    for (let i = 0; i <= POLES; i++) {
      post(b, x, pole(i), 18.7, 20.9, 0.09, 0.07, WOOD, 6);
      if (i === POLES) break;
      bulbs(b, g, [x, 20.7, pole(i)], [x, 20.7, pole(i + 1)], 0.45, 0.42);
    }
  }
  // A paddle wheel, on its axle at its middle
  const w = new Builder();
  const blades = 10;
  for (let k = 0; k < blades; k++) {
    const m = new THREE.Matrix4().makeRotationX((k / blades) * Math.PI * 2);
    const blade = new Builder();
    box(blade, -3.2, 3.2, WHEEL.r - 2.8, WHEEL.r, -0.2, 0.2, RED);
    for (const x of [-2.6, 2.6]) {
      box(blade, x - 0.2, x + 0.2, 0, WHEEL.r - 1, -0.25, 0.25, DARK);
    }
    w.model(blade.geometry(false), m);
  }
  return {body: b.geometry(), glass: glassGeometry(g), wheel: w.geometry()};
}

/** Where you can sit on deck (ferry-ride.js), each {x, y, z, yaw (0 to the
 *  bow), pitch}: at the bow, and under the awning at the stern. */
export const FERRY_SEATS = [
  {x: -3.4, y: 20.4, z: 38.6, yaw: -0.16, pitch: 0.02},
  {x: 3.2, y: 20.4, z: -42.6, yaw: Math.PI - 0.16, pitch: -0.02},
];

// The tables by the seats: [x, z], a lantern on each
const TABLES = [
  [-5.3, 42.9],
  [5.2, -46.9],
];

/** The awning from beneath, with the sun coming through it, and the lanterns'
 *  glass (their light is painted on: ferry-ride.js). */
export function awningLining() {
  const b = new Builder();
  const at = (x, z) => [x, 21.95, z];
  for (let i = 0; i < 6; i++) {
    const z = -57 + i * 4;
    const hex = i % 2 ? 0xf0e4c8 : 0xc4665a;
    for (const [x0, x1] of [
      [-9, 0],
      [0, 9],
    ]) {
      const from = [0, 30, z];
      b.quad(at(x0, z), at(x1, z), at(x1, z + 4), at(x0, z + 4), hex, from);
    }
  }
  // A scalloped edge, hanging
  for (let k = 0; k < 12; k++) {
    const x = -9 + k * 1.5;
    const hex = k % 2 ? 0xf0e4c8 : 0xc4665a;
    for (const toward of [false, true]) {
      b.quad(
        [x, 22.3, -57.05],
        [x + 1.5, 22.3, -57.05],
        [x + 1.1, 21.1, -57.05],
        [x + 0.4, 21.1, -57.05],
        hex,
        [x, 21, 0],
        toward
      );
    }
  }
  // (brighter than white, so they glow in the dimmer light after dark)
  const from = b.col.length;
  for (const [x, z] of TABLES) {
    post(b, x + 0.35, z - 0.2, 18.45, 19.15, 0.26, 0.26, 0xffffff, 6);
  }
  for (let i = from; i < b.col.length; i += 3) {
    b.col.splice(i, 3, 2.5, 1.9, 0.95);
  }
  return b.geometry(false);
}

// The benches: [x, z, which way they face along z], and the awning's shade
const BENCHES = [
  [-3.4, 38.2, 1],
  [5.2, 38.2, 1],
  [3.2, -42.2, -1],
  [-4.6, -42.2, -1],
];
const BENCH_HALF = 3.1;
const AWNING = {X: 9, Z: [-57, -33], SHADE: 0.85};
const underAwning = (x, z) =>
  Math.abs(x) < AWNING.X && z > AWNING.Z[0] && z < AWNING.Z[1];

/** What's on the open deck, for when you're sitting there. Its shade is
 *  painted on: the sun's shadows are far too coarse for anything this small
 *  (2 units a dot, and 5 off), and flickered on it. `light` brightens it, for
 *  the dimmer light of low poly. */
export function ferryDeck(light = 1) {
  const b = new Builder();
  const Y = 16;
  // Planks, over the plain deck
  const planks = (z0, z1) => {
    const each = 0.8;
    for (let i = 0; i < 28; i++) {
      const x = -11.2 + i * each;
      const hex = [0x9c8f70, 0x948768, 0xa39677][(i * 7) % 3];
      const mid = x + each / 2;
      const under = BENCHES.filter(([at]) => Math.abs(mid - at) < BENCH_HALF)
        .map(([, z, way]) => [z - way * 1.3, z + way * 0.9])
        .map(([p, q]) => [Math.min(p, q), Math.max(p, q)]);
      const cuts = [z0, z1, ...AWNING.Z, ...under.flat()]
        .filter((z) => z >= z0 && z <= z1)
        .sort((p, q) => p - q);
      for (let k = 1; k < cuts.length; k++) {
        const [from, to] = [cuts[k - 1], cuts[k]];
        const start = b.col.length;
        box(b, x + 0.05, x + each - 0.05, Y, Y + 0.12, from, to, hex);
        const z = (from + to) / 2;
        const shade =
          (under.some(([p, q]) => z > p && z < q) ? 0.62 : 1) *
          (underAwning(mid, z) ? AWNING.SHADE : 1);
        for (let c = start; c < b.col.length; c++) b.col[c] *= shade;
      }
    }
    // (short of the planks' ends, so the two don't flicker)
    box(b, -11.2, 11.2, Y, Y + 0.05, z0 + 0.1, z1 - 0.1, 0x4d4335);
  };
  planks(33, 46);
  planks(-58, -30);
  const planked = b.pos.length;
  // A slatted bench on iron legs, facing +z or -z, its middle at (x, z)
  const bench = (x, z, way) => {
    const w = BENCH_HALF;
    for (const d of [-0.75, -0.1, 0.55]) {
      const at = z + d * way;
      box(b, x - w, x + w, Y + 1.75, Y + 1.95, at - 0.28, at + 0.28, WOOD);
    }
    for (const up of [2.5, 3.25]) {
      const at = z - way * (1.1 + (up - 2.5) * 0.22);
      const y = Y + up;
      box(b, x - w, x + w, y, y + 0.55, at - 0.1, at + 0.1, WOOD);
    }
    for (const s of [-1, 1]) {
      const at = x + s * (w - 0.45);
      const back = z - way * 1.0;
      box(b, at - 0.12, at + 0.12, Y, Y + 3.7, back - 0.12, back + 0.12, GREEN);
      const front = z + way * 0.7;
      const y = Y + 1.75;
      box(b, at - 0.12, at + 0.12, Y, y, front - 0.12, front + 0.12, GREEN);
      const [z0, z1] = [Math.min(back, front), Math.max(back, front)];
      box(b, at - 0.12, at + 0.12, Y + 2.6, Y + 2.8, z0, z1, GREEN);
    }
  };
  // A little table with a mug and a storm lantern
  const table = (x, z) => {
    post(b, x, z, Y, Y + 0.7, 0.75, 0.2, GREEN, 6);
    post(b, x, z, Y + 0.7, Y + 2.1, 0.16, 0.16, GREEN, 6);
    post(b, x, z, Y + 2.1, Y + 2.3, 0.95, 0.95, WOOD, 14);
    post(b, x - 0.35, z + 0.3, Y + 2.3, Y + 2.85, 0.24, 0.26, RED, 8);
    post(b, x - 0.35, z + 0.3, Y + 2.8, Y + 2.86, 0.19, 0.19, 0x4a2f20, 8);
    post(b, x + 0.35, z - 0.2, Y + 2.3, Y + 2.45, 0.3, 0.3, DARK, 6);
    post(b, x + 0.35, z - 0.2, Y + 2.45, Y + 3.15, 0.24, 0.24, 0xffd98a, 6);
    post(b, x + 0.35, z - 0.2, Y + 3.15, Y + 3.45, 0.3, 0.1, DARK, 6);
  };
  for (const at of BENCHES) bench(...at);
  table(...TABLES[0]);
  table(...TABLES[1]);
  // Lifebuoys on the rail, white with red bands
  const ring = (x, y, z) => {
    const n = 16;
    const m = 6;
    const at = (i, k) => {
      const a = (i / n) * Math.PI * 2;
      const c = (k / m) * Math.PI * 2;
      const r = 1.05 + Math.cos(c) * 0.27;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r, z + Math.sin(c) * 0.24];
    };
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      const mid = [x + Math.cos(a) * 1.05, y + Math.sin(a) * 1.05, z];
      const hex = i % 4 === 0 ? RED : WHITE;
      for (let k = 0; k < m; k++) {
        b.quad(
          at(i, k),
          at(i + 1, k),
          at(i + 1, k + 1),
          at(i, k + 1),
          hex,
          mid
        );
      }
    }
  };
  ring(6.6, Y + 1.7, 45.1);
  ring(-6.8, Y + 1.7, -57);
  // A coil of rope and a chest by the bow rail
  for (let k = 0; k < 3; k++) {
    post(
      b,
      8.6,
      41.5,
      Y + k * 0.35,
      Y + k * 0.35 + 0.35,
      1.2 - (k % 2) * 0.1,
      1.2 - (k % 2) * 0.1,
      0xcbb383,
      10
    );
  }
  box(b, -10, -7, Y, Y + 1.7, 42, 44, GREEN);
  box(b, -10.1, -6.9, Y + 1.7, Y + 1.95, 41.9, 44.1, WOOD);
  // The ensign at the stern, on the breeze
  post(b, 6.4, -57.4, Y, Y + 9, 0.16, 0.1, WOOD, 6);
  const wave = (k) => Math.sin(k * 1.5) * 0.35 * (k / 5);
  for (let k = 0; k < 5; k++) {
    for (const [lo, hi, hex] of [
      [5.4, 6.4, RED],
      [6.4, 7.5, WHITE],
      [7.5, 8.6, 0x2b4a7a],
    ]) {
      const sag = (j) => Y - j * 0.12;
      for (const toward of [false, true]) {
        b.quad(
          [6.4 + wave(k), sag(k) + lo, -57.5 - k * 0.8],
          [6.4 + wave(k + 1), sag(k + 1) + lo, -58.3 - k * 0.8],
          [6.4 + wave(k + 1), sag(k + 1) + hi, -58.3 - k * 0.8],
          [6.4 + wave(k), sag(k) + hi, -57.5 - k * 0.8],
          hex,
          [0, Y, -58],
          toward
        );
      }
    }
  }
  for (let i = planked; i < b.pos.length; i += 3) {
    if (!underAwning(b.pos[i], b.pos[i + 2])) continue;
    for (let k = 0; k < 3; k++) b.col[i + k] *= AWNING.SHADE;
  }
  b.col = b.col.map((c) => Math.min(1, c * light));
  return b.geometry();
}

/** Boxes that cast the ship's shadow: [width, height, length, y, z]. */
export const FERRY_BOXES = [
  [22, 9, 118, 4, -4],
  [36, 12, 21, 9, 0],
  [21, 8, 100, 12, -5],
  [13, 8, 62, 19, 1],
  [5.5, 17, 5.5, 30, 3],
];

// How a landing lies: +z out from the shore, y 0 the water
export const LANDING = {TOP: 5, HEAD: 46, DEPTH: 26, WIDTH: 11};
/** A wooden landing `length` long: {body, glass}. */
export function landingModel(length) {
  const b = new Builder();
  const g = new Builder();
  const {TOP, HEAD, DEPTH, WIDTH} = LANDING;
  const h = HEAD / 2;
  const w = WIDTH / 2;
  const neck = length - DEPTH;
  // Planks, in two browns
  const planks = (half, z0, z1) => {
    const n = Math.round((z1 - z0) / 5);
    for (let i = 0; i < n; i++) {
      const at = (k) => z0 + ((z1 - z0) * k) / n;
      box(
        b,
        -half,
        half,
        TOP - 1,
        TOP,
        at(i),
        at(i + 1),
        WOOD,
        i % 2 ? DECK : 0x9a8c5e
      );
    }
  };
  planks(w, -14, neck);
  planks(h, neck, length);
  for (let z = 6; z < neck; z += 16) {
    for (const x of [-w + 0.6, w - 0.6]) {
      post(b, x, z, -26, TOP + 0.6, 0.8, 0.8, PILE, 6);
    }
  }
  for (const x of [-h, -h / 3, h / 3, h]) {
    for (const z of [neck + 1, length]) {
      post(b, x, z, -26, TOP + 2, 1, 1, PILE, 6);
    }
  }
  // Rails and lamps along the way out
  for (const s of [-1, 1]) {
    const x = s * (w - 0.3);
    box(b, x - 0.15, x + 0.15, TOP + 2.6, TOP + 2.9, -10, neck, WHITE);
    for (let z = -10; z <= neck; z += 8) {
      box(b, x - 0.15, x + 0.15, TOP, TOP + 2.7, z - 0.15, z + 0.15, WHITE);
    }
  }
  const lamps = [];
  const lampPost = (x, z) => {
    post(b, x, z, TOP, TOP + 10, 0.35, 0.25, GREEN, 6);
    box(b, x - 1, x + 1, TOP + 11.6, TOP + 12, z - 1, z + 1, GREEN);
    bulb(g, x, TOP + 10.8, z, 0.95);
    lamps.push([x, TOP + 10.8, z]);
  };
  for (let z = 4; z < neck; z += 32) lampPost(-w + 0.4, z);
  lampPost(-h + 2, length - 2);
  lampPost(h - 2, length - 2);
  // A waiting room with a pitched roof
  const c = {w: 7.5, z0: neck + 3, z1: neck + 15, y0: TOP, y1: TOP + 8.5};
  box(b, -c.w, c.w, c.y0, c.y1, c.z0, c.z1, WHITE);
  panes(b, g, c, TOP + 3, TOP + 6, 3.6, 2.1);
  const E = c.w + 1.4;
  const mid = (c.z0 + c.z1) / 2;
  const z0 = c.z0 - 1.6;
  const z1 = c.z1 + 1.6;
  const ridge = c.y1 + 5;
  const under = [0, c.y0, mid];
  for (const z of [z0, z1]) {
    b.quad(
      [-E, c.y1, z],
      [E, c.y1, z],
      [0, ridge, mid],
      [0, ridge, mid],
      GREEN,
      under
    );
  }
  for (const x of [-E, E]) {
    b.quad(
      [x, c.y1, z0],
      [x, c.y1, z1],
      [0, ridge, mid],
      [0, ridge, mid],
      0x3a6a55,
      under
    );
  }
  return {body: b.geometry(), glass: glassGeometry(g), lamps};
}
