// --- GOLF: THE MODELS ---
// The hole golf-logic.js lays out, as it's mown and raked, with its flag, and
// the golfer you play, jointed like the skier (ski-models.js) and posed by
// the swing. All painted by corner, for the small boats' material.
import * as THREE from 'three';
import {Builder} from './rail-models.js';
import {joint, loft} from './ski-models.js';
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

const ROUGH = [0x4e7f37, 0x518238, 0x4c7c36, 0x54853a];
const SEMI = [0x669a43, 0x5f9240]; // The first cut, along the fairway
const FAIRWAY = [0x8fc45c, 0x76ab4a];
const APRON = 0x7fb352;
const GREEN = [0x9ccf69, 0x95c963];
const TEE = [0x7fb150];
const BRIGHT = 0xffffff;
const SAND = [0xecdcae, 0xe6d4a2];
const LIP = 0x6d9f47;
const WATER = [0x2b7ca6, 0x3189b0, 0x3f9cbd, 0x74c6cf];
const PATH = [0xd8c7a0, 0xd0bd94];
const SHORE = 0xd9cb9a;
const PAD = 0x4f9a4c;
const PETALS = [0xf26d8d, 0xffd257, 0xfaf6ee, 0xb77be0, 0xf08a3c];

// --- THE HOLE ---
/** The ground as you see it, measured from the tee ({x, z} of the hole, and
 *  0 in height), as a geometry. */
export function holeModel(hole) {
  const b = new Builder();
  const {length, green, tee, bunkers, ponds, beds} = hole;
  const patches = [tee, green, ...bunkers, ...ponds];
  const _p = {};
  const put = (s, c, lift = 0) => {
    const {x, z} = fromHole(hole, s, c, _p);
    return [x - hole.x, holeHeight(hole, s, c) + lift, z - hole.z];
  };
  const quad = (p, q, r, s, color) =>
    b.quad(p, q, r, s, color, [p[0], p[1] - 50, p[2]]);

  // Rough and fairway: rows across, their corners along the fairway's edges.
  // It dips under the greens and so on, which are laid over it
  const DS = 12.5;
  const edge = GOLF.WIDE + GOLF.WANDER + 58;
  const from = -Math.ceil((GOLF.BEHIND + edge) / DS);
  const to = Math.ceil((length + GOLF.PAST + edge) / DS);
  const shares = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
  const rows = [];
  for (let i = from; i <= to; i++) {
    const s = i * DS;
    const half = fairwayHalf(hole, s);
    const middle = middleAt(hole, s);
    const across = [];
    for (let k = 0; k <= 7; k++) across.push(-edge + ((edge - half) * k) / 7);
    if (half > 1) for (const f of shares.slice(1, -1)) across.push(half * f);
    else for (let k = 0; k < 7; k++) across.push(0);
    for (let k = 0; k <= 7; k++) across.push(half + ((edge - half) * k) / 7);
    rows.push(
      across.map((a) => {
        const c = middle + a;
        const {x, z} = fromHole(hole, s, c, _p);
        const under = patches.some((p) => outsideBlob(p, s, c) < -2);
        const p = put(s, c, under ? -1.3 : 0);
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
      const mown = k >= 7 && k < row.length - 8;
      const half = fairwayHalf(hole, (from + i) * DS);
      const semi = half > 1 && (k === 6 || k === row.length - 8);
      quad(
        ...corners,
        mown
          ? FAIRWAY[((i >> 1) + (k > 10 ? 1 : 0)) % 2]
          : semi
            ? SEMI[(i >> 1) % 2]
            : ROUGH[(i * 7 + k * 5 + ((i * k) % 3)) % ROUGH.length]
      );
    }
  });

  // The rest in rings: how far out each reaches (as a share of its radius,
  // and past it), and its color
  const blob = (p, rings, sides) => {
    const at = ([share, past, lift], k) => {
      const a = (k / sides) * Math.PI * 2;
      const r = blobRadius(p, a) * share + past;
      return put(p.s + Math.cos(a) * r, p.c + Math.sin(a) * r, lift);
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
        [1, 9, L, [LIP]],
        [1, 14, -0.7, [ROUGH[1]]],
      ],
      26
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
      for (let j = 0; j < 6; j++) quad(middle, rim(j), rim(j + 1), middle, PAD);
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
    b.quad(ring(k, 0.7, 0), ring(k + 1, 0.7, 0), q, p, LIP, from);
    b.quad(p, q, top, top, color, from);
  }
}

// --- THE TREES ---
export const TREE = {HIGH: 40, PINE: 48, CROWN: 11};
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
    const ball = new THREE.IcosahedronGeometry(r, 1);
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

/** A pine standing at the origin. */
export function pineTree() {
  const b = new Builder();
  trunk(b, 1.3, 14);
  const SIDES = 8;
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
      b.quad(p, q, top, top, NEEDLES[Math.min(2, i)], [0, y, 0]);
      b.quad(p, q, [0, y + 2, 0], [0, y + 2, 0], NEEDLES[0], [0, y + 9, 0]);
    }
  });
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
    6,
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
    b.quad(
      [0, 0.04, 0],
      at(r, 0.04, k),
      at(r, 0.04, k + 1),
      [0, 0.04, 0],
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

export function golferBody() {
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
    (i) => (i <= 2 ? TROUSERS : i === 3 ? DARK : i === 5 ? BAND : SHIRT),
    'y'
  );
  return b.geometry();
}

/** The head, from the neck up, in a cap. */
export function golferHead() {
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
    BAND,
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
    SHIRT,
    'y'
  );
  return b.geometry();
}

// Each limb (limbModel): its thickness and color, left (+x) then right; the
// club's shaft, grip and head are the last ones
const LIMBS = [
  [0.52, TROUSERS], // shin
  [0.66, TROUSERS], // thigh
  [0.5, SHOE],
  [0.44, SHIRT], // sleeve
  [0.34, SKIN], // forearm
  [0.36, SKIN], // hand
];
const SHAFT = LIMBS.length * 2;
export const GOLFER_LIMBS = SHAFT + 3;
export const golferColor = (i) =>
  i < SHAFT ? LIMBS[i >> 1][1] : [STEEL, DARK, STEEL][i - SHAFT];

const ARMS = 1.95; // Shoulders to hands, out straight
const CLUB = 3.05;
/** Where the ball is, in front of the golfer (in the model's units). */
export const BALL_AHEAD = 3.1;

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _body = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _s = new THREE.Vector3();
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
 * Poses the parts, in the instanced meshes {body, head, limbs}. `base` is
 * where they stand; `pose` {swing (radians the arms are back, less than 0
 * once they're through), hinge (the wrists'), stand (0 bent to the ball, 1
 * upright), walk (radians into a stride) and stride (0 to 1), look (radians
 * the head turns to follow the ball)}.
 */
export function poseGolfer(parts, base, pose) {
  const {swing, hinge, stand, walk, stride, look} = pose;
  const bent = 1 - stand;
  const through = Math.max(0, -swing);
  // Turning with the arms, and on to the front foot after them
  const turn = -swing * 0.5 * bent + through * 0.18;
  hip.set(
    -swing * 0.07 * bent + through * 0.16,
    2.7 - 0.1 * bent + Math.abs(Math.cos(walk)) * 0.08 * stride,
    -0.34 * bent
  );
  _body.compose(
    hip,
    _q.setFromEuler(_e.set(0.5 * bent + 0.05, turn, 0, 'YXZ')),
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

  // The hands go round on a plane through the shoulders and the ball
  pivot.set(0, 1.55, 0.1).applyMatrix4(_body);
  pivot.x *= 0.4;
  down.set(0, 0.15, BALL_AHEAD).sub(pivot).setX(0).normalize();
  const around = (angle, far, to) =>
    to
      .copy(down)
      .multiplyScalar(Math.cos(angle) * far)
      .setX(-Math.sin(angle) * far);
  around(swing, ARMS, hands).add(pivot);
  around(swing + hinge, CLUB, tip).add(hands);
  // Carried along by the side, walking
  const carry = 1 - bent;
  if (carry > 0) {
    _a.set(-0.95, 2.35, 0.15 - Math.sin(walk) * 0.35 * stride);
    hands.lerp(_a, carry);
    _b.set(-1.15, 0.9, -2.3).add(_a);
    tip.lerp(_b, carry);
  }

  for (let k = 0; k < 2; k++) {
    const side = k ? -1 : 1;
    const step = Math.sin(walk + (k ? Math.PI : 0)) * stride;
    const lift = Math.max(0, Math.cos(walk + (k ? Math.PI : 0))) * stride;
    foot.set(side * (0.42 + 0.24 * bent), 0.2 + lift * 0.35, step * 0.85);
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
      _a.set(1.0, 2.35, 0.15 + Math.sin(walk) * 0.75 * stride);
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
  limb(SHAFT, hands, tip, 0.09);
  _a.copy(hands).addScaledVector(_d, -0.35);
  _b.copy(hands).addScaledVector(_d, 0.55);
  limb(SHAFT + 1, _a, _b, 0.15);
  // The head of the club, its toe pointing away from them
  out.set(0, 0, 1).addScaledVector(_d, -_d.z).normalize();
  _a.copy(tip).addScaledVector(out, -0.12);
  _b.copy(tip).addScaledVector(out, 0.5);
  limb(SHAFT + 2, _a, _b, 0.34);
}
