// --- YOU ON SKIS ---
// The skier you play (ski.js), in more detail than the ones on the run
// (cable-models.js) and jointed: a body, a head, two skis and a handful of
// limbs, posed each frame by how they're moving. Measured like theirs, about
// 5.6 tall, facing +z, the feet at 0.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {Builder} from './rail-models.js';

const JACKET = 0xe0452e;
const TRIM = 0xfff3dc;
const PANTS = 0x2c3547;
const BOOT = 0xf0f2f4;
const DARK = 0x20252d;
const SKIN = 0xf0c49c;
const PACK = 0x33507a;
const SKI_TOP = 0x2aa7a0;

/** Skier outfit colors matching a plane livery (or default coral/teal if
 *  omitted). White-bodied liveries put the accent on the jacket and skis so
 *  the skier always pops cleanly against bright snow. */
export function skierOutfit(planeColor) {
  if (planeColor == null) {
    return {jacket: JACKET, trim: TRIM, pack: PACK, skis: SKI_TOP};
  }
  const body = ChillFlightLogic.getPlaneBodyColor(planeColor, 0xffffff);
  const accent = ChillFlightLogic.getPlaneAccentColor(planeColor, JACKET);
  const pinstripe = ChillFlightLogic.getPlanePinstripeColor(planeColor, PACK);
  const lightBody = body === 0xffffff;
  const jacket = lightBody ? accent : body;
  const trim = lightBody ? TRIM : accent;
  return {jacket, trim, pack: pinstripe, skis: jacket};
}

// Rings of corners round the z or y axis, joined into a body: each is
// [along, half width, half depth, sideways middle's offset]
export function loft(b, rings, sides, color, axis) {
  const at = ([along, w, d, off = 0], k) => {
    const a = ((k + 0.5) / sides) * Math.PI * 2;
    const x = Math.cos(a) * w;
    const o = Math.sin(a) * d + off;
    return axis === 'y' ? [x, along, o] : [x, o, along];
  };
  for (let i = 1; i < rings.length; i++) {
    const [p, q] = [rings[i - 1], rings[i]];
    const mid = (p[0] + q[0]) / 2;
    const off = ((p[3] ?? 0) + (q[3] ?? 0)) / 2;
    const from = axis === 'y' ? [0, mid, off] : [0, off, mid];
    for (let k = 0; k < sides; k++) {
      const hex = typeof color === 'function' ? color(i, k) : color;
      b.quad(at(p, k), at(p, k + 1), at(q, k + 1), at(q, k), hex, from);
    }
  }
}

/** The jacket, from the hips (the origin) up, with a small pack. */
export function skierBody(outfit = skierOutfit()) {
  const {jacket, trim, pack} = outfit;
  const b = new Builder();
  loft(
    b,
    [
      [-0.35, 0.02, 0.02],
      [-0.3, 0.6, 0.5],
      [0.1, 0.68, 0.54],
      [0.35, 0.62, 0.5],
      [1.2, 0.84, 0.6, 0.04],
      [1.75, 0.86, 0.56, 0.02],
      [2.05, 0.52, 0.4],
      [2.25, 0.34, 0.32],
      [2.3, 0.02, 0.02],
    ],
    8,
    (i) => (i <= 2 ? PANTS : i === 5 ? trim : i >= 7 ? DARK : jacket),
    'y'
  );
  loft(
    b,
    [
      [0.45, 0.02, 0.02, -0.75],
      [0.5, 0.46, 0.26, -0.75],
      [1.55, 0.5, 0.3, -0.75],
      [1.85, 0.36, 0.2, -0.7],
      [1.88, 0.02, 0.02, -0.7],
    ],
    6,
    pack,
    'y'
  );
  return b.geometry();
}

/** The head, from the neck up: a helmet and goggles. */
export function skierHead(outfit = skierOutfit()) {
  const {jacket, trim} = outfit;
  const b = new Builder();
  loft(
    b,
    [
      [0, 0.3, 0.3, 0.05],
      [0.18, 0.42, 0.44, 0.08],
      [0.5, 0.47, 0.5, 0.06],
    ],
    8,
    SKIN,
    'y'
  );
  loft(
    b,
    [
      [0.2, 0.5, 0.42, -0.14],
      [0.52, 0.58, 0.62, 0],
      [0.85, 0.57, 0.62, 0],
      [1.13, 0.42, 0.46, -0.02],
      [1.26, 0.02, 0.02, -0.04],
    ],
    8,
    (i) => (i === 2 ? jacket : trim),
    'y'
  );
  loft(
    b,
    [
      [0.4, 0.4, 0.16, 0.5],
      [0.76, 0.44, 0.16, 0.52],
      [0.78, 0.02, 0.02, 0.5],
    ],
    6,
    0x2f6f8f,
    'y'
  );
  return b.geometry();
}

/** One ski, the boot's place at the origin, its tip turned up. */
export function skiModel(outfit = skierOutfit()) {
  const {trim, skis} = outfit;
  const b = new Builder();
  const rings = [
    [-2.8, 0.02, 0.02, 0.08],
    [-2.75, 0.27, 0.06, 0.08],
    [-0.3, 0.2, 0.09, 0.08],
    [1.9, 0.29, 0.07, 0.08],
    [2.6, 0.28, 0.06, 0.2],
    [3.15, 0.18, 0.05, 0.52],
    [3.3, 0.02, 0.02, 0.66],
  ];
  // (square across: their corners at 45 degrees)
  loft(
    b,
    rings.map(([z, w, d, y]) => [z, w * 1.414, d * 1.414, y]),
    4,
    (i, k) => (k === 0 ? (i === 3 ? trim : skis) : DARK),
    'z'
  );
  // The binding
  loft(
    b,
    [
      [-0.75, 0.02, 0.02, 0.24],
      [-0.7, 0.24, 0.16, 0.24],
      [0.75, 0.24, 0.16, 0.24],
      [0.8, 0.02, 0.02, 0.24],
    ],
    4,
    DARK,
    'z'
  );
  return b.geometry();
}

/** A limb, 1 long along +z and about 1 through, white to take a color. */
export function limbModel() {
  const b = new Builder();
  loft(
    b,
    [
      [-0.1, 0.02, 0.02],
      [-0.04, 0.4, 0.4],
      [0.12, 0.5, 0.5],
      [0.88, 0.44, 0.44],
      [1.04, 0.32, 0.32],
      [1.1, 0.02, 0.02],
    ],
    6,
    0xffffff,
    'z'
  );
  return b.geometry();
}

// Each limb: its thickness and color. Left (+x) then right
const LIMBS = [
  ['shin', 0.6, PANTS],
  ['thigh', 0.78, PANTS],
  ['boot', 0.66, BOOT],
  ['arm', 0.52, JACKET],
  ['forearm', 0.46, JACKET],
  ['glove', 0.46, DARK],
  ['pole', 0.1, 0x9aa4ae],
  ['basket', 0.42, DARK],
];
export const LIMB_COUNT = LIMBS.length * 2;
export const limbColor = (i, outfit = null) => {
  const [name, , base] = LIMBS[i >> 1];
  if (outfit && (name === 'arm' || name === 'forearm')) return outfit.jacket;
  return base;
};

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _body = new THREE.Matrix4();
const _e = new THREE.Euler();
const _z = new THREE.Vector3(0, 0, 1);
const _one = new THREE.Vector3(1, 1, 1);

// The bend of a two-part limb from a to c, each part `part` long, towards
// `to`: into out
export function joint(a, c, part, to, out) {
  _d.subVectors(c, a);
  const half = Math.min(_d.length() / 2, part);
  out.addVectors(a, c).multiplyScalar(0.5);
  _d.normalize();
  _s.copy(to).addScaledVector(_d, -to.dot(_d)).normalize();
  return out.addScaledVector(_s, Math.sqrt(part * part - half * half));
}

const foot = new THREE.Vector3();
const hip = new THREE.Vector3();
const knee = new THREE.Vector3();
const shoulder = new THREE.Vector3();
const hand = new THREE.Vector3();
const elbow = new THREE.Vector3();
const tip = new THREE.Vector3();
const ahead = new THREE.Vector3(0, 0.15, 1);
const outward = new THREE.Vector3();

/**
 * Poses the parts, into the four instanced meshes {body, head, skis, limbs}.
 * base is where they stand (feet, the slope under them, their heading and
 * size); pose {lean, crouch 0 to 1, tuck 0 to 1, spread (arms out, 0 to 1),
 * steer, sway}.
 */
export function poseSkier(parts, base, pose) {
  const {lean, crouch, tuck, spread, steer, sway, air = 0, brake = 0} = pose;
  // The hips swing in over the inside ski, and the body stays more upright
  const height = 2.75 - crouch * 1.15;
  hip.set(Math.sin(lean) * height, Math.cos(lean) * height, -0.35);
  hip.z -= crouch * 0.35 + brake * 0.28;
  _body.compose(
    hip,
    _q.setFromEuler(
      _e.set(
        0.42 + tuck * 0.78 + crouch * 0.2 - air * 0.14,
        steer * -0.24,
        -lean * 0.42 + sway * 0.05,
        'YXZ'
      )
    ),
    _one
  );
  parts.body.setMatrixAt(0, _m.multiplyMatrices(base, _body));
  _a.set(0, 2.2, 0.02).applyMatrix4(_body);
  // The head looks where they're going
  _m.compose(
    _a,
    _q.setFromEuler(
      _e.set(0.1 + tuck * 0.12, steer * 0.32, -lean * 0.2, 'YXZ')
    ),
    _one
  );
  parts.head.setMatrixAt(0, _m.premultiply(base));

  const limb = (i, p, q) => {
    _d.subVectors(q, p);
    const thick = LIMBS[i >> 1][1];
    _s.set(thick, thick, _d.length());
    _q.setFromUnitVectors(_z, _d.normalize());
    parts.limbs.setMatrixAt(i, _m.compose(p, _q, _s).premultiply(base));
  };
  for (let k = 0; k < 2; k++) {
    const side = k ? -1 : 1;
    // The skis roll on to their edges; wedge on inner edges on brake; lift tips in air
    const inside = side * lean;
    foot.set(
      side * (0.62 + Math.abs(lean) * 0.25 + brake * 0.44),
      air * 0.22,
      inside * 0.55
    );
    _m.compose(
      foot,
      _q.setFromEuler(
        _e.set(
          -air * 0.24,
          side * (-0.02 - brake * 0.13 + air * 0.06),
          -lean * 0.82 - side * brake * 0.24,
          'YXZ'
        )
      ),
      _one
    );
    parts.skis.setMatrixAt(k, _m.premultiply(base));
    _a.copy(foot);
    _a.y += 0.35;
    _b.set(side * 0.36, -0.1, 0).applyMatrix4(_body);
    joint(_a, _b, 1.55, ahead, knee);
    limb(k, _a, knee);
    limb(2 + k, knee, _b);
    tip.copy(_a).lerp(knee, 0.45);
    limb(4 + k, _a, tip);
    // Arms: athletic forward balance in air (no stiff T-pose), tight in a tuck
    shoulder.set(side * 0.8, 1.75, 0).applyMatrix4(_body);
    const wide = 1.5 + spread * 0.52 - tuck * 1.05;
    hand
      .set(
        side * wide - lean * 0.3,
        -0.48 + spread * 0.42 + side * lean * 0.55 + tuck * 0.1,
        1.15 - spread * 0.18 + tuck * 0.55
      )
      .add(shoulder)
      .sub(_s.set(side * 0.8, 0, 0));
    outward.set(side, -0.5, -0.4);
    joint(shoulder, hand, 0.95, outward, elbow);
    limb(6 + k, shoulder, elbow);
    limb(8 + k, elbow, hand);
    _b.subVectors(hand, elbow).normalize().multiplyScalar(0.35).add(hand);
    limb(10 + k, hand, _b);
    // Poles trail cleanly behind
    tip.set(
      side * (0.35 + spread * 0.42),
      -2.05 + tuck * 1.7 + spread * 0.85,
      -2.4 - tuck * 0.7 - spread * 0.45
    );
    tip.add(hand);
    tip.y = Math.max(tip.y, 0.2);
    limb(12 + k, hand, tip);
    _b.copy(tip).lerp(hand, 0.09);
    _a.copy(tip).lerp(hand, 0.06);
    limb(14 + k, _a, _b);
  }
}
