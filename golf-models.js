// --- GOLF: THE MODELS ---
// The hole golf-logic.js lays out, as it's mown and raked, with its flag, and
// the golfer you play, jointed like the skier (ski-models.js) and posed by
// the swing. All painted by corner, for the small boats' material.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {Builder} from './rail-models.js';
import {joint, loft} from './ski-models.js';
import {cliffAt, inland} from './golf-island.js';
import {
  GOLF,
  blobRadius,
  fairwayHalf,
  fromHole,
  holeHeight,
  middleAt,
  outsideBlob,
  outsideHole,
  pathAt,
} from './golf-logic.js';

const BRIGHT = 0xffffff;
const LEAF = 0x6d9f47; // (under the flowers)
// How each look is painted (COURSES in golf-logic.js)
const MEADOW = {
  ROUGH: [0x4e7f37, 0x518238, 0x4c7c36, 0x54853a],
  SEMI: [0x669a43, 0x5f9240], // The first cut, along the fairway
  FAIRWAY: [0x8fc45c, 0x76ab4a],
  APRON: 0x7fb352,
  GREEN: [0x9ccf69, 0x95c963],
  TEE: [0x7fb150],
  SAND: [0xecdcae, 0xe6d4a2],
  LIP: 0x6d9f47,
  WATER: [0x2b7ca6, 0x3189b0, 0x3f9cbd, 0x74c6cf],
  SHORE: 0xd9cb9a,
  PATH: [0xd8c7a0, 0xd0bd94],
  PAD: 0x4f9a4c,
  PETALS: [0xf26d8d, 0xffd257, 0xfaf6ee, 0xb77be0, 0xf08a3c],
};
const LOOKS = {
  meadow: MEADOW,
  island: MEADOW,
  desert: {
    ...MEADOW,
    ROUGH: [0xcc9a54, 0xcf9d57, 0xc99650, 0xd1a05b],
    SEMI: [0x86a04c, 0x7f994a],
    SAND: [0xf6e8c4, 0xf1e0b6],
    LIP: 0xb98a56,
    WATER: [0x1f8f9c, 0x27a0a8, 0x3bb5b4, 0x86d9cc],
    SHORE: 0xe9d4a0,
    PATH: [0xa9714a, 0xa06a45],
    PETALS: [0xf0447a, 0xff9d3b, 0xffd257, 0xe85fb0, 0xf6f0e2],
  },
  snow: {
    ...MEADOW,
    ROUGH: [0xbcc7d4, 0xb8c3d1, 0xc0cad6, 0xb5c1cf],
    SEMI: [0xa9c1a8, 0xa1baa1],
    FAIRWAY: [0x7fb27a, 0x6ea36d],
    APRON: 0x79ab74,
    GREEN: [0x8cc086, 0x84b97f],
    TEE: [0x79ab74],
    LIP: 0xb2bfce,
    WATER: [0xa9d3e6, 0xb4dbea, 0xc2e4ef, 0xe2f3f8], // (ice)
    SHORE: 0xf4f8fb,
    PATH: [0xb9a88f, 0xb19f86],
    PAD: null,
    PETALS: [0xd8344a, 0xf4f6fa, 0xe4566a],
  },
};

// --- THE HOLE ---
/** The ground as you see it, measured from the tee ({x, z} of the hole, and
 *  0 in height), as a geometry. */
export function holeModel(hole) {
  const b = new Builder();
  const {length, green, tee, bunkers, ponds, beds} = hole;
  const {ROUGH, SEMI, FAIRWAY, APRON, GREEN, TEE, SAND} = LOOKS[hole.look];
  const {LIP, WATER, SHORE, PATH, PAD, PETALS} = LOOKS[hole.look];
  const patches = [tee, green, ...bunkers, ...ponds];
  const _p = {};
  const put = (s, c, lift = 0) => {
    const {x, z} = fromHole(hole, s, c, _p);
    return [x - hole.x, holeHeight(hole, s, c) + lift, z - hole.z];
  };
  const quad = (p, q, r, s, color) =>
    b.quad(p, q, r, s, color, [p[0], p[1] - 50, p[2]]);
  const tri = (p, q, r, color) =>
    b.tri(p, q, r, color, [p[0], p[1] - 50, p[2]]);

  // Rough and fairway: rows across, their corners along the fairway's edges.
  // It dips under the greens and so on, which are laid over it
  const DS = 12.5;
  const {island} = hole;
  // (on the island as far as its cliffs, and down them)
  const edge = GOLF.WIDE + GOLF.WANDER + (island ? 135 : 58);
  const SIDE = island ? 13 : 7;
  const from = -Math.ceil((GOLF.BEHIND + edge) / DS);
  const to = Math.ceil((length + GOLF.PAST + edge) / DS);
  const shares = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
  const rows = [];
  for (let i = from; i <= to; i++) {
    const s = i * DS;
    const half = fairwayHalf(hole, s);
    const middle = middleAt(hole, s);
    const across = [];
    for (let k = 0; k <= SIDE; k++) {
      across.push(-edge + ((edge - half) * k) / SIDE);
    }
    if (half > 1) for (const f of shares.slice(1, -1)) across.push(half * f);
    else for (let k = 0; k < 7; k++) across.push(0);
    for (let k = 0; k <= SIDE; k++) {
      across.push(half + ((edge - half) * k) / SIDE);
    }
    rows.push(
      across.map((a) => {
        const c = middle + a;
        const {x, z} = fromHole(hole, s, c, _p);
        let lift = 0;
        for (const p of patches) {
          const d = outsideBlob(p, s, c);
          if (ponds.includes(p)) {
            if (d < 21) lift = Math.min(lift, -1.3);
          } else if (bunkers.includes(p)) {
            if (d < 10) lift = Math.min(lift, -2.8);
          } else if (d < -2) {
            lift = Math.min(lift, -1.3);
          }
        }
        const p = put(s, c, lift);
        p.out = outsideHole(hole, x, z) > 24;
        return p;
      })
    );
  }
  rows.forEach((row, i) => {
    const next = rows[i + 1];
    if (!next) return;
    for (let k = 0; k < row.length - 1; k++) {
      const corners = [row[k], row[k + 1], next[k + 1], next[k]];
      if (corners.every((p) => p.out)) continue;
      const mown = k >= SIDE && k < row.length - SIDE - 1;
      const half = fairwayHalf(hole, (from + i) * DS);
      const semi = half > 1 && (k === SIDE - 1 || k === row.length - SIDE - 1);
      quad(
        ...corners,
        mown
          ? FAIRWAY[((i >> 1) + (k > SIDE + 3 ? 1 : 0)) % 2]
          : semi
            ? SEMI[(i >> 1) % 2]
            : ((island && shoreColor(hole, corners, i + k)) ??
              ROUGH[(i * 7 + k * 5 + ((i * k) % 3)) % ROUGH.length])
      );
    }
  });

  // The rest in rings: how far out each reaches (as a share of its radius,
  // and past it), and its color
  const hazards = [...bunkers, ...ponds];
  const blob = (p, rings, sides) => {
    const at = ([share, past, lift], k) => {
      const a = (k / sides) * Math.PI * 2;
      const r = blobRadius(p, a) * share + past;
      const vs = p.s + Math.cos(a) * r;
      const vc = p.c + Math.sin(a) * r;
      // Tuck outer grass lips down if they reach into a neighboring bunker or pond
      let l = lift;
      if (
        past > 0 &&
        hazards.some((o) => o !== p && outsideBlob(o, vs, vc) < 0)
      ) {
        l = Math.min(l, -1.6);
      }
      return put(vs, vc, l);
    };
    for (let i = 1; i < rings.length; i++) {
      for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides;
        const [inner, outer] = [rings[i - 1], rings[i]];
        const colors = rings[i][3];
        quad(
          at(inner, k),
          at(outer, k),
          at(outer, j),
          at(inner, j),
          colors[(k + i) % colors.length]
        );
      }
    }
  };
  const L = 0.12;
  blob(
    green,
    [
      [0, 0, L],
      ...[0.14, 0.28, 0.42, 0.56, 0.7, 0.85, 1].map((r) => [r, 0, L, GREEN]),
      [1, 7, L, [APRON]],
      [1, 14, L, [APRON]],
      [1, 20, -0.9, [ROUGH[1]]],
    ],
    40
  );
  blob(
    tee,
    [
      [0, 0, L],
      [0.5, 0, L, TEE],
      [1, 0, L, TEE],
      [1, 5, -0.6, [ROUGH[1]]],
    ],
    24
  );
  for (const p of bunkers) {
    blob(
      p,
      [
        [0, 0, L],
        [0.35, 0, L, SAND],
        [0.7, 0, L, SAND],
        [1, 0, L, SAND],
        [1, 4, L + 0.1, [LIP]],
        [1, 10, L, [LIP]],
        [1, 15, -0.8, [ROUGH[1]]],
      ],
      28
    );
  }
  for (const p of ponds) {
    blob(
      p,
      [
        [0, 0, 0],
        [0.55, 0, 0, [WATER[0]]],
        [0.8, 0, 0, [WATER[1]]],
        [0.94, 0, 0, [WATER[2]]],
        [1, 0, 0, [WATER[3]]],
        [1, 4, 0.12, [SHORE]],
        [1, 11, 0.12, [LIP]],
        [1, 22, 0.1, [SEMI[1]]],
        [1, 29, -0.7, [ROUGH[1]]],
      ],
      34
    );
    if (!PAD) {
      cracks(p, quad, put);
      continue;
    }
    // Lily pads by its banks, some in flower
    for (let k = 0; k < 9; k++) {
      const a = p.p + k * 2.4;
      const r =
        blobRadius(p, a) * (0.66 + 0.2 * Math.abs(Math.sin(k * 5 + p.q)));
      const at = [p.s + Math.cos(a) * r, p.c + Math.sin(a) * r];
      const size = 1.5 + 0.9 * Math.abs(Math.sin(k * 3.3 + p.p));
      const rim = (j) => {
        const u = a + (j / 7) * Math.PI * 2;
        const [ds, dc] = [Math.cos(u) * size, Math.sin(u) * size];
        return put(at[0] + ds, at[1] + dc, 0.22);
      };
      const middle = put(...at, 0.24);
      for (let j = 0; j < 6; j++) tri(middle, rim(j), rim(j + 1), PAD);
      if (k % 3 === 0) tuft(b, put(...at, 0.2), 0.9, 1.1, PETALS[0]);
    }
  }
  // The path, where nothing's in its way
  const STEP = 9;
  for (let s = 0; s < length + 10; s += STEP) {
    const ends = [s, s + STEP].map((s) => {
      const c = pathAt(hole, s);
      const {x, z} = fromHole(hole, s, c, _p);
      return {
        s,
        c,
        ok:
          outsideHole(hole, x, z) < -9 &&
          patches.every(
            (p) => outsideBlob(p, s, c) > (ponds.includes(p) ? 5 : 11)
          ),
      };
    });
    if (!ends[0].ok || !ends[1].ok) continue;
    const [p, q] = ends;
    for (const at of [-1, 1]) {
      const [near, far] = [at * 0.01, at * 2.6];
      const lift = 0.2;
      quad(
        put(p.s, p.c + near, lift),
        put(p.s, p.c + far, lift),
        put(q.s, q.c + far, lift),
        put(q.s, q.c + near, lift),
        PATH[(s / STEP) % 2]
      );
    }
  }
  // Flowers either side of the tee
  for (const p of beds) {
    for (let k = 0; k < 56; k++) {
      const a = k * 2.4 + p.p;
      const r = blobRadius(p, a) * Math.sqrt((k + 0.5) / 56);
      const at = put(p.s + Math.cos(a) * r, p.c + Math.sin(a) * r, -0.1);
      const color = PETALS[Math.floor(k * 1.7 + p.q) % PETALS.length];
      tuft(b, at, 0.7, 1.4 + 0.5 * Math.sin(k * 2.1), color);
    }
  }
  return b.geometry();
}

// The island's sand and its cliffs, or null where it's grass
const BEACH = [0xe6d9a8, 0xe0d29e];
const ROCK = [0x8d7b68, 0x7f6e5d, 0x9a8875, 0x86745f];
function shoreColor(hole, corners, n) {
  const x = hole.x + (corners[0][0] + corners[2][0]) / 2;
  const z = hole.z + (corners[0][2] + corners[2][2]) / 2;
  const high = corners.map((p) => p[1]);
  const cliff = cliffAt(x, z);
  if (cliff > 0.2 && Math.max(...high) - Math.min(...high) > 13) {
    return ROCK[(n * 5) % ROCK.length];
  }
  return cliff < 0.3 && inland(x, z) < 58 ? BEACH[n % 2] : null;
}

// White lines wandering out across a frozen pond
function cracks(pond, quad, put) {
  for (let k = 0; k < 5; k++) {
    let a = pond.p + k * 1.26;
    let [s, c] = [pond.s, pond.c];
    for (let i = 0; i < 6; i++) {
      a += Math.sin(k * 7 + i * 4.3 + pond.q) * 0.6;
      const long = Math.min(pond.a, pond.b) * 0.15;
      const [ds, dc] = [Math.cos(a) * long, Math.sin(a) * long];
      const w = 0.3 / (1 + i * 0.4) / long;
      quad(
        put(s - dc * w, c + ds * w, 0.1),
        put(s + dc * w, c - ds * w, 0.1),
        put(s + ds + dc * w, c + dc - ds * w, 0.1),
        put(s + ds - dc * w, c + dc + ds * w, 0.1),
        0xf7fcff
      );
      s += ds;
      c += dc;
    }
  }
}

// A little pointed clump at `at`, green under its flowers
function tuft(b, at, r, high, color) {
  const ring = (k, share, up) => {
    const a = (k / 5) * Math.PI * 2;
    return [
      at[0] + Math.cos(a) * r * share,
      at[1] + up,
      at[2] + Math.sin(a) * r * share,
    ];
  };
  const from = [at[0], at[1] - 1, at[2]];
  const top = [at[0], at[1] + high, at[2]];
  for (let k = 0; k < 5; k++) {
    const [p, q] = [ring(k, 1, high * 0.5), ring(k + 1, 1, high * 0.5)];
    b.quad(ring(k, 0.7, 0), ring(k + 1, 0.7, 0), q, p, LEAF, from);
    b.tri(p, q, top, color, from);
  }
}

// --- THE TREES ---
/** The kinds each look has (`kind` of a hole's trees): how tall they
 *  are, how wide their crown is, how far up it starts, and their model. */
export const WOODS = {
  meadow: [
    {HIGH: 40, CROWN: 11, LOW: 14, model: leafyTree},
    {HIGH: 48, CROWN: 11, LOW: 9, model: () => pineTree()},
  ],
  island: [
    {HIGH: 40, CROWN: 11, LOW: 14, model: leafyTree},
    {HIGH: 48, CROWN: 11, LOW: 9, model: () => pineTree()},
    {HIGH: 40, CROWN: 12, LOW: 28, model: palmTree},
  ],
  desert: [
    {HIGH: 40, CROWN: 12, LOW: 28, model: palmTree},
    {HIGH: 25, CROWN: 6, LOW: 25, model: saguaro},
  ],
  snow: [
    {HIGH: 48, CROWN: 11, LOW: 9, model: () => pineTree(true)},
    {HIGH: 40, CROWN: 8, LOW: 18, model: bareBirch},
  ],
};
const BARK = 0x6e4f38;
const LEAVES = [0x4f8d3b, 0x5c9c42, 0x6bab4b];
const NEEDLES = [0x2f6a45, 0x387550, 0x43835a];

/** A round, leafy tree standing at the origin. */
export function leafyTree() {
  const b = new Builder();
  trunk(b, 1.5, 20);
  for (const [x, y, z, r, k] of [
    [0, 26, 0, 10.5, 1],
    [5.5, 21, 3.5, 7.8, 0],
    [-3, 32.5, -2, 7.6, 2],
  ]) {
    const ball = new THREE.IcosahedronGeometry(r, 0);
    // (a little lumpy)
    const at = ball.attributes.position;
    for (let i = 0; i < at.count; i++) {
      const [px, py, pz] = [at.getX(i), at.getY(i), at.getZ(i)];
      const m = 1 + 0.09 * Math.sin(px * 1.3 + py * 0.9 + pz * 1.7 + k);
      at.setXYZ(i, px * m, py * m * 0.88, pz * m);
    }
    ball.computeVertexNormals();
    paint(ball, LEAVES[k]);
    b.model(ball, new THREE.Matrix4().makeTranslation(x, y, z));
  }
  return b.geometry();
}

/** A pine standing at the origin, snow on its branches if it's `snowy`. */
export function pineTree(snowy = false) {
  const b = new Builder();
  trunk(b, 1.3, 14);
  const SIDES = 6;
  [
    [9, 10.5, 16],
    [18, 8.6, 15],
    [27, 6.4, 13],
    [35, 4.2, 13],
  ].forEach(([y, r, high], i) => {
    const rim = (k) => {
      const a = (k / SIDES) * Math.PI * 2 + i * 0.4;
      return [Math.cos(a) * r, y + (k % 2) * 0.8, Math.sin(a) * r];
    };
    const top = [0, y + high, 0];
    for (let k = 0; k < SIDES; k++) {
      const [p, q] = [rim(k), rim((k + 1) % SIDES)];
      const needles = NEEDLES[Math.min(2, i)];
      if (snowy) {
        // White down to a ragged hem
        const hem = (v, u) => v.map((c, n) => c + (top[n] - c) * u);
        const [a, z] = [hem(p, k % 2 ? 0.3 : 0.12), hem(q, k % 2 ? 0.12 : 0.3)];
        b.quad(p, q, z, a, needles, [0, y, 0]);
        b.tri(a, z, top, i % 2 ? 0xf3f8fc : 0xe8f0f7, [0, y, 0]);
      } else b.tri(p, q, top, needles, [0, y, 0]);
      b.tri(p, q, [0, y + 2, 0], NEEDLES[0], [0, y + 9, 0]);
    }
  });
  return b.geometry();
}

/** A date palm, leaning a little. */
export function palmTree() {
  const b = new Builder();
  const LEAN = 5;
  // (its trunk in rings, each a little wider at the top)
  const rings = [];
  for (let i = 0; i <= 5; i++) {
    const u = i / 5;
    rings.push([
      u * 32 - (i ? 0 : 4),
      1.7 - u * 0.7,
      1.7 - u * 0.7,
      u * u * LEAN,
    ]);
  }
  loft(b, rings, 5, (i) => (i % 2 ? 0x9a7650 : 0x8a6845), 'y');
  const top = [0, 32, LEAN];
  const FRONDS = 8;
  for (let k = 0; k < FRONDS; k++) {
    const a = (k / FRONDS) * Math.PI * 2;
    const up = k % 2 ? 6.5 : 2.5;
    const long = k % 2 ? 12.5 : 14;
    // Out and over: along it, and half its width
    const at = (u, side) => {
      const r = u * long;
      const y =
        top[1] + up * Math.sin(u * 2.1) - 9 * u * u * (k % 2 ? 0.8 : 1.2);
      const w = side * 2.1 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.12));
      return [
        top[0] + Math.cos(a) * r - Math.sin(a) * w,
        y - Math.abs(side) * 0.9,
        top[2] + Math.sin(a) * r + Math.cos(a) * w,
      ];
    };
    for (let i = 0; i < 3; i++) {
      const [u, v] = [i / 3, (i + 1) / 3];
      for (const side of [-1, 1]) {
        for (const under of [0, 1]) {
          const hex = under ? 0x4d7a36 : k % 2 ? 0x74a548 : 0x639540;
          const from = [top[0], under ? 90 : -40, top[2]];
          if (i === 2) {
            b.tri(at(u, 0), at(v, 0), at(u, side), hex, from);
          } else {
            b.quad(at(u, 0), at(v, 0), at(v, side), at(u, side), hex, from);
          }
        }
      }
    }
  }
  for (let k = 0; k < 3; k++) {
    const dates = paint(new THREE.OctahedronGeometry(1.3, 0), 0xb5692c);
    const a = k * 2.09 + 0.4;
    b.model(
      dates,
      new THREE.Matrix4().makeTranslation(
        Math.cos(a) * 1.7,
        30.6,
        LEAN + Math.sin(a) * 1.7
      )
    );
  }
  return b.geometry();
}

/** A tall cactus with its arms up. */
export function saguaro() {
  const b = new Builder();
  const ribs = (i, k) => (k % 2 ? 0x5f8f55 : 0x4d7c4a);
  const post = (z, from, to, r) =>
    loft(
      b,
      [
        [from, r * 0.86, r * 0.86, z],
        [from + (to - from) * 0.4, r, r, z],
        [to - r, r * 0.92, r * 0.92, z],
        [to - r * 0.3, r * 0.6, r * 0.6, z],
        [to, 0.05, 0.05, z],
      ],
      6,
      ribs,
      'y'
    );
  post(0, -4, 25, 2.1);
  for (const [out, low, high] of [
    [5, 10, 21],
    [-4.4, 13, 19.5],
  ]) {
    post(out, low - 0.6, high, 1.4);
    const across = [0, out].map((z) => [z, 1.25, 1.25, low + 0.4]);
    loft(b, across, 5, 0x55864f, 'z');
  }
  // (in flower)
  for (const [z, y] of [
    [0, 25],
    [5, 21],
    [-4.4, 19.5],
  ]) {
    tuft(b, [0, y - 0.3, z], 0.9, 1.1, 0xfaf0dc);
  }
  return b.geometry();
}

/** A white birch without its leaves, snow along its branches. */
export function bareBirch() {
  const b = new Builder();
  const limb = (from, to, r, color) => {
    // (three-sided, tapering)
    const way = new THREE.Vector3().subVectors(to, from).normalize();
    const across = new THREE.Vector3(0.3, 0.1, 1).cross(way).normalize();
    const other = new THREE.Vector3().crossVectors(way, across);
    const at = (p, share, k) => {
      const a = (k / 3) * Math.PI * 2;
      return new THREE.Vector3()
        .copy(p)
        .addScaledVector(across, Math.cos(a) * r * share)
        .addScaledVector(other, Math.sin(a) * r * share)
        .toArray();
    };
    const middle = new THREE.Vector3().lerpVectors(from, to, 0.5).toArray();
    for (let k = 0; k < 3; k++) {
      b.quad(
        at(from, 1, k),
        at(from, 1, k + 1),
        at(to, 0.35, k + 1),
        at(to, 0.35, k),
        color,
        middle
      );
    }
  };
  loft(
    b,
    [-4, 4, 10, 18, 28, 40].map((y) => {
      const r = 1.35 * (1 - Math.max(0, y) / 44);
      return [y, r, r, Math.sin(y / 9) * 0.6];
    }),
    5,
    (i) => ([1, 3].includes(i) ? 0x4a4744 : 0xece7dd),
    'y'
  );
  for (let k = 0; k < 8; k++) {
    const y = 14 + k * 3.0;
    const a = k * 2.4;
    const long = 9.5 - k * 0.65;
    const from = new THREE.Vector3(0, y, Math.sin(y / 9) * 0.6);
    const to = new THREE.Vector3(
      Math.cos(a) * long,
      y + long * 0.75,
      Math.sin(a) * long
    );
    limb(from, to, 0.45, k % 2 ? 0xd9d3c8 : 0xf4f8fb);
    const turn = k % 2 ? 0.6 : -0.6;
    const mid = new THREE.Vector3().lerpVectors(from, to, 0.5);
    const tip = new THREE.Vector3(
      mid.x + Math.cos(a + turn) * long * 0.5,
      mid.y + long * 0.5,
      mid.z + Math.sin(a + turn) * long * 0.5
    );
    limb(mid, tip, 0.28, 0xe6ebf0);
  }
  return b.geometry();
}

function trunk(b, r, high) {
  loft(
    b,
    [
      [-4, r * 1.5, r * 1.5],
      [1, r * 1.15, r * 1.15],
      [high, r * 0.7, r * 0.7],
    ],
    5,
    BARK,
    'y'
  );
}

/** The cup, dark, with its white rim, level at the origin. */
export function cupModel() {
  const b = new Builder();
  const SIDES = 14;
  const at = (r, y, k) => {
    const a = (k / SIDES) * Math.PI * 2;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  for (let k = 0; k < SIDES; k++) {
    const r = GOLF.CUP * 1.15;
    b.tri(
      [0, 0.04, 0],
      at(r, 0.04, k),
      at(r, 0.04, k + 1),
      0x16210f,
      [0, -9, 0]
    );
    b.quad(
      at(r, 0.05, k),
      at(r * 1.2, 0.03, k),
      at(r * 1.2, 0.03, k + 1),
      at(r, 0.05, k + 1),
      0xf4f4ee,
      [0, -9, 0]
    );
  }
  return b.geometry();
}

/** Green-reading contour grid geometry conforming tightly to `hole.green`:
 *  stores world-relative position (from hole.x/z), grid coordinates `aGrid`,
 *  local slope gradient `aSlope` (along s, c), and green-edge mask `aMask`. */
export function greenGridGeometry(hole) {
  const {green} = hole;
  const N = 22;
  const CELL = 10; // 2.5m squares in world units (4 units = 1m)
  const spanA = green.a * 1.12;
  const spanB = green.b * 1.12;
  const count = (N + 1) * (N + 1);
  const pos = new Float32Array(count * 3);
  const grid = new Float32Array(count * 2);
  const slope = new Float32Array(count * 2);
  const mask = new Float32Array(count);
  const _p = {};
  let idx = 0;
  for (let j = 0; j <= N; j++) {
    const vc = (j / N) * 2 - 1;
    const c = green.c + vc * spanB;
    for (let i = 0; i <= N; i++) {
      const vs = (i / N) * 2 - 1;
      const s = green.s + vs * spanA;
      fromHole(hole, s, c, _p);
      const y = holeHeight(hole, s, c);
      pos[idx * 3] = _p.x - hole.x;
      pos[idx * 3 + 1] = y + 0.17;
      pos[idx * 3 + 2] = _p.z - hole.z;
      grid[idx * 2] = (s - green.s) / CELL;
      grid[idx * 2 + 1] = (c - green.c) / CELL;
      slope[idx * 2] =
        (holeHeight(hole, s + 2, c) - holeHeight(hole, s - 2, c)) / 4;
      slope[idx * 2 + 1] =
        (holeHeight(hole, s, c + 2) - holeHeight(hole, s, c - 2)) / 4;
      const out = outsideBlob(green, s, c);
      mask[idx] = THREE.MathUtils.clamp(-out / 5.5, 0, 1);
      idx++;
    }
  }
  const indices = [];
  const row = N + 1;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const p = j * row + i;
      indices.push(p, p + row, p + 1, p + 1, p + row, p + row + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aGrid', new THREE.BufferAttribute(grid, 2));
  g.setAttribute('aSlope', new THREE.BufferAttribute(slope, 2));
  g.setAttribute('aMask', new THREE.BufferAttribute(mask, 1));
  g.setIndex(indices);
  return g;
}

/** The flag on its pole, flying towards +x. */
export function flagModel() {
  const b = new Builder();
  const POLE = 15;
  loft(
    b,
    [
      [-0.6, 0.11, 0.11],
      [POLE, 0.09, 0.09],
      [POLE + 0.1, 0.01, 0.01],
    ],
    5,
    0xf7f5ee,
    'y'
  );
  // A pennant with a wave in it, both sides
  const at = (u, v) => [
    u * 6.2,
    POLE - 0.2 - v * 4 * (1 - u * 0.86) - u * 1.7,
    Math.sin(u * 5.2) * 0.42 * u,
  ];
  for (let i = 0; i < 4; i++) {
    for (const side of [-40, 40]) {
      const [u, w] = [i / 4, (i + 1) / 4];
      b.quad(
        at(u, 0),
        at(w, 0),
        at(w, 1),
        at(u, 1),
        i % 2 ? 0xd93a2f : 0xe5483a,
        [3, POLE - 2, side]
      );
    }
  }
  return b.geometry();
}

/** The two markers either side of the tee, `apart` from its middle. */
export function teeMarkers(apart) {
  const b = new Builder();
  for (const x of [-apart, apart]) {
    const m = new THREE.Matrix4().makeTranslation(x, 0.4, 0);
    const ball = new THREE.IcosahedronGeometry(0.6, 1);
    paint(ball, 0xe5483a);
    b.model(ball, m);
  }
  return b.geometry();
}

function paint(geo, hex) {
  const color = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(colors, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.deleteAttribute('uv');
  return geo;
}
/** A ball, 1 in radius: yours, and the dots that show where it would go. */
export const ballModel = () =>
  paint(new THREE.IcosahedronGeometry(1, 1), BRIGHT);

// --- THE GOLFER ---
// About 5.6 tall like the skier, the feet at 0, facing the ball (+z) with the
// green off to the left (+x).
const SHIRT = 0xf3ead6;
const BAND = 0x3f8f86;
const TROUSERS = 0x44506a;
const SHOE = 0xf6f3ec;
const SKIN = 0xf0c49c;
const HAIR = 0x4b3527;
const STEEL = 0xc3c9cf;
const DARK = 0x2a2f38;

/** Golfer outfit colors matching a plane livery (or default cream/teal if
 *  omitted): livery body color for polo, sleeves, and cap visor, accent color
 *  for the chest band and cap crown. */
export function golferOutfit(planeColor) {
  if (planeColor == null) return {shirt: SHIRT, band: BAND};
  const body = ChillFlightLogic.getPlaneBodyColor(planeColor, SHIRT);
  const accent = ChillFlightLogic.getPlaneAccentColor(planeColor, BAND);
  return {
    shirt: body === 0xffffff ? 0xf7f4ec : body,
    band: accent,
  };
}

export function golferBody(outfit = golferOutfit()) {
  const {shirt, band} = outfit;
  const b = new Builder();
  loft(
    b,
    [
      [-0.35, 0.02, 0.02],
      [-0.3, 0.56, 0.46],
      [0.12, 0.62, 0.5],
      [0.3, 0.57, 0.46],
      [0.95, 0.68, 0.48, 0.02],
      [1.3, 0.76, 0.5, 0.02],
      [1.75, 0.78, 0.46],
      [2.05, 0.46, 0.34],
      [2.2, 0.26, 0.26],
      [2.25, 0.02, 0.02],
    ],
    8,
    (i) => (i <= 2 ? TROUSERS : i === 3 ? DARK : i === 5 ? band : shirt),
    'y'
  );
  return b.geometry();
}

/** The head, from the neck up, in a cap. */
export function golferHead(outfit = golferOutfit()) {
  const {shirt, band} = outfit;
  const b = new Builder();
  loft(
    b,
    [
      [-0.1, 0.22, 0.22, 0],
      [0.12, 0.26, 0.28, 0.03],
      [0.3, 0.43, 0.46, 0.05],
      [0.7, 0.47, 0.5, 0.03],
      [0.72, 0.02, 0.02, 0.03],
    ],
    8,
    (i, k) => (i >= 3 && k > 3 ? HAIR : SKIN),
    'y'
  );
  loft(
    b,
    [
      [0.66, 0.52, 0.55, 0],
      [0.86, 0.5, 0.53, 0],
      [1.08, 0.34, 0.37, -0.02],
      [1.14, 0.02, 0.02, -0.02],
    ],
    8,
    band,
    'y'
  );
  // Its peak
  loft(
    b,
    [
      [0.66, 0.02, 0.02, 0.62],
      [0.67, 0.42, 0.4, 0.62],
      [0.74, 0.42, 0.38, 0.6],
      [0.75, 0.02, 0.02, 0.6],
    ],
    8,
    shirt,
    'y'
  );
  return b.geometry();
}

// Each limb (limbModel): its thickness and color, left (+x) then right; the
// club's shaft and grip are the last two (the head is its own distinct mesh)
const LIMBS = [
  [0.52, TROUSERS], // shin
  [0.66, TROUSERS], // thigh
  [0.5, SHOE],
  [0.44, SHIRT], // sleeve
  [0.34, SKIN], // forearm
  [0.36, SKIN], // hand
];
const SHAFT = LIMBS.length * 2;
export const GOLFER_LIMBS = SHAFT + 2;
export const golferColor = (i, outfit = null, clubId = 'long') => {
  if (i === SHAFT) return clubId === 'driver' ? 0x2c3442 : STEEL;
  if (i === SHAFT + 1) return DARK;
  if (outfit && i >> 1 === 3) return outfit.shirt;
  return LIMBS[i >> 1][1];
};

// Per-club stance reach (model units from feet to ball), arm reach, and sole lift
export const CLUB_FIT = {
  driver: {ahead: 3.55, arms: 1.92, lift: 0.06, bend: 0.94},
  long: {ahead: 3.22, arms: 1.88, lift: 0.05, bend: 0.98},
  short: {ahead: 3.0, arms: 1.84, lift: 0.05, bend: 1.0},
  wedge: {ahead: 2.82, arms: 1.8, lift: 0.05, bend: 1.02},
  putter: {ahead: 2.48, arms: 1.74, lift: 0.05, bend: 0.86},
};
/** Where the ball is, in front of the golfer (default iron stance, model units). */
export const BALL_AHEAD = CLUB_FIT.long.ahead;
export const clubStance = (id) => (CLUB_FIT[id] ?? CLUB_FIT.long).ahead;

// Sculpted lofted wood head along heel-to-toe (z) with oval/teardrop cross-sections
function loftWood(b, rings, sides, color) {
  const at = ([z, xc, rx, yc, ry], k) => {
    const a = ((k + 0.5) / sides) * Math.PI * 2;
    return [xc + Math.cos(a) * rx, yc + Math.sin(a) * ry, z];
  };
  for (let i = 1; i < rings.length; i++) {
    const [p, q] = [rings[i - 1], rings[i]];
    const from = [(p[1] + q[1]) / 2, (p[3] + q[3]) / 2, (p[0] + q[0]) / 2];
    for (let k = 0; k < sides; k++) {
      const hex = typeof color === 'function' ? color(i, k) : color;
      b.quad(at(p, k), at(p, k + 1), at(q, k + 1), at(q, k), hex, from);
    }
  }
}

// Thin angled golf iron / wedge blade with tapered heel-to-toe profile & real loft
function bladeHead(
  b,
  {toe, heelH, toeH, thick, loftRad, bodyHex, faceHex, backHex}
) {
  const half = thick * 0.5;
  const tanL = Math.tan(loftRad);
  const hLean = heelH * tanL;
  const tLean = toeH * tanL;
  const p0 = [half, 0, -0.02]; // heel sole front
  const p1 = [-half, 0, -0.02]; // heel sole back
  const p2 = [half, 0, toe]; // toe sole front
  const p3 = [-half - 0.015, 0, toe]; // toe sole back
  const p4 = [half - hLean, heelH, 0.01]; // heel top front
  const p5 = [-half - hLean, heelH, 0.01]; // heel top back
  const p6 = [half - tLean, toeH, toe]; // toe top front
  const p7 = [-half - 0.01 - tLean, toeH, toe]; // toe top back
  const c = [-0.03, toeH * 0.45, toe * 0.5];
  b.quad(p0, p2, p6, p4, faceHex, c); // angled hitting face (+x)
  b.quad(p3, p1, p5, p7, backHex, c); // back cavity (-x)
  b.quad(p4, p6, p7, p5, bodyHex, c); // thin topline (+y)
  b.quad(p1, p3, p2, p0, bodyHex, c); // flat sole (-y)
  b.quad(p2, p3, p7, p6, bodyHex, c); // toe edge (+z)
  b.quad(p1, p0, p4, p5, bodyHex, c); // heel edge (-z)
}

/** Distinct sculpted low-poly golf club head geometry for each club id
 *  ('driver', 'long', 'short', 'wedge', 'putter'). Origin is at the hosel sole
 *  (y = 0): +x is toward the ball/target, +y is up, +z is heel-to-toe. */
export function clubHeadModel(id = 'long') {
  const b = new Builder();
  const HOSEL = 0x1e242d;
  // Compact tapered hosel collar where shaft meets heel
  loft(
    b,
    [
      [0.01, 0.036, 0.036],
      [0.14, 0.03, 0.03],
    ],
    6,
    HOSEL,
    'y'
  );
  if (id === 'driver') {
    // Sleek sculpted teardrop matte-titanium driver with brushed silver face
    const SIDES = 8;
    loftWood(
      b,
      [
        [-0.03, -0.02, 0.012, 0.08, 0.018],
        [0.02, -0.05, 0.095, 0.09, 0.082],
        [0.14, -0.11, 0.175, 0.096, 0.096],
        [0.28, -0.105, 0.165, 0.096, 0.094],
        [0.37, -0.065, 0.11, 0.092, 0.075],
        [0.42, -0.03, 0.015, 0.085, 0.02],
      ],
      SIDES,
      (i, k) => {
        if (k === 0 || k === SIDES - 1) return 0xe4ebf2; // brushed silver face
        if (k === 4 || k === 5) return 0x3b4554; // satin titanium sole
        return i === 3 && k === 2 ? 0x2e394a : 0x1f2733; // dark titanium crown
      }
    );
    return b.geometry();
  }
  if (id === 'putter') {
    // Slim low-profile classic blade/half-mallet putter with delicate white line
    const SIDES = 8;
    loftWood(
      b,
      [
        [-0.22, -0.02, 0.01, 0.048, 0.012],
        [-0.19, -0.025, 0.062, 0.048, 0.046],
        [0.02, -0.055, 0.092, 0.05, 0.048],
        [0.22, -0.025, 0.062, 0.048, 0.046],
        [0.25, -0.02, 0.01, 0.048, 0.012],
      ],
      SIDES,
      (i, k) => {
        if (k === 0 || k === SIDES - 1) return 0xdce3ec; // milled face
        if (i === 2 && k === 2) return 0xf8fafc; // crisp center alignment sightline
        return 0x2c3544; // satin slate body
      }
    );
    return b.geometry();
  }
  if (id === 'wedge') {
    // Compact thin high-lofted satin-copper wedge blade
    bladeHead(b, {
      toe: 0.34,
      heelH: 0.11,
      toeH: 0.2,
      thick: 0.05,
      loftRad: 0.84,
      bodyHex: 0xc29563,
      faceHex: 0xebd4b2,
      backHex: 0x946d45,
    });
    return b.geometry();
  }
  // Thin angled chrome iron blade: long iron (sleeker, lower loft) vs short iron
  const isShort = id === 'short';
  bladeHead(b, {
    toe: isShort ? 0.35 : 0.39,
    heelH: isShort ? 0.1 : 0.09,
    toeH: isShort ? 0.185 : 0.155,
    thick: 0.048,
    loftRad: isShort ? 0.62 : 0.38,
    bodyHex: 0xcbd4de,
    faceHex: 0xf1f6fb,
    backHex: 0x4b5666,
  });
  return b.geometry();
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _body = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _s = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _one = new THREE.Vector3(1, 1, 1);
const hip = new THREE.Vector3();
const foot = new THREE.Vector3();
const knee = new THREE.Vector3();
const shoulder = new THREE.Vector3();
const elbow = new THREE.Vector3();
const hands = new THREE.Vector3();
const grip = new THREE.Vector3();
const tip = new THREE.Vector3();
const pivot = new THREE.Vector3();
const down = new THREE.Vector3();
const forward = new THREE.Vector3(0, 0.1, 1);
const out = new THREE.Vector3();

/**
 * Poses the parts, in the instanced meshes {body, head, limbs, clubHead?}.
 * `base` is where they stand; `pose` {swing (radians the arms are back, less
 * than 0 once they're through), hinge (the wrists'), stand (0 bent to the ball,
 * 1 upright), walk (radians into a stride), stride (0 to 1), look (radians the
 * head turns to follow the ball), club ('driver'|'long'|'short'|'wedge'|'putter'),
 * ballDy (ball height minus golfer foot height, in model units)}.
 */
export function poseGolfer(parts, base, pose) {
  const {swing, hinge, stand, walk, stride, look} = pose;
  const fit = CLUB_FIT[pose.club] ?? CLUB_FIT.long;
  const ballDy = THREE.MathUtils.clamp(pose.ballDy ?? 0, -0.55, 0.55);
  const bent = (1 - stand) * fit.bend;
  const carry = THREE.MathUtils.clamp(stand, 0, 1);
  const stillStand = carry * (1 - Math.min(1, stride * 4));
  const through = Math.max(0, -swing);
  // Turning with the arms, and on to the front foot after them
  const turn = -swing * 0.5 * bent + through * 0.18;
  hip.set(
    -swing * 0.07 * bent + through * 0.16,
    2.7 -
      0.1 * bent +
      stillStand * 0.21 +
      Math.abs(Math.cos(walk)) * 0.08 * stride,
    -0.34 * bent
  );
  _body.compose(
    hip,
    _q.setFromEuler(
      _e.set(0.5 * bent + 0.05 * (1 - stillStand), turn, 0, 'YXZ')
    ),
    _one
  );
  parts.body.setMatrixAt(0, _m.multiplyMatrices(base, _body));
  _a.set(0, 2.2, 0.03).applyMatrix4(_body);
  _m.compose(
    _a,
    _q.setFromEuler(_e.set(0.55 * bent * (1 - look), look * 1.25, 0, 'YXZ')),
    _one
  );
  parts.head.setMatrixAt(0, _m.premultiply(base));

  const limb = (i, p, q, thick = LIMBS[i >> 1]?.[0]) => {
    _d.subVectors(q, p);
    _s.set(thick, thick, _d.length());
    _q.setFromUnitVectors(_z, _d.normalize());
    parts.limbs.setMatrixAt(i, _m.compose(p, _q, _s).premultiply(base));
  };

  // The hands go round on a plane through the shoulders and the ball, solved so
  // the club sole sits cleanly on the turf at address without clipping underground
  pivot.set(0, 1.55, 0.1).applyMatrix4(_body);
  pivot.x *= 0.4;
  const targetY = Math.max(fit.lift, ballDy + fit.lift);
  down.set(0, targetY, fit.ahead).sub(pivot).setX(0);
  const reachToBall = down.length();
  down.normalize();
  const armsLen = fit.arms;
  const clubLen = Math.max(2.05, reachToBall - armsLen);
  const around = (angle, far, to) =>
    to
      .copy(down)
      .multiplyScalar(Math.cos(angle) * far)
      .setX(-Math.sin(angle) * far);
  around(swing, armsLen, hands).add(pivot);
  around(swing + hinge, clubLen, tip).add(hands);
  // Keep club sole clear of the turf during low swing/address arcs
  if (stand < 0.5 && Math.abs(swing) < 0.35 && tip.y < targetY) {
    tip.y = targetY;
  }
  // Carried along by the side while walking or resting upright after holing out
  if (carry > 0) {
    if (stride > 0.05) {
      _a.set(-0.95, 2.35, 0.15 - Math.sin(walk) * 0.35 * stride);
      _b.set(-1.15, 0.9, -2.3).add(_a);
    } else {
      // Relaxed standing pose after finishing a hole: straight legs, club beside right foot
      _a.set(-0.88, 2.74, 0.34);
      _b.set(-1.08, fit.lift + 0.02, 0.54);
    }
    hands.lerp(_a, carry);
    tip.lerp(_b, carry);
  }

  for (let k = 0; k < 2; k++) {
    const side = k ? -1 : 1;
    const step = Math.sin(walk + (k ? Math.PI : 0)) * stride;
    const lift = Math.max(0, Math.cos(walk + (k ? Math.PI : 0))) * stride;
    const stanceW = 0.42 - stillStand * 0.06 + 0.24 * bent;
    foot.set(side * stanceW, 0.2 + lift * 0.35, step * 0.85);
    // (the back heel comes up as they follow through)
    if (k && through > 0) foot.y += Math.min(0.5, through * 0.25);
    _b.set(side * 0.34, -0.1, 0).applyMatrix4(_body);
    joint(foot, _b, 1.32, forward, knee);
    limb(k, foot, knee);
    limb(2 + k, knee, _b);
    _a.set(side * 0.12, -0.05 - (k ? foot.y - 0.2 : 0), 0.62).add(foot);
    limb(4 + k, _b.copy(foot).setZ(foot.z - 0.18), _a);
    shoulder.set(side * 0.72, 1.72, 0).applyMatrix4(_body);
    grip.copy(hands);
    // (the left hand is above the right on the grip)
    _d.subVectors(tip, hands).normalize();
    grip.addScaledVector(_d, k ? 0.22 : -0.1);
    if (!k && carry > 0) {
      _a.set(
        stride > 0.05 ? 1.0 : 0.88,
        stride > 0.05 ? 2.35 : 2.66,
        stride > 0.05 ? 0.15 + Math.sin(walk) * 0.75 * stride : 0.14
      );
      grip.lerp(_a, carry);
    }
    out.set(side, -0.7, -0.5);
    joint(shoulder, grip, 1.08, out, elbow);
    limb(6 + k, shoulder, elbow);
    limb(8 + k, elbow, grip);
    _b.subVectors(grip, elbow).normalize().multiplyScalar(0.26).add(grip);
    limb(10 + k, grip, _b);
  }
  _d.subVectors(tip, hands).normalize();
  limb(SHAFT, hands, tip, pose.club === 'driver' ? 0.095 : 0.085);
  _a.copy(hands).addScaledVector(_d, -0.35);
  _b.copy(hands).addScaledVector(_d, 0.55);
  limb(SHAFT + 1, _a, _b, 0.15);
  if (parts.clubHead) {
    // Orient club head with true golf lie angle so the sole sits flat on the turf
    // at address and stays rigidly attached to the hosel throughout the swing
    _y.copy(_d).negate();
    out.set(0, 0, 1).addScaledVector(_y, -_y.z);
    if (out.lengthSq() < 0.01) out.set(1, 0, 0);
    out.normalize();
    _x.crossVectors(_y, out).normalize();
    out.crossVectors(_x, _y).normalize();
    const lie =
      carry > 0 && stride > 0.05
        ? 0
        : carry > 0
          ? Math.atan2(Math.max(0, _d.z), Math.max(0.1, -_d.y))
          : Math.atan2(Math.max(0, down.z), Math.max(0.1, -down.y));
    const cl = Math.cos(lie);
    const sl = Math.sin(lie);
    _a.copy(_y).multiplyScalar(cl).addScaledVector(out, sl);
    _b.copy(out).multiplyScalar(cl).addScaledVector(_y, -sl);
    _m.makeBasis(_x, _a, _b).setPosition(tip).premultiply(base);
    parts.clubHead.setMatrixAt(0, _m);
  }
}
