// --- THE GOLFER ---
// The one you play on a golf course (golf.js): what they're built of, how each
// joint goes for a pose, and the moves themselves (a swing, a putt, a walk, how
// they take the result). About 5.8 tall, the feet at 0, facing the ball (+z)
// with the green off to the left (+x). Clubs are in golf-models.js.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {Builder} from './rail-models.js';
import {box} from './ferry-models.js';
import {joint, loft} from './ski-models.js';
import {CLUB_FIT} from './golf-models.js';

const SHIRT = 0xf3ead6;
const BAND = 0x3f8f86;
const TROUSERS = 0x44506a;
const CREASE = 0x3a4560;
const SHOE = 0xf6f3ec;
const SADDLE = 0x5a4334;
const SOLE = 0x2f333b;
const SKIN = 0xf0c49c;
const BLUSH = 0xe6ab86;
const HAIR = 0x4b3527;
const EYE = 0x2b2522;
const GLOVE = 0xfbfaf6;
const STEEL = 0xc3c9cf;
const DARK = 0x2a2f38;

/** The golfer's colors to match a plane's livery (or cream and teal without
 *  one): its body color for the shirt and the cap's peak, its accent for the
 *  collar, the stripe and the cap. */
export function golferOutfit(planeColor) {
  if (planeColor == null) return {shirt: SHIRT, band: BAND};
  const body = ChillFlightLogic.getPlaneBodyColor(planeColor, SHIRT);
  const accent = ChillFlightLogic.getPlaneAccentColor(planeColor, BAND);
  return {
    shirt: body === 0xffffff ? 0xf7f4ec : body,
    band: accent,
  };
}

/** The hips, in trousers and a belt: the origin is between the hip joints. */
export function golferHips() {
  const b = new Builder();
  loft(
    b,
    [
      [-0.36, 0.02, 0.02],
      [-0.3, 0.44, 0.38],
      [-0.08, 0.61, 0.5, -0.03],
      [0.2, 0.58, 0.47, -0.01],
      [0.36, 0.56, 0.46],
      [0.48, 0.585, 0.485],
      [0.5, 0.02, 0.02],
    ],
    10,
    (i) => (i === 5 ? SADDLE : i === 4 ? CREASE : TROUSERS),
    'y'
  );
  box(b, -0.09, 0.09, 0.36, 0.48, 0.44, 0.5, STEEL);
  // The scorecard in a back pocket
  box(b, -0.42, -0.2, 0.0, 0.3, -0.52, -0.46, SHOE);
  return b.geometry();
}

/** The chest, in a polo shirt: the origin is the waist, the neck at 1.6. */
export function golferBody(outfit = golferOutfit()) {
  const {shirt, band} = outfit;
  const b = new Builder();
  loft(
    b,
    [
      [-0.02, 0.02, 0.02],
      [0, 0.46, 0.36],
      [0.13, 0.54, 0.44],
      [0.32, 0.56, 0.45, 0.01],
      [0.62, 0.64, 0.48, 0.02],
      [0.86, 0.69, 0.5, 0.03],
      [1.12, 0.72, 0.48, 0.02],
      [1.36, 0.62, 0.41],
      [1.52, 0.36, 0.31, 0.01],
      [1.56, 0.02, 0.02],
    ],
    10,
    (i) => (i === 5 ? band : shirt),
    'y'
  );
  // Its collar, open at the front, and buttons
  loft(
    b,
    [
      [1.44, 0.42, 0.37, 0.02],
      [1.52, 0.4, 0.35, 0.02],
      [1.66, 0.29, 0.28, 0],
      [1.67, 0.24, 0.23, 0],
    ],
    10,
    band,
    'y'
  );
  box(b, -0.07, 0.07, 1.0, 1.46, 0.36, 0.49, band);
  for (const y of [1.08, 1.24]) {
    box(b, -0.025, 0.025, y, y + 0.05, 0.48, 0.51, GLOVE);
  }
  return b.geometry();
}

/** The head, from the neck (the origin) up, in a cap. */
export function golferHead(outfit = golferOutfit()) {
  const {shirt, band} = outfit;
  const b = new Builder();
  loft(
    b,
    [
      [-0.2, 0.21, 0.21, -0.02],
      [0.1, 0.21, 0.22, -0.01],
      [0.14, 0.24, 0.26, 0.09],
      [0.26, 0.37, 0.4, 0.07],
      [0.46, 0.45, 0.47, 0.04],
      [0.72, 0.47, 0.49, 0.02],
      [0.9, 0.42, 0.44, 0.01],
      [0.92, 0.02, 0.02, 0],
    ],
    12,
    // (hair at the back and the sides, down to the neck)
    (i, k) => ((i >= 4 && k > 5) || (i === 3 && k > 6 && k < 11) ? HAIR : SKIN),
    'y'
  );
  for (const s of [-1, 1]) {
    box(b, s * 0.41, s * 0.53, 0.4, 0.62, -0.05, 0.09, BLUSH);
    box(b, s * 0.13, s * 0.22, 0.5, 0.64, 0.4, 0.52, EYE);
    box(b, s * 0.11, s * 0.25, 0.67, 0.7, 0.4, 0.52, HAIR);
    // Sideburns
    box(b, s * 0.4, s * 0.475, 0.42, 0.7, 0.08, 0.2, HAIR);
  }
  // The nose, and a smile
  b.tri(
    [-0.06, 0.42, 0.48],
    [0.06, 0.42, 0.48],
    [0, 0.44, 0.61],
    BLUSH,
    [0, 0.6, 0.4]
  );
  b.tri(
    [-0.06, 0.42, 0.48],
    [0, 0.58, 0.5],
    [0, 0.44, 0.61],
    BLUSH,
    [0.2, 0.45, 0.4]
  );
  b.tri(
    [0.06, 0.42, 0.48],
    [0, 0.58, 0.5],
    [0, 0.44, 0.61],
    BLUSH,
    [-0.2, 0.45, 0.4]
  );
  box(b, -0.1, 0.1, 0.3, 0.33, 0.4, 0.485, 0xb5624f);
  // The cap: its crown in panels, a button, and the peak curving down
  loft(
    b,
    [
      [0.7, 0.5, 0.52, 0.01],
      [0.86, 0.5, 0.52, 0],
      [1.02, 0.43, 0.45, -0.01],
      [1.15, 0.26, 0.28, -0.02],
      [1.2, 0.02, 0.02, -0.02],
    ],
    12,
    (i, k) => (i === 1 || (k > 0 && k < 5 && i < 4) ? band : shirt),
    'y'
  );
  box(b, -0.04, 0.04, 1.17, 1.23, -0.06, 0.02, shirt);
  const PEAK = 8;
  const rim = (k, far, down) => {
    const a = (0.12 + (0.76 * k) / PEAK) * Math.PI;
    const x = Math.cos(a);
    const z = Math.sin(a);
    return [
      x * (0.5 + far * 0.04),
      0.76 - down - x * x * 0.09,
      z * 0.5 + far * 0.46 * z ** 1.4,
    ];
  };
  for (let k = 0; k < PEAK; k++) {
    const [p, q] = [rim(k, 0, 0), rim(k + 1, 0, 0)];
    const [r, s] = [rim(k + 1, 1, 0.07), rim(k, 1, 0.07)];
    b.quad(p, q, r, s, shirt, [0, 0, 0.5]);
    const lower = [p, q, r, s].map(([x, y, z]) => [x, y - 0.035, z]);
    b.quad(...lower, band, [0, 2, 0.5]);
    b.quad(s, r, lower[2], lower[3], shirt, [0, 0.7, 0.4]);
  }
  return b.geometry();
}

/** A shoe, from the ankle (the origin), its toe towards +z. */
export function golferShoe() {
  const b = new Builder();
  const ring = (z, w, low, high, hex) => ({z, w, low, high, hex});
  const rings = [
    ring(-0.3, 0.1, -0.2, -0.02, SADDLE),
    ring(-0.24, 0.2, -0.2, 0.06, SADDLE),
    ring(0.08, 0.21, -0.2, 0.08, SHOE),
    ring(0.26, 0.23, -0.2, -0.02, SADDLE),
    ring(0.48, 0.24, -0.2, -0.07, SHOE),
    ring(0.63, 0.17, -0.2, -0.11, SHOE),
    ring(0.68, 0.06, -0.19, -0.16, SHOE),
  ];
  for (let i = 1; i < rings.length; i++) {
    const [p, q] = [rings[i - 1], rings[i]];
    const mid = [0, -0.1, (p.z + q.z) / 2];
    const top = (r, s) => [s * r.w * 0.62, r.high, r.z];
    const low = (r, s) => [s * r.w, r.low, r.z];
    b.quad(top(p, -1), top(p, 1), top(q, 1), top(q, -1), q.hex, mid);
    for (const s of [-1, 1]) {
      b.quad(top(p, s), low(p, s), low(q, s), top(q, s), q.hex, mid);
      const down = (r) => [s * (r.w + 0.015), r.low - 0.045, r.z];
      b.quad(low(p, s), down(p), down(q), low(q, s), SOLE, mid);
    }
    b.quad(
      [-p.w, -0.245, p.z],
      [p.w, -0.245, p.z],
      [q.w, -0.245, q.z],
      [-q.w, -0.245, q.z],
      SOLE,
      mid
    );
  }
  return b.geometry();
}

/** A limb a unit long and across, along +z: fullest near the joint it hangs
 *  from, slimmer at the other. */
export function golferLimb() {
  const b = new Builder();
  loft(
    b,
    [
      [-0.12, 0.02, 0.02],
      [-0.08, 0.34, 0.34],
      [0.02, 0.48, 0.48],
      [0.28, 0.5, 0.5],
      [0.7, 0.4, 0.4],
      [1, 0.33, 0.33],
      [1.05, 0.2, 0.2],
      [1.06, 0.02, 0.02],
    ],
    8,
    0xffffff,
    'z'
  );
  return b.geometry();
}

// Each limb: its thickness and color, left (+x) then right. The club's shaft
// and grip are the last two (its head has a mesh of its own)
const LIMBS = [
  [0.52, TROUSERS], // shin
  [0.64, TROUSERS], // thigh
  [0.56, SHIRT], // sleeve
  [0.36, SKIN], // upper arm
  [0.33, SKIN], // forearm
  [0.36, SKIN], // hand
];
const [SHIN, THIGH, SLEEVE, ARM, FOREARM, HAND] = [0, 2, 4, 6, 8, 10];
const SHAFT = LIMBS.length * 2;
export const GOLFER_LIMBS = SHAFT + 2;
export const golferColor = (i, outfit = null, clubId = 'long') => {
  if (i === SHAFT) return clubId === 'driver' ? 0x2c3442 : STEEL;
  if (i === SHAFT + 1) return DARK;
  if (i === HAND) return GLOVE; // (on the left hand)
  if (outfit && (i === SLEEVE || i === SLEEVE + 1)) return outfit.shirt;
  return LIMBS[i >> 1][1];
};

/** The meshes that make a golfer: name -> [geometry, how many]. (The club's
 *  head goes with them, as `clubHead`.) */
export const golferParts = (outfit = golferOutfit()) => ({
  body: [golferBody(outfit), 1],
  head: [golferHead(outfit), 1],
  hips: [golferHips(), 1],
  shoes: [golferShoe(), 2],
  limbs: [golferLimb(), GOLFER_LIMBS],
});

// --- HOW THE JOINTS GO ---

const {clamp, lerp, smoothstep} = THREE.MathUtils;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const ONE = new THREE.Vector3(1, 1, 1);
const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _hips = new THREE.Matrix4();
const _chest = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _s = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const at = new THREE.Vector3();
const foot = new THREE.Vector3();
const socket = new THREE.Vector3();
const knee = new THREE.Vector3();
const shoulders = [new THREE.Vector3(), new THREE.Vector3()];
const elbow = new THREE.Vector3();
const hands = new THREE.Vector3();
const grip = new THREE.Vector3();
const tip = new THREE.Vector3();
const pivot = new THREE.Vector3();
const down = new THREE.Vector3();
const pole = new THREE.Vector3();
const out = new THREE.Vector3();

const LEG = 1.3; // Its two halves, each this long, and an arm's
const UPPER = 0.98;
const REACH = 1.93; // From a shoulder to the club

/** A pose with nothing going on, to start from. */
export const newPose = () => ({
  swing: 0, // Radians the arms are back; less than 0 once they're through
  hinge: 0, // The wrists', the same way
  hips: 0, // How far round they've turned, less than 0 going back
  chest: 0,
  shift: 0, // The weight, on to the front foot (+) or the back one
  heel: 0, // The back heel, 0 to 1 up
  rise: 0, // Out of the bend to the ball as they follow through, 0 to 1
  stand: 0, // 0 bent to the ball, 1 upright with the club at their side
  walk: 0, // Radians into a stride, and how long one is, 0 to 1
  stride: 0,
  look: 0, // The head, 0 on the ball to 1 down the hole
  nod: 0, // (and down a bit more than that)
  pump: 0, // A fist at the shoulder, 0 to 1, and how far it's pulled down
  pull: 0,
  cheer: 0, // Both arms up
  hop: 0, // Off the ground
  slump: 0, // Not that one, 0 to 1
  club: 'long',
  ballDy: 0, // The ball's height less the feet's
});

/**
 * Poses the parts (golferParts, and the club's head), in instanced meshes.
 * `base` is where they stand, `pose` as newPose has it.
 */
export function poseGolfer(parts, base, pose) {
  const {swing, stand, walk, stride, look} = pose;
  const {hinge = 0, shift = 0, heel = 0, rise = 0, nod = 0} = pose;
  const {pump = 0, pull = 0, cheer = 0, hop = 0, slump = 0} = pose;
  const fit = CLUB_FIT[pose.club] ?? CLUB_FIT.long;
  const ballDy = clamp(pose.ballDy ?? 0, -0.55, 0.55);
  const carry = clamp(stand, 0, 1);
  const bent = (1 - carry) * fit.bend;
  const going = Math.min(1, stride * 3);
  const still = carry * (1 - going);
  const step = Math.sin(walk) * stride;

  // The hips: a little sway and turn over whichever foot they're on
  const hipTurn = (pose.hips ?? -swing * 0.3) * (1 - carry) - step * 0.2;
  at.set(
    shift * (1 - carry) + still * -0.08 - Math.cos(walk) * 0.07 * stride,
    2.78 -
      bent * lerp(0.26, 0.06, rise) -
      stride * 0.15 +
      Math.abs(Math.cos(walk)) * 0.13 * stride -
      slump * 0.03 +
      hop,
    -0.4 * bent * (1 - rise)
  );
  _q.setFromAxisAngle(Y, hipTurn);
  _q.multiply(_r.setFromAxisAngle(X, 0.4 * bent * (1 - rise) + 0.05 * going));
  _q.multiply(
    _r.setFromAxisAngle(Z, still * -0.05 + Math.cos(walk) * 0.05 * stride)
  );
  _hips.compose(at, _q, ONE);
  parts.hips?.setMatrixAt(0, _m.multiplyMatrices(base, _hips));

  // The chest leans from the waist, then turns about that lean
  const lean =
    0.74 * bent * (1 - rise * 0.95) +
    0.07 * going +
    slump * 0.3 -
    cheer * 0.12 +
    pump * 0.05;
  const turn = (pose.chest ?? -swing * 0.55) * (1 - carry) + step * 0.22;
  const side = (0.1 - rise * 0.02) * bent + still * 0.04 + shift * 0.2 * bent;
  _q.setFromAxisAngle(X, lean);
  _q.multiply(_r.setFromAxisAngle(Z, side));
  // (where the club goes round, whichever way they've turned)
  _a.set(0, 0.36, 0).applyMatrix4(_hips);
  pivot.set(0, 1.24, 0.06).applyQuaternion(_q).add(_a);
  _q.multiply(_r.setFromAxisAngle(Y, turn));
  _chest.compose(_a, _q, ONE);
  parts.body.setMatrixAt(0, _m.multiplyMatrices(base, _chest));

  // The head stays with the ball while the rest turns under it
  _a.set(0, 1.62, 0.02).applyMatrix4(_chest);
  _q.setFromAxisAngle(Y, look * 1.35 + step * 0.05);
  _q.multiply(
    _r.setFromAxisAngle(
      X,
      0.68 * bent * (1 - clamp(look, 0, 1)) +
        slump * 0.5 +
        nod -
        cheer * 0.3 -
        0.02
    )
  );
  _q.multiply(_r.setFromAxisAngle(Z, bent * 0.07 * (1 - rise)));
  _m.compose(_a, _q, ONE);
  parts.head.setMatrixAt(0, _m.premultiply(base));

  const limb = (i, p, q, thick = LIMBS[i >> 1]?.[0]) => {
    _d.subVectors(q, p);
    _s.set(thick, thick, Math.max(0.01, _d.length()));
    _q.setFromUnitVectors(Z, _d.normalize());
    parts.limbs.setMatrixAt(i, _m.compose(p, _q, _s).premultiply(base));
  };

  // --- The club ---
  // The hands go round on a plane through the shoulders and the ball, so that
  // the club's sole sits on the turf at address
  pivot.x = 0;
  const targetY = Math.max(fit.lift, ballDy + fit.lift);
  // (as it was at address, or it'd reach further as they come up out of it)
  down.set(0, targetY, fit.ahead).sub(pivot).setX(0);
  const reachToBall = down.length();
  down.normalize();
  const clubLen = clamp(reachToBall - fit.arms, 2.05, 2.75);
  const armsLen = Math.min(fit.arms, reachToBall - 2.05);
  const around = (angle, far, to) =>
    to
      .copy(down)
      .multiplyScalar(Math.cos(angle) * far)
      .setX(-Math.sin(angle) * far);
  around(swing, armsLen, hands).add(pivot);
  shoulders.forEach((s, k) =>
    s
      .set(k ? -0.66 : 0.66, 1.26 - slump * 0.1 + cheer * 0.1, slump * 0.12)
      .applyMatrix4(_chest)
  );
  // (no further than both arms reach)
  if (Math.abs(swing) > 0.3) {
    for (let i = 0; i < 4; i++) {
      const s = shoulders[i % 2];
      const far = hands.distanceTo(s);
      if (far > REACH) hands.lerp(s, 1 - REACH / far);
    }
  }
  around(swing + hinge, clubLen, tip).add(hands);
  if (carry < 0.5 && Math.abs(swing) < 0.35 && tip.y < targetY) {
    tip.y = targetY;
  }
  if (carry > 0) {
    // At their side: swinging along as they walk, or stood on by the foot
    _a.set(-0.92, 2.42, 0.2 - step * 0.5);
    _b.set(-1.1, 1.35, 2.25 - step * 0.2).lerp(_a, 0.02);
    out.set(-1.02, 2.62 - slump * 0.06, 0.42);
    pole.set(-1.2, fit.lift + 0.02, 0.62);
    _a.lerp(out, 1 - going);
    _b.lerp(pole, 1 - going);
    if (cheer > 0) {
      _a.lerp(out.set(-1.12, 5.75 + hop, 0.35), cheer);
      _b.lerp(pole.set(-1.75, 7.75 + hop, 0.1), cheer);
    }
    hands.lerp(_a, carry);
    tip.lerp(_b, carry);
    // (round in front of them on the way there, not through them)
    const clear = Math.sin(Math.PI * carry) * 0.9;
    hands.z += clear;
    tip.z += clear;
    _d.subVectors(tip, hands).normalize();
    const far = hands.distanceTo(shoulders[1]);
    if (far > REACH) hands.lerp(shoulders[1], 1 - REACH / far);
    tip.copy(hands).addScaledVector(_d, lerp(clubLen, 2.62, carry));
    if (tip.y < fit.lift && hop === 0) tip.y = fit.lift;
  }

  for (let k = 0; k < 2; k++) {
    const sign = k ? -1 : 1;
    // --- A leg: planted at address, or heel, sole and toe through a stride
    const phase = walk + (k ? Math.PI : 0);
    const along = Math.sin(phase);
    const lift = Math.max(0, Math.cos(phase)) * stride;
    const up = k ? heel * (1 - carry) : 0;
    let pitch = (along > 0 ? -0.38 : -0.62) * along * stride + up * 0.95;
    if (hop > 0) pitch = Math.min(0.8, hop * 2.4);
    foot.set(
      sign * (0.4 - 0.16 * going * carry + 0.3 * bent) + up * 0.24,
      0.245 + lift * 0.42 + Math.max(0, Math.sin(pitch)) * 0.55 + hop * 0.9,
      along * 0.98 * stride + up * 0.22 - (still && k ? 0 : still * -0.12)
    );
    const toes =
      sign * (0.12 + 0.12 * bent + 0.1 * still) + (k ? up * 0.95 : 0);
    _q.setFromAxisAngle(Y, toes);
    _q.multiply(_r.setFromAxisAngle(X, pitch));
    parts.shoes?.setMatrixAt(k, _m.compose(foot, _q, ONE).premultiply(base));
    socket.set(sign * 0.3, -0.1, 0).applyMatrix4(_hips);
    // (the knee goes the way the toes do; the front one gives as they turn
    // back)
    pole.set(Math.sin(toes) + (k ? 0 : Math.min(0, hipTurn) * 0.5), 0.1, 1);
    joint(foot, socket, LEG, pole, knee);
    limb(SHIN + k, knee, foot);
    limb(THIGH + k, socket, knee);

    // --- An arm: both on the grip, the left above the right
    const shoulder = shoulders[k];
    _d.subVectors(tip, hands).normalize();
    grip.copy(hands).addScaledVector(_d, k ? 0.2 : -0.06);
    if (!k && carry > 0) {
      // (or free, once they're up)
      _a.set(0.98 - going * 0.05, 2.42 + going * 0.1, 0.24 + step * -0.95);
      _a.lerp(out.set(0.86, 4.55 - pull * 0.75, 1.15), pump);
      _a.lerp(out.set(1.12, 6.0 + hop, 0.35), cheer);
      _a.y -= slump * 0.06;
      grip.lerp(_a, carry);
      const far = grip.distanceTo(shoulder);
      if (far > REACH) grip.lerp(shoulder, 1 - REACH / far);
    }
    pole
      .set(sign * 0.45, -0.9, -0.35 - carry * 0.5)
      .applyAxisAngle(Y, turn * 0.8);
    joint(shoulder, grip, UPPER, pole, elbow);
    limb(ARM + k, shoulder, elbow);
    limb(SLEEVE + k, shoulder, _b.copy(shoulder).lerp(elbow, 0.62));
    limb(FOREARM + k, elbow, grip);
    _b.subVectors(grip, elbow).normalize().multiplyScalar(0.27).add(grip);
    limb(HAND + k, _a.copy(grip).lerp(elbow, 0.05), _b);
  }

  _d.subVectors(tip, hands).normalize();
  limb(SHAFT, hands, tip, pose.club === 'driver' ? 0.095 : 0.085);
  _a.copy(hands).addScaledVector(_d, -0.35);
  _b.copy(hands).addScaledVector(_d, 0.6);
  limb(SHAFT + 1, _a, _b, 0.15);
  if (!parts.clubHead) return;
  // Its head, at the angle that lays the sole flat on the turf at address
  _y.copy(_d).negate();
  out.copy(Z).addScaledVector(_y, -_y.z);
  if (out.lengthSq() < 0.01) out.copy(X);
  out.normalize();
  _x.crossVectors(_y, out).normalize();
  out.crossVectors(_x, _y).normalize();
  const lie =
    carry > 0 && (going > 0.1 || cheer > 0.1)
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

// --- THE MOVES ---

const FULL = 2.2; // Radians the arms go back for a full shot
const HINGE = 1.5; // and the wrists with them
const PUTT = 0.5;
const cocked = (back) => HINGE * smoothstep(back, 0.08, 0.85);

/** Taking it back, `back` 0 to 1 of the way. */
export function swingBack(pose, back, putting) {
  pose.heel = pose.rise = 0;
  if (putting) {
    // The shoulders rock, and nothing else
    pose.swing = back * PUTT;
    pose.chest = -back * 0.2;
    pose.hinge = pose.hips = pose.shift = 0;
    return;
  }
  pose.swing = back * FULL;
  pose.hinge = cocked(back);
  pose.chest = -back * 1.4;
  pose.hips = -back * 0.62;
  pose.shift = -0.2 * Math.sin((back * Math.PI) / 2);
}

/** Down to the ball from there, `u` 0 to 1: the hips go first, then the chest
 *  and the arms, and the wrists let go last. */
export function swingDown(pose, back, u, putting) {
  if (putting) {
    swingBack(pose, back * (1 - u * u), true);
    return;
  }
  const hips = smoothstep(u, 0, 0.9);
  pose.swing = back * FULL * (1 - u * u);
  pose.hinge = cocked(back) * (1 - u ** 4);
  pose.hips = back * lerp(-0.62, 0.55, hips);
  pose.chest = back * lerp(-1.4, 0.15, u ** 1.5);
  pose.shift = back * lerp(-0.2, 0.18, hips);
}

/** On through it, `u` 0 to 1, after one hit `power` 0 to 1: up on to the front
 *  foot, facing the hole, the club round behind them. */
export function swingThrough(pose, power, u, putting) {
  const on = 1 - (1 - u) ** 3;
  if (putting) {
    const far = 0.2 + 0.4 * power;
    pose.swing = -far * on;
    pose.chest = far * 0.4 * on;
    pose.hinge = pose.hips = pose.shift = pose.heel = pose.rise = 0;
    return;
  }
  const full = 0.4 + 0.6 * Math.min(1, power * 1.3);
  pose.swing = -2.65 * full * on;
  pose.hinge = -1.75 * full * smoothstep(u, 0.15, 0.95);
  pose.hips = full * lerp(0.55, 1.4, on);
  pose.chest = full * lerp(0.15, 1.75, on);
  pose.shift = full * lerp(0.18, 0.42, on);
  pose.heel = full * smoothstep(u, 0.05, 0.7);
  pose.rise = full * smoothstep(u, 0.1, 0.9);
}

/** Thinking about it: the club waggled now and then, a look down the hole, and
 *  the weight from foot to foot. */
export function fidget(pose, time, putting) {
  const t = time % 6.5;
  const wag = smoothstep(t, 0.6, 0.9) * (1 - smoothstep(t, 2, 2.3));
  if (putting) pose.swing += Math.sin(time * 1.9) * 0.02;
  else {
    pose.hinge += wag * (0.14 - 0.14 * Math.cos((t - 0.6) * 9));
    pose.swing += wag * (0.05 - 0.05 * Math.cos((t - 0.6) * 9));
  }
  pose.shift += Math.sin(time * 1.35) * 0.045;
  pose.hips += Math.sin(time * 1.35) * 0.05;
  pose.look = 0.85 * smoothstep(t, 3.1, 3.6) * (1 - smoothstep(t, 4.9, 5.4));
}

/** How they take it once it's down, `time` seconds since, `over` par by: arms
 *  up and a hop under it, a fist pumped at par, a shake of the head over. */
export function react(pose, time, over) {
  const during = (from, to) =>
    smoothstep(time, from, from + 0.3) * (1 - smoothstep(time, to, to + 0.6));
  pose.pump = pose.pull = pose.cheer = pose.hop = pose.slump = pose.nod = 0;
  if (over < 0) {
    pose.cheer = during(0.35, 2.9);
    const hops = (time - 0.55) / 0.46;
    if (hops > 0 && hops < 3) {
      const u = hops % 1;
      pose.hop = 4 * u * (1 - u) * 0.62 * (1 - Math.floor(hops) * 0.25);
    }
  } else if (over === 0) {
    pose.pump = during(0.3, 1.9);
    pose.pull = pose.pump * (0.5 - 0.5 * Math.cos((time - 0.5) * 8));
    pose.nod = pose.pull * 0.18;
  } else {
    pose.slump = during(0.5, 2.6);
    pose.look += pose.slump * Math.sin(time * 6) * 0.22;
  }
}
