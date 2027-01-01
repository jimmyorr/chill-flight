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
const SEAM = 0x374258;
const BOOT = 0xf0f2f4;
const DARK = 0x20252d;
const SKIN = 0xf0c49c;
const BLUSH = 0xe6ab86;
const LENS = 0x2f7fa6;
const SHINE = 0x8fd0dc;
const PACK = 0x33507a;
const SKI_TOP = 0x2aa7a0;

// A scarf for each plane color, [cloth, stripe], picked to stand out from the
// jacket, the pack it lies on and the snow
const SCARVES = {
  coral: [0x1f8288, 0xfff3dc],
  teal: [0xe8636b, 0xfff3dc],
  spruce: [0xf0ae2e, 0xfff3dc],
  cobalt: [0xd63a2f, 0xfff3dc],
  coastal: [0xe2652c, 0x223a58],
  sand: [0xc22f45, 0xfff3dc],
  burgundy: [0x5fb0cc, 0xfff3dc],
  ochre: [0x6b4596, 0xfff3dc],
};

/** Skier outfit colors matching a plane livery (or default coral/teal if
 *  omitted). White-bodied liveries put the accent on the jacket and skis so
 *  the skier always pops cleanly against bright snow. */
export function skierOutfit(planeColor) {
  if (planeColor == null) {
    return {
      jacket: JACKET,
      trim: TRIM,
      pack: PACK,
      skis: SKI_TOP,
      scarf: SCARVES.coral[0],
      scarfStripe: SCARVES.coral[1],
    };
  }
  const body = ChillFlightLogic.getPlaneBodyColor(planeColor, 0xffffff);
  const accent = ChillFlightLogic.getPlaneAccentColor(planeColor, JACKET);
  const pinstripe = ChillFlightLogic.getPlanePinstripeColor(planeColor, PACK);
  const lightBody = body === 0xffffff;
  const jacket = lightBody ? accent : body;
  const trim = lightBody ? TRIM : accent;
  const livery = ChillFlightLogic.getLiveryByColor(planeColor)?.name;
  const [scarf, scarfStripe] = SCARVES[livery] ?? SCARVES.coral;
  return {jacket, trim, pack: pinstripe, skis: jacket, scarf, scarfStripe};
}

// Rings of corners round the z or y axis, joined into a body: each is
// [along, half width, half depth, sideways middle's offset, and its x]
export function loft(b, rings, sides, color, axis) {
  const at = ([along, w, d, off = 0, ax = 0], k) => {
    const a = ((k + 0.5) / sides) * Math.PI * 2;
    const x = Math.cos(a) * w + ax;
    const o = Math.sin(a) * d + off;
    return axis === 'y' ? [x, along, o] : [x, o, along];
  };
  for (let i = 1; i < rings.length; i++) {
    const [p, q] = [rings[i - 1], rings[i]];
    const mid = (p[0] + q[0]) / 2;
    const off = ((p[3] ?? 0) + (q[3] ?? 0)) / 2;
    const x = p[4] ?? 0;
    const from = axis === 'y' ? [x, mid, off] : [x, off, mid];
    for (let k = 0; k < sides; k++) {
      const hex = typeof color === 'function' ? color(i, k) : color;
      b.quad(at(p, k), at(p, k + 1), at(q, k + 1), at(q, k), hex, from);
    }
  }
}

// A box, by its corners
const block = (b, x0, x1, y0, y1, z0, z1, hex) =>
  loft(
    b,
    [
      [y0, 0.01, 0.01, (z0 + z1) / 2],
      [y0, (x1 - x0) * 0.707, (z1 - z0) * 0.707, (z0 + z1) / 2],
      [y1, (x1 - x0) * 0.707, (z1 - z0) * 0.707, (z0 + z1) / 2],
      [y1, 0.01, 0.01, (z0 + z1) / 2],
    ].map(([y, w, d, z]) => [y, w, d, z, (x0 + x1) / 2]),
    4,
    hex,
    'y'
  );

/** The hips, in ski pants: the origin is between the hip joints. */
export function skierHips() {
  const b = new Builder();
  loft(
    b,
    [
      [-0.42, 0.02, 0.02],
      [-0.36, 0.48, 0.42],
      [-0.1, 0.67, 0.56, -0.04],
      [0.2, 0.64, 0.53, -0.02],
      [0.46, 0.57, 0.47],
      [0.47, 0.02, 0.02],
    ],
    10,
    (i) => (i === 2 ? SEAM : PANTS),
    'y'
  );
  return b.geometry();
}

/** The jacket, its origin at the hips though it starts at the waist, with a
 *  hood and a small pack. */
export function skierBody(outfit = skierOutfit()) {
  const {jacket, trim, pack, scarf} = outfit;
  const b = new Builder();
  loft(
    b,
    [
      [0.06, 0.02, 0.02],
      [0.04, 0.68, 0.56],
      [0.16, 0.7, 0.57],
      [0.46, 0.62, 0.51, 0.01],
      [0.8, 0.7, 0.55, 0.03],
      [1.2, 0.8, 0.59, 0.04],
      [1.52, 0.86, 0.57, 0.03],
      [1.8, 0.77, 0.5, 0.01],
      [2.0, 0.5, 0.42],
      [2.06, 0.02, 0.02],
    ],
    10,
    (i) => (i === 2 || i === 6 ? trim : jacket),
    'y'
  );
  // The scarf wound round the collar and knotted behind (its ends: scarf.js),
  // and the hood down under it
  loft(
    b,
    [
      [1.84, 0.46, 0.44, 0.01],
      [1.93, 0.56, 0.54, 0.01],
      [2.05, 0.55, 0.53, 0.02],
      [2.08, 0.5, 0.48, 0.02],
      [2.13, 0.52, 0.5, 0.03],
      [2.26, 0.47, 0.45, 0.03],
      [2.3, 0.32, 0.32, 0.02],
      [2.31, 0.02, 0.02, 0.02],
    ],
    10,
    scarf,
    'y'
  );
  loft(
    b,
    [
      [1.7, 0.02, 0.02, -0.5],
      [1.76, 0.34, 0.14, -0.52],
      [1.98, 0.47, 0.22, -0.46],
      [2.18, 0.4, 0.14, -0.38],
      [2.2, 0.02, 0.02, -0.36],
    ],
    8,
    (i) => (i === 3 ? trim : jacket),
    'y'
  );
  block(b, -0.2, 0.14, 1.94, 2.22, -0.68, -0.46, scarf);
  block(b, -0.03, 0.03, 0.12, 1.9, 0.38, 0.635, DARK);
  for (const s of [-1, 1]) {
    block(b, s * 0.38 - 0.13, s * 0.38 + 0.13, 0.42, 0.47, 0.3, 0.56, DARK);
    // The pack's straps
    block(b, s * 0.45 - 0.07, s * 0.45 + 0.07, 0.95, 1.86, 0.3, 0.57, DARK);
    block(b, s * 0.45 - 0.07, s * 0.45 + 0.07, 1.8, 1.92, -0.5, 0.5, DARK);
  }
  loft(
    b,
    [
      [0.4, 0.02, 0.02, -0.74],
      [0.44, 0.44, 0.27, -0.74],
      [0.8, 0.52, 0.33, -0.77],
      [1.4, 0.52, 0.33, -0.77],
      [1.46, 0.55, 0.36, -0.77],
      [1.64, 0.5, 0.31, -0.74],
      [1.74, 0.3, 0.16, -0.7],
      [1.75, 0.02, 0.02, -0.7],
    ],
    8,
    (i) => (i === 2 ? DARK : i > 4 ? trim : pack),
    'y'
  );
  // (and a pocket on it)
  block(b, -0.27, 0.27, 0.86, 1.24, -1.16, -1.0, pack);
  block(b, -0.27, 0.27, 1.24, 1.29, -1.17, -1.0, DARK);
  return b.geometry();
}

/** The head, from the neck up: a helmet and goggles. */
export function skierHead(outfit = skierOutfit()) {
  const {jacket, trim} = outfit;
  const b = new Builder();
  // The neck, the chin and the face, a warmer pulled up to the mouth
  loft(
    b,
    [
      [-0.15, 0.27, 0.27, 0],
      [0.02, 0.27, 0.28, 0.03],
      [0.1, 0.34, 0.38, 0.09],
      [0.24, 0.41, 0.45, 0.08],
      [0.5, 0.45, 0.49, 0.06],
      [0.6, 0.45, 0.48, 0.05],
    ],
    10,
    (i) => (i < 4 ? DARK : SKIN),
    'y'
  );
  b.tri(
    [-0.08, 0.38, 0.53],
    [0.08, 0.38, 0.53],
    [0, 0.4, 0.66],
    BLUSH,
    [0, 0.6, 0.4]
  );
  // The helmet: down over the ears, a rim, and a stripe over the top
  loft(
    b,
    [
      [0.1, 0.42, 0.34, -0.18],
      [0.34, 0.54, 0.47, -0.13],
      [0.62, 0.58, 0.62, -0.01],
      [0.72, 0.6, 0.65, 0],
      [0.9, 0.57, 0.62, -0.01],
      [1.1, 0.43, 0.48, -0.03],
      [1.22, 0.22, 0.26, -0.04],
      [1.26, 0.02, 0.02, -0.04],
    ],
    12,
    (i, k) => (i === 3 ? jacket : i > 3 && k % 6 === 2 ? jacket : trim),
    'y'
  );
  for (const s of [-1, 1]) {
    // Its vents
    block(b, s * 0.27 - 0.05, s * 0.27 + 0.05, 1.0, 1.13, -0.2, 0.18, DARK);
  }
  // The goggles: their strap right round, a frame and the lens in it
  loft(
    b,
    [
      [0.48, 0.565, 0.6, -0.05],
      [0.49, 0.6, 0.635, -0.05],
      [0.62, 0.615, 0.65, -0.03],
      [0.63, 0.57, 0.6, -0.03],
    ],
    12,
    DARK,
    'y'
  );
  loft(
    b,
    [
      [0.38, 0.02, 0.02, 0.46],
      [0.39, 0.4, 0.17, 0.46],
      [0.74, 0.45, 0.17, 0.48],
      [0.75, 0.02, 0.02, 0.48],
    ],
    8,
    DARK,
    'y'
  );
  loft(
    b,
    [
      [0.43, 0.35, 0.2, 0.47],
      [0.57, 0.4, 0.22, 0.48],
      [0.71, 0.4, 0.2, 0.49],
    ],
    8,
    (i) => (i === 1 ? LENS : SHINE),
    'y'
  );
  return b.geometry();
}

/** One boot, buckled up, the ski's place (the ski's own origin) at the origin. */
export function skierBoot(outfit = skierOutfit()) {
  const {trim, skis} = outfit;
  const b = new Builder();
  loft(
    b,
    [
      [0.32, 0.02, 0.02, 0.1],
      [0.33, 0.27, 0.56, 0.12],
      [0.42, 0.29, 0.59, 0.12],
      [0.58, 0.28, 0.53, 0.08],
      [0.78, 0.27, 0.38, -0.02],
      [0.86, 0.3, 0.35, 0.02],
      [1.3, 0.33, 0.36, 0.16],
      [1.36, 0.28, 0.31, 0.17],
      [1.3, 0.02, 0.02, 0.16],
    ],
    8,
    (i) => (i < 3 || i > 7 ? DARK : i === 6 ? skis : i === 7 ? DARK : BOOT),
    'y'
  );
  // Its buckles
  for (const [y, z] of [
    [0.62, 0.42],
    [0.94, 0.36],
    [1.14, 0.42],
  ]) {
    block(b, -0.17, 0.17, y, y + 0.08, z - 0.1, z + 0.09, trim);
  }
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

/** A limb, 1 long along +z and about 1 through, white to take a color:
 *  fullest near the joint it hangs from, slimmer at the other. */
export function limbModel() {
  const b = new Builder();
  loft(
    b,
    [
      [-0.12, 0.02, 0.02],
      [-0.08, 0.34, 0.34],
      [0.02, 0.48, 0.48],
      [0.3, 0.51, 0.51],
      [0.72, 0.43, 0.43],
      [1, 0.37, 0.37],
      [1.06, 0.24, 0.24],
      [1.08, 0.02, 0.02],
    ],
    8,
    0xffffff,
    'z'
  );
  return b.geometry();
}

// Each limb: its thickness and color. Left (+x) then right.
const LIMBS = [
  ['shin', 0.62, PANTS],
  ['thigh', 0.82, PANTS],
  ['arm', 0.58, JACKET],
  ['forearm', 0.48, JACKET],
  ['cuff', 0.5, DARK],
  ['glove', 0.42, DARK],
  ['pole', 0.1, 0x9aa4ae],
  ['basket', 0.4, DARK],
];
const [SHIN, THIGH, ARM, FOREARM, CUFF, GLOVE, STICK, BASKET] = LIMBS.map(
  (_, i) => i * 2
);
export const LIMB_COUNT = LIMBS.length * 2;
export const limbColor = (i, outfit = null) => {
  const [name, , base] = LIMBS[i >> 1];
  if (!outfit) return base;
  return name === 'arm' || name === 'forearm' ? outfit.jacket : base;
};

/** The meshes that make a skier: name -> [geometry, how many]. */
export const skierParts = (outfit = skierOutfit()) => ({
  body: [skierBody(outfit), 1],
  hips: [skierHips(), 1],
  head: [skierHead(outfit), 1],
  boots: [skierBoot(outfit), 2],
  skis: [skiModel(outfit), 2],
  limbs: [limbModel(), LIMB_COUNT],
});

const {clamp, smoothstep} = THREE.MathUtils;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _body = new THREE.Matrix4();
const _hips = new THREE.Matrix4();
const _ski = new THREE.Matrix4();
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

const WAIST = 0.32; // Where the chest turns on the hips
const REACH = 1.88; // An arm's, a little short of straight
const hip = new THREE.Vector3();
const waist = new THREE.Vector3();
const foot = new THREE.Vector3();
const knee = new THREE.Vector3();
const shoulder = new THREE.Vector3();
const hand = new THREE.Vector3();
const elbow = new THREE.Vector3();
const tip = new THREE.Vector3();
const ahead = new THREE.Vector3();
const outward = new THREE.Vector3();

// Something turned (x, y, z radians) about the waist, wherever that is
function atWaist(out, x, y, z) {
  _q.setFromEuler(_e.set(x, y, z, 'YXZ'));
  out.compose(waist, _q, _one);
  return out.multiply(_m.makeTranslation(0, -WAIST, 0));
}

/** The hips under a chest (its matrix, as skierBody's origin has it), turned
 *  back by `pitch` and `yaw` at the waist: into out. */
export function hipsUnder(chest, pitch, yaw, out) {
  _q.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ'));
  out.makeTranslation(0, WAIST, 0);
  out.multiply(_m.makeRotationFromQuaternion(_q));
  out.multiply(_m.makeTranslation(0, -WAIST, 0));
  return out.premultiply(chest);
}

/** A pose with nothing going on, to start from. */
export const skierPose = () => ({
  lean: 0, // Into the turn, radians, + to the left (+x)
  crouch: 0, // 0 to 1
  tuck: 0, // 0 to 1
  spread: 0, // Arms out for balance, 0 to 1
  steer: 0, // Where they mean to go, -1 to 1
  sway: 0, // -1 to 1, to and fro
  air: 0, // 0 to 1, off the ground
  brake: 0, // 0 to 1, the skis in a wedge
  plant: 0, // The pole going in for the next turn, + the left one, -1 to 1
  grab: 0, // A hand down to the ski, in a long jump, 0 to 1
  rest: 0, // Stood still, 0 to 1
  cheer: 0, // Arms up at the bottom, 0 to 1
  flail: 0, // Head over heels, 0 to 1
  time: 0, // Seconds, for what waves
  chest: new THREE.Matrix4(), // (set for you: where the jacket is, for scarf.js)
});

/**
 * Poses the parts (skierParts), instanced meshes. base is where they stand
 * (feet, the slope under them, their heading and size); pose as skierPose.
 */
export function poseSkier(parts, base, pose) {
  const {lean, crouch, tuck, spread, steer, sway} = pose;
  const {air = 0, brake = 0, plant = 0, grab = 0, rest = 0} = pose;
  const {cheer = 0, flail = 0, time = 0, chest = null} = pose;
  const tilt = Math.abs(lean);
  // The hips swing in over the inside ski while the chest stays upright, and
  // faces down the hill as the skis come round under it
  const height = 2.72 - crouch * 1.12 + rest * 0.36;
  hip.set(Math.sin(lean) * height, Math.cos(lean) * height, -0.38);
  hip.z += rest * 0.26 - crouch * 0.4 - brake * 0.25 + air * 0.1;
  hip.x += sway * 0.05 * rest;
  const twist = clamp(lean * 0.62 + steer * 0.12, -0.6, 0.6) * (1 - tuck * 0.6);
  const pitch =
    0.2 + tuck * 0.34 + crouch * 0.22 - air * 0.1 - rest * 0.18 + flail * 0.2;
  _hips.compose(
    hip,
    _q.setFromEuler(_e.set(pitch, -twist * 0.3, -lean * 0.72, 'YXZ')),
    _one
  );
  parts.hips?.setMatrixAt(0, _m.multiplyMatrices(base, _hips));
  waist.set(0, WAIST, 0).applyMatrix4(_hips);
  atWaist(
    _body,
    0.46 +
      tuck * 0.74 +
      crouch * 0.18 -
      air * 0.12 -
      rest * (0.38 + sway * 0.015) -
      cheer * 0.14,
    -twist + plant * -0.14 + grab * 0.35 + rest * sway * 0.04,
    -lean * 0.2 + sway * 0.04 * (1 - rest) - plant * 0.07 - grab * 0.2
  );
  parts.body.setMatrixAt(0, _m.multiplyMatrices(base, _body));
  chest?.copy(_m);
  // The head looks where they're going, and about once they've stopped
  _a.set(0, 2.2, 0.03).applyMatrix4(_body);
  const about = rest * Math.sin(time * 0.55) * 0.45 * (1 - cheer);
  _m.compose(
    _a,
    _q.setFromEuler(
      _e.set(
        0.08 + tuck * 0.14 - cheer * 0.22 + grab * 0.15 + flail * 0.3,
        steer * 0.36 + about,
        -lean * 0.14,
        'YXZ'
      )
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
    const thrash = flail * Math.sin(time * 13 + k * 2.4);
    // The skis roll on to their edges, the inside one ahead and drawn up; in a
    // wedge on their inner edges to brake; their tips up in the air
    const inside = clamp(side * lean * 1.6, -1, 1);
    const edge = lean * 0.82 + side * brake * 0.24;
    foot.set(
      side * (0.62 + tilt * 0.25 + brake * 0.44 - air * 0.12),
      Math.abs(Math.sin(edge)) * 0.2 +
        Math.max(0, inside) * 0.16 +
        air * (0.3 + (k ? 0.12 : 0)) +
        grab * 0.35 +
        flail * 0.3,
      inside * 0.24 * (1 - brake) + thrash * 0.4 + air * (k ? 0.12 : -0.12)
    );
    _ski.compose(
      foot,
      _q.setFromEuler(
        _e.set(
          -air * 0.2 - grab * 0.12 + thrash * 0.55,
          side * (-0.02 - brake * 0.15 + air * 0.05 + flail * 0.25) +
            thrash * 0.2,
          -edge - grab * 0.25,
          'YXZ'
        )
      ),
      _one
    );
    parts.skis.setMatrixAt(k, _m.multiplyMatrices(base, _ski));
    parts.boots?.setMatrixAt(k, _m);
    _a.set(0, 0.45, 0).applyMatrix4(_ski);
    _b.set(side * 0.34, -0.1, 0).applyMatrix4(_hips);
    // (the knees go into the turn, and in towards each other to brake)
    ahead.set(lean * 0.55 - side * brake * 0.4 + side * 0.06, 0.15, 1);
    joint(_a, _b, 1.5, ahead, knee);
    limb(THIGH + k, _b, knee);
    _b.copy(_a).lerp(knee, 0.3);
    limb(SHIN + k, knee, _b);

    // --- An arm: ahead and apart, out in the air, in for a tuck
    shoulder.set(side * 0.8, 1.7, 0.02).applyMatrix4(_body);
    const wide = 1.42 + spread * 0.62 - tuck * 1.0;
    hand.set(
      side * wide - lean * 0.2,
      -0.72 + spread * 0.62 + side * lean * 0.4 + tuck * 0.34,
      1.28 - spread * 0.35 + tuck * 0.42
    );
    hand.x += Math.sin(time * 5 + k * 2) * 0.09 * spread;
    hand.y += Math.sin(time * 6.3 + k * 2.6) * 0.16 * spread;
    // The poles trail behind them
    tip.set(
      side * (0.34 + spread * 0.42),
      -1.95 + tuck * 1.62 + spread * 0.75,
      -2.3 - tuck * 0.8 - spread * 0.4
    );
    // One swings ahead to go in where the next turn starts
    const reach = Math.max(0, plant * side);
    if (reach > 0) {
      const u = smoothstep(reach, 0, 1);
      hand.lerp(_b.set(side * 1.3, -0.42, 1.62), u);
      tip.lerp(_b.set(side * 0.3, -2.7, 0.75), u);
    }
    // Stood still, they're planted either side
    if (rest > 0) {
      const u = smoothstep(rest, 0, 1);
      hand.lerp(_b.set(side * 1.25, -1.1, 1.1), u);
      tip.lerp(_b.set(side * 0.22, -2.72, 0.18), u);
    }
    if (cheer > 0) {
      const wave = Math.sin(time * 7 + k * 1.3) * 0.12;
      hand.lerp(_b.set(side * (0.95 + wave), 1.55 + wave, 0.35), cheer);
      tip.lerp(_b.set(side * 1.1, 2.5, -0.9), cheer);
    }
    if (flail > 0) {
      const a = time * 11 + k * 2.2;
      _b.set(side * 1.35, Math.sin(a) * 1.2, Math.cos(a) * 1.1);
      hand.lerp(_b, flail);
      tip.lerp(_b.set(side * 1.4, Math.sin(a + 0.6) * 2, -1.7), flail);
    }
    hand.x -= side * 0.8;
    hand.add(shoulder);
    // (the right hand down to its ski)
    if (k && grab > 0) {
      hand.lerp(_b.set(-0.3, 0.45, 0.75).applyMatrix4(_ski), grab);
      tip.lerp(_b.set(-1.6, 0.9, -2.2), grab);
    }
    const far = hand.distanceTo(shoulder);
    if (far > REACH) hand.lerp(shoulder, 1 - REACH / far);
    outward.set(side, -0.55 + cheer * 0.5, -0.45);
    joint(shoulder, hand, 0.96, outward, elbow);
    limb(ARM + k, shoulder, elbow);
    limb(FOREARM + k, elbow, hand);
    _d.subVectors(hand, elbow).normalize();
    _a.copy(hand).addScaledVector(_d, -0.16);
    _b.copy(hand).addScaledVector(_d, 0.02);
    limb(CUFF + k, _a, _b);
    _d.subVectors(hand, elbow).normalize();
    _b.copy(hand).addScaledVector(_d, 0.34);
    limb(GLOVE + k, hand, _b);
    // The pole, from the fist
    hand.addScaledVector(_d.subVectors(hand, elbow).normalize(), 0.16);
    tip.add(hand);
    if (!air && !flail) tip.y = Math.max(tip.y, 0.1);
    _d.subVectors(tip, hand).normalize();
    _a.copy(hand).addScaledVector(_d, -0.28);
    limb(STICK + k, _a, tip);
    _a.copy(tip).lerp(hand, 0.06);
    _b.copy(tip).lerp(hand, 0.09);
    limb(BASKET + k, _a, _b);
  }
}
