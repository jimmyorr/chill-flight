// --- HANG GLIDER, PILOT, LAUNCH DECK & THERMALS ---
// Low-poly vertex-colored models built with Builder (rail-models.js) and
// posed with skierBody / skierHead / limbModel (ski-models.js) so the pilot
// matches the active plane livery and shares the warmed-up boatMat shader.
import * as THREE from 'three';
import {LANDING_CIRCLE} from './giant-logic.js';
import {Builder} from './rail-models.js';
import {
  hipsUnder,
  joint,
  limbModel,
  loft,
  skierBody,
  skierBoot,
  skierHead,
  skierHips,
  skierOutfit,
} from './ski-models.js';

const PANTS = 0x2c3547;
const DARK = 0x20252d;
const ALU = 0xd4dbe2;
const CARBON = 0x2a313a;
const SAIL_LIGHT = 0xfffaf0;
const WIRE = 0x5c6670;

const _q = new THREE.Quaternion();
const _d = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _up = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _body = new THREE.Matrix4();
const _hips = new THREE.Matrix4();
// (a boot's sole is this far under the ankle)
const _boot = new THREE.Matrix4().makeTranslation(0, -0.45, -0.05);
const _x = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _up2 = new THREE.Vector3();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

// Builds an N-sided tube from point `a` to point `c` with radius `r`.
function tube(b, a, c, r, sides, hex) {
  _d.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  const len = _d.length();
  if (len < 1e-4) return;
  _d.divideScalar(len);
  const ref = Math.abs(_d.y) < 0.9 ? _up : _z;
  _u.crossVectors(ref, _d).normalize();
  _v.crossVectors(_d, _u).normalize();
  const ring = (pt, rad) => {
    const out = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2;
      const ca = Math.cos(ang) * rad;
      const sa = Math.sin(ang) * rad;
      out.push([
        pt[0] + _u.x * ca + _v.x * sa,
        pt[1] + _u.y * ca + _v.y * sa,
        pt[2] + _u.z * ca + _v.z * sa,
      ]);
    }
    return out;
  };
  const r0 = ring(a, r);
  const r1 = ring(c, r);
  const mid = [(a[0] + c[0]) * 0.5, (a[1] + c[1]) * 0.5, (a[2] + c[2]) * 0.5];
  for (let k = 0; k < sides; k++) {
    const kn = (k + 1) % sides;
    b.quad(r0[k], r0[kn], r1[kn], r1[k], hex, mid);
  }
}

// Axis-aligned (or Y-sheared) plank/box with top/side colors.
function plank(b, x0, x1, y0, y1, z0, z1, topHex, sideHex = topHex) {
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  const cz = (z0 + z1) * 0.5;
  const mid = [cx, cy, cz];
  const p = (x, y, z) => [x, y, z];
  // Top & bottom
  b.quad(
    p(x0, y1, z0),
    p(x1, y1, z0),
    p(x1, y1, z1),
    p(x0, y1, z1),
    topHex,
    mid
  );
  b.quad(
    p(x0, y0, z0),
    p(x0, y0, z1),
    p(x1, y0, z1),
    p(x1, y0, z0),
    sideHex,
    mid
  );
  // 4 sides
  b.quad(
    p(x0, y0, z1),
    p(x0, y1, z1),
    p(x1, y1, z1),
    p(x1, y0, z1),
    sideHex,
    mid
  );
  b.quad(
    p(x0, y0, z0),
    p(x1, y0, z0),
    p(x1, y1, z0),
    p(x0, y1, z0),
    sideHex,
    mid
  );
  b.quad(
    p(x0, y0, z0),
    p(x0, y1, z0),
    p(x0, y1, z1),
    p(x0, y0, z1),
    sideHex,
    mid
  );
  b.quad(
    p(x1, y0, z0),
    p(x1, y0, z1),
    p(x1, y1, z1),
    p(x1, y1, z0),
    sideHex,
    mid
  );
}

// Double-sided solid airfoil sail quad (thin top & bottom skins so sunlight,
// cast shadows, and anime outlines look clean from both above and below).
function sailPanel(b, a, c, d, e, thick, topHex, underHex) {
  const lift = (pt, dy) => [pt[0], pt[1] + dy, pt[2]];
  const mid = [
    (a[0] + c[0] + d[0] + e[0]) * 0.25,
    (a[1] + c[1] + d[1] + e[1]) * 0.25,
    (a[2] + c[2] + d[2] + e[2]) * 0.25,
  ];
  const below = [mid[0], mid[1] - 4, mid[2]];
  const above = [mid[0], mid[1] + 4, mid[2]];
  const t = thick * 0.5;
  const at = lift(a, t);
  const ct = lift(c, t);
  const dt = lift(d, t);
  const et = lift(e, t);
  const ab = lift(a, -t);
  const cb = lift(c, -t);
  const db = lift(d, -t);
  const eb = lift(e, -t);
  b.quad(at, ct, dt, et, topHex, below);
  b.quad(ab, eb, db, cb, underHex, above);
}

// Dim a hex color gently for the sail underside.
const _shade = new THREE.Color();
function shadeHex(hex, factor) {
  return _shade.set(hex).multiplyScalar(factor).getHex();
}

/**
 * Classic swept Rogallo delta hang glider wing + aluminum A-frame control bar
 * + kingpost + rigging stays + hang strap. Facing +z, standing feet at y = 0,
 * wing keel at y = 6.53..6.81 (generous headroom above standing helmet <= 6.0),
 * control base bar at y = 2.55, z = 1.55.
 */
export const WING_TIP_Y = 5.93;
export const WING_KEEL_UNDER_Y = 6.45;

export function gliderWingModel(outfit = skierOutfit()) {
  const {jacket, trim, pack} = outfit;
  const b = new Builder();

  const mainSail = SAIL_LIGHT;
  const leadSail = jacket;
  const accentSail = trim === 0xfff3dc ? pack : trim;
  const mainUnder = shadeHex(mainSail, 0.88);
  const leadUnder = shadeHex(leadSail, 0.84);
  const accentUnder = shadeHex(accentSail, 0.84);

  // Swept Rogallo wing stations along span (x >= 0, mirrored to left & right).
  // Raised cleanly above standing helmet height (~5.9) with subtle gull camber.
  const nose = [0, 6.63, 5.35];
  const keelMid = [0, 6.81, 1.35];
  const keelBack = [0, 6.53, -2.15];

  for (const side of [1, -1]) {
    const pt = (x, y, z) => [side * x, y, z];

    const le1 = pt(2.7, 6.65, 3.0);
    const le2 = pt(6.2, 6.47, -0.05);
    const tip = pt(10.35, WING_TIP_Y, -3.25);

    const mid1 = pt(2.7, 6.81, 0.72);
    const mid2 = pt(6.0, 6.53, -0.95);
    const mid3 = pt(9.95, 5.91, -3.38);

    const te1 = pt(2.75, 6.49, -1.78);
    const te2 = pt(6.15, 6.27, -2.28);
    const te3 = pt(9.45, 5.9, -3.58);

    // Seamless 3x2 span/chord grid: zero overlap, zero degenerate faces
    // Bold livery-colored swept leading-edge chevron band
    sailPanel(b, nose, le1, mid1, keelMid, 0.16, leadSail, leadUnder);
    sailPanel(b, le1, le2, mid2, mid1, 0.14, leadSail, leadUnder);
    sailPanel(b, le2, tip, mid3, mid2, 0.11, leadSail, leadUnder);

    // Bright sunlit main sail body + vivid accent wingtip scallop
    sailPanel(b, keelMid, mid1, te1, keelBack, 0.12, mainSail, mainUnder);
    sailPanel(b, mid1, mid2, te2, te1, 0.11, mainSail, mainUnder);
    sailPanel(b, mid2, mid3, te3, te2, 0.09, accentSail, accentUnder);

    // Leading-edge carbon/aluminum spar tubes
    tube(b, nose, le1, 0.13, 6, CARBON);
    tube(b, le1, le2, 0.12, 6, CARBON);
    tube(b, le2, tip, 0.1, 6, CARBON);

    // Internal batten ribs visible on the sail underside/top
    tube(b, le1, te1, 0.045, 4, DARK);
    tube(b, le2, te2, 0.045, 4, DARK);

    // Aluminum A-frame downtube from apex down to control bar corner
    const apex = [0, 6.5, 1.05];
    const corner = pt(2.05, 2.55, 1.55);
    tube(b, apex, corner, 0.085, 6, ALU);

    // Rigging wires: kingpost top to leading-edge mid-span, and base bar corner
    // out to mid-span & nose
    const kingTop = [0, 8.95, 0.85];
    tube(b, kingTop, le2, 0.032, 4, WIRE);
    tube(b, corner, le2, 0.032, 4, WIRE);
    tube(b, corner, nose, 0.032, 4, WIRE);
    tube(b, corner, keelBack, 0.032, 4, WIRE);
  }

  // Center keel tube, nose cone fairing, kingpost mast, horizontal control bar
  tube(b, nose, keelBack, 0.11, 6, ALU);
  tube(b, [0, 6.63, 5.35], [0, 6.61, 5.95], 0.14, 6, leadSail);
  tube(b, [0, 6.65, 0.85], [0, 8.95, 0.85], 0.075, 6, ALU);
  tube(b, [0, 8.95, 0.85], nose, 0.032, 4, WIRE);
  tube(b, [0, 8.95, 0.85], keelBack, 0.032, 4, WIRE);

  // Horizontal base control bar (hands grip right at y = 2.55, z = 1.55)
  tube(b, [-2.08, 2.55, 1.55], [2.08, 2.55, 1.55], 0.095, 6, CARBON);
  // Hang strap connecting wing keel down to pilot harness
  tube(b, [0, 6.5, 0.65], [0, 3.65, 0.05], 0.06, 4, DARK);

  return b.geometry();
}

// Limb definitions matching ski-models.js limbModel() (12 limbs: 2 sides x 6)
const GLIDER_LIMBS = [
  ['shin', 0.56, PANTS],
  ['thigh', 0.74, PANTS],
  ['cuff', 0.48, DARK],
  ['arm', 0.5, 0xe0452e],
  ['forearm', 0.44, 0xe0452e],
  ['glove', 0.44, DARK],
];
export const GLIDER_LIMB_COUNT = GLIDER_LIMBS.length * 2;
/** The meshes that make the wing and its pilot: name -> [geometry, count]. */
export const gliderParts = (outfit = skierOutfit()) => ({
  wing: [gliderWingModel(outfit), 1],
  body: [skierBody(outfit), 1],
  hips: [skierHips(), 1],
  head: [skierHead(outfit), 1],
  boots: [skierBoot(outfit), 2],
  limbs: [limbModel(), GLIDER_LIMB_COUNT],
});
export const gliderLimbColor = (i, outfit = null) => {
  const [name, , base] = GLIDER_LIMBS[i >> 1];
  if (outfit && (name === 'arm' || name === 'forearm')) return outfit.jacket;
  return base;
};

const hip = new THREE.Vector3();
const foot = new THREE.Vector3();
const knee = new THREE.Vector3();
const shoulder = new THREE.Vector3();
const hand = new THREE.Vector3();
const elbow = new THREE.Vector3();
const kneeDir = new THREE.Vector3();
const outward = new THREE.Vector3();

const _wingMat = new THREE.Matrix4();
const _pilotMat = new THREE.Matrix4();
const _t1 = new THREE.Matrix4();
const _t2 = new THREE.Matrix4();

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth01 = (v) => {
  const u = clamp01(v);
  return u * u * (3 - 2 * u);
};

/** Default local (x, z) offset of the pilot standing beside the parked wing. */
export const REST_PILOT_OFFSET = {x: 3.4, z: 4.3};

const REST_POCKETS = [
  {x: 3.4, z: 4.3},
  {x: -3.4, z: 4.3},
  {x: 3.4, z: -4.0},
  {x: -3.4, z: -4.0},
];

/**
 * Picks the unobstructed local resting spot `{x, z, yaw}` beside the parked
 * wing for a reveal camera looking along `relYaw` (in glider-local frame).
 * Always places the pilot in front of the wing from the camera's side, turned
 * in a relaxed 3/4 hero stance toward the viewer and parked wing.
 */
export function chooseRestSpot(relYaw = Math.PI, out = {x: 0, z: 0, yaw: 0}) {
  const camX = -Math.sin(relYaw);
  const camZ = -Math.cos(relYaw);
  const leftX = Math.cos(relYaw);
  const leftZ = -Math.sin(relYaw);
  let best = REST_POCKETS[0];
  let bestScore = -Infinity;
  for (const p of REST_POCKETS) {
    // Prefer pockets closest to the camera side (unobstructed by the sail),
    // with a gentle tie-break for front pockets when landed sideways
    const towardCam = p.x * camX + p.z * camZ;
    const screenSide = p.x * leftX + p.z * leftZ;
    const score =
      towardCam + (p.z > 0 ? 0.55 : 0) + (screenSide > 0 ? 0.12 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  const onScreenLeft = best.x * leftX + best.z * leftZ >= 0;
  // Face 3/4 toward the reveal camera, turned gently inward toward the wing
  const towardCamYaw = Math.atan2(camX, camZ);
  const turn = towardCamYaw + (onScreenLeft ? -0.45 : 0.45);
  out.x = best.x;
  out.z = best.z;
  out.yaw = Math.atan2(Math.sin(turn), Math.cos(turn));
  return out;
}

/**
 * Poses the hang-glider wing and pilot across running launch, prone soaring,
 * weight-shift turning, landing flare, and relaxed post-landing rest beside
 * the parked wing into `{wing, body, head, limbs}`.
 */
export function poseGliderPilot(parts, base, pose) {
  const {
    airBlend = 1,
    landPrep = 0,
    runAmp = 0,
    restBlend = 0,
    onWater = false,
    pilotGroundDy = 0,
    restX = REST_PILOT_OFFSET.x,
    restZ = REST_PILOT_OFFSET.z,
    restYaw = -0.45,
    steer = 0,
    dive = 0,
    flare = 0,
    stride = 0,
    sway = 0,
  } = pose;

  // Staggered post-landing rest animation so pilot steps clear of the wing
  // before the wing settles onto dry ground (3-point tripod) or floats flat on
  // the waves (sail raft):
  //   stepOut    (0.00..0.65): step / slip out into the open camera-side pocket
  //   wingSettle (0.22..1.00): lower base bar onto ground (-0.55 rad) or float
  //                            delta sail flat onto the water surface (-0.08 rad)
  //   standTall  (0.30..1.00): stand upright on land, or float chest-up on water
  const stepOut = smooth01(restBlend / 0.65);
  const wingSettle = smooth01((restBlend - 0.22) / 0.78);
  const standTall = smooth01((restBlend - 0.3) / 0.7);
  const waterFloat = onWater ? standTall : 0;

  // Wing: carried overhead in `base`, parked in 3-point contact on land, or
  // floating buoyantly flat on the water surface
  if (wingSettle > 1e-4) {
    if (onWater) {
      // Float cambered sail snugly right on the water surface (y ~ 0.3..1.0)
      _t1.makeTranslation(0, -6.5, -1.0);
      _t2.makeRotationX(-0.07 * wingSettle);
      _wingMat.makeTranslation(0, 6.5 - 5.95 * wingSettle, 1.0);
      _wingMat.multiply(_t2).multiply(_t1);
    } else {
      // Pivot nose-up around control base bar (0, 2.55, 1.55), then rest bar at y = 0.12
      _t1.makeTranslation(0, -2.55, -1.55);
      _t2.makeRotationX(-0.55 * wingSettle);
      _wingMat.makeTranslation(0, 2.55 - 2.43 * wingSettle, 1.55);
      _wingMat.multiply(_t2).multiply(_t1);
    }
    _wingMat.premultiply(base);
    parts.wing.setMatrixAt(0, _wingMat);
  } else {
    parts.wing.setMatrixAt(0, base);
  }

  // Pilot frame: identical to `base` in flight/run/flare; glides smoothly out
  // beside the wing and turns into a relaxed 3/4 stance (or float) on rest
  if (stepOut > 1e-4) {
    _pilotMat.compose(
      _a.set(restX * stepOut, pilotGroundDy * stepOut, restZ * stepOut),
      _q.setFromEuler(_e.set(0, restYaw * stepOut, 0, 'YXZ')),
      _one
    );
    _pilotMat.premultiply(base);
  } else {
    _pilotMat.copy(base);
  }

  // Weight-shift inside the A-frame while flying
  const shiftX = steer * 0.72 * airBlend;
  const shiftZ = (dive * 0.52 - flare * 0.46) * airBlend;
  const strideAmt = (1 - airBlend) * runAmp * (1 - stepOut);
  const runBob = strideAmt * Math.abs(Math.sin(stride)) * 0.16;

  // Hips: athletic forward crouch during launch/flare, prone suspension in
  // flight, tall straight standing height (3.30) on dry land, or chest-deep
  // buoyant float (-1.15 -> shoulders & helmet comfortably above waves) on water
  const restHipDelta = onWater ? -3.83 + sway * 0.07 : 0.62;
  const groundHipY =
    2.54 + runBob + (1 - runAmp) * 0.14 + standTall * restHipDelta;
  const flyHipY = 3.44 - landPrep * 0.16;
  const hipX = shiftX;
  const hipY = groundHipY * (1 - airBlend) + flyHipY * airBlend;
  const hipZ =
    (0.28 * (1 - standTall) + 0.04 * standTall) * (1 - airBlend) +
    (-0.52 + shiftZ) * airBlend;
  hip.set(hipX, hipY, hipZ);

  // Body pitch: athletic forward run lean (0.38) -> straight proud stand (0.03)
  // on land, calm upright float (-0.06) on water, or prone (1.48) in flight
  const restPitch = onWater ? -0.06 : 0.03;
  const groundPitch = 0.38 * (1 - standTall) + restPitch * standTall;
  const flyPitch = 1.48 - landPrep * 0.38;
  const bodyPitch = groundPitch * (1 - airBlend) + flyPitch * airBlend;
  const bodyRoll =
    -steer * 0.28 * airBlend +
    sway * (0.03 * airBlend + (onWater ? 0.028 : 0.012) * standTall);
  const bodyYaw = steer * 0.14 * airBlend + 0.08 * standTall;
  _body.compose(
    hip,
    _q.setFromEuler(_e.set(bodyPitch, bodyYaw, bodyRoll, 'YXZ')),
    _one
  );
  parts.body.setMatrixAt(0, _m.multiplyMatrices(_pilotMat, _body));
  // The hips, hanging a little back from the chest and swinging after it
  hipsUnder(
    _body,
    -0.16 * (1 - standTall) - 0.06 * airBlend + dive * 0.08 * airBlend,
    -steer * 0.22 * airBlend + Math.sin(stride) * strideAmt * 0.3,
    _hips
  );
  parts.hips.setMatrixAt(0, _m.multiplyMatrices(_pilotMat, _hips));

  // Head sits at neck top of torso: gazes ahead under wing in flight, and holds
  // a relaxed gaze toward the vista / camera once rested on land or water
  _a.set(0, 2.18, 0.04).applyMatrix4(_body);
  const restHeadPitch = onWater ? -0.02 : -0.08;
  const groundHeadPitch = 0.08 * (1 - standTall) + restHeadPitch * standTall;
  const flyHeadPitch = -0.12 + dive * 0.14;
  const headPitch = groundHeadPitch * (1 - airBlend) + flyHeadPitch * airBlend;
  const headYaw = steer * 0.26 * airBlend - 0.14 * standTall;
  _m.compose(
    _a,
    _q.setFromEuler(
      _e.set(headPitch, headYaw, -steer * 0.14 * airBlend, 'YXZ')
    ),
    _one
  );
  parts.head.setMatrixAt(0, _m.premultiply(_pilotMat));

  const limb = (i, p, q) => {
    _d.subVectors(q, p);
    const len = _d.length();
    if (len < 1e-4) return;
    const thick = GLIDER_LIMBS[i >> 1][1];
    _s.set(thick, thick, len);
    _q.setFromUnitVectors(_z, _d.divideScalar(len));
    parts.limbs.setMatrixAt(i, _m.compose(p, _q, _s).premultiply(_pilotMat));
  };

  for (let k = 0; k < 2; k++) {
    const side = k ? -1 : 1;

    // Legs: brisk running stride on dry land, flat upright standing stance when
    // rested on land, relaxed straight underwater flutter float on water, or prone
    const runSwing = Math.sin(stride + k * Math.PI) * strideAmt;
    const runLift = Math.max(0, Math.cos(stride + k * Math.PI)) * strideAmt;
    const landStandX = side * (0.54 - 0.08 * standTall);
    const landStandY = 0.02 + runLift * 0.42;
    const landStandZ =
      0.24 * (1 - standTall) + side * 0.14 * standTall + runSwing * 1.05;

    const floatX = side * 0.44;
    const floatY = -4.15 + Math.sin(sway * 1.3 + k * Math.PI) * 0.14;
    const floatZ = -0.12 + Math.cos(sway * 1.3 + k * Math.PI) * 0.24;

    const standX = landStandX + (floatX - landStandX) * waterFloat;
    const standY = landStandY + (floatY - landStandY) * waterFloat;
    const standZ = landStandZ + (floatZ - landStandZ) * waterFloat;

    const flyX = side * 0.42 + shiftX * 0.95;
    const flyY =
      3.34 - landPrep * 2.55 + Math.sin(sway * 1.4 + k) * 0.06 * airBlend;
    const flyZ = -3.45 + shiftZ + landPrep * 2.9;

    foot.set(
      standX + (flyX - standX) * airBlend,
      standY + (flyY - standY) * airBlend,
      standZ + (flyZ - standZ) * airBlend
    );

    _a.copy(foot);
    _a.y += 0.22 * (1 - airBlend);
    _b.set(side * 0.34, -0.08, 0).applyMatrix4(_hips);
    kneeDir.set(
      side * 0.06,
      -0.18 * airBlend + 0.12 * (1 - airBlend),
      1 - 1.15 * airBlend
    );
    joint(_a, _b, 1.56, kneeDir, knee);
    limb(2 + k, _b, knee);
    // The boot: flat on the ground, or the toes hanging as they fly
    const hang = Math.max(airBlend, onWater ? standTall * 0.8 : 0);
    _up2
      .subVectors(knee, _a)
      .normalize()
      .lerp(_up, 1 - hang)
      .normalize();
    _toe.set(side * 0.12, -hang, 1 - hang * 0.8 + runLift * -0.2);
    _x.crossVectors(_up2, _toe).normalize();
    _toe.crossVectors(_x, _up2);
    _m.makeBasis(_x, _up2, _toe);
    _m.setPosition(_a.x, _a.y, _a.z);
    _m.multiply(_boot).premultiply(_pilotMat);
    parts.boots.setMatrixAt(k, _m);
    limb(k, knee, _a.addScaledVector(_up2, 0.4));

    // Arms:
    //  - launch/flare: gripping the aluminum downtubes at (±1.48, 3.65, 1.41)
    //  - prone flight: locked firmly onto the horizontal base bar (y=2.55, z=1.55)
    //  - landed on land: left arm relaxed by side, right hand casually on hip
    //  - landed on water: natural relaxed treading arms (elbows down in water)
    shoulder.set(side * 0.78, 1.72, 0.04).applyMatrix4(_body);
    const barX = side * 1.02 + shiftX * 0.32;
    const activeGripX = side * 1.48 * (1 - airBlend) + barX * airBlend;
    const activeGripY = 3.65 * (1 - airBlend) + 2.55 * airBlend;
    const activeGripZ = 1.41 * (1 - airBlend) + 1.55 * airBlend;

    const restHandX = onWater ? side * 1.22 : side > 0 ? 1.02 : -0.76;
    const restHandY = onWater
      ? -0.05 + Math.sin(sway * 1.1 + k * Math.PI) * 0.14
      : side > 0
        ? 2.82
        : 3.48;
    const restHandZ = onWater
      ? 0.56 + Math.cos(sway * 1.1 + k * Math.PI) * 0.12
      : side > 0
        ? 0.16
        : 0.14;

    hand.set(
      activeGripX + (restHandX - activeGripX) * standTall,
      activeGripY + (restHandY - activeGripY) * standTall,
      activeGripZ + (restHandZ - activeGripZ) * standTall
    );

    outward.set(
      side * (onWater ? 0.85 : 0.9 + 0.4 * standTall),
      onWater
        ? -0.35 - 0.5 * standTall
        : -0.35 + 0.35 * standTall * (side < 0 ? 1 : -0.3),
      -0.35 + 0.1 * standTall
    );
    joint(shoulder, hand, 1.05, outward, elbow);
    limb(6 + k, shoulder, elbow);
    limb(8 + k, elbow, hand);
    _b.subVectors(elbow, hand).setLength(0.16).add(hand);
    limb(4 + k, _b, hand);
    _b.subVectors(hand, elbow).normalize().multiplyScalar(0.32).add(hand);
    limb(10 + k, hand, _b);
  }
}

// Palette per giant mountain realm for the cliff-edge launch ramp
const DECK_THEME = {
  crest: {
    plank: 0x9e7147,
    plankAlt: 0x8e633d,
    beam: 0x5c422c,
    rail: 0xc99c68,
    pole: 0xd4dbe2,
    sockA: 0xe64a2e,
    sockB: 0xfff4e0,
  },
  prism: {
    plank: 0x564166,
    plankAlt: 0x4b3859,
    beam: 0x2f233b,
    rail: 0xd6748f,
    pole: 0xd8d0e8,
    sockA: 0xe85a82,
    sockB: 0xffe4ec,
  },
  basalt: {
    plank: 0x384d56,
    plankAlt: 0x2f4149,
    beam: 0x1e2b33,
    rail: 0x3ec896,
    pole: 0xc8e4e0,
    sockA: 0x35d99b,
    sockB: 0xf4f9e8,
  },
};

/**
 * Handcrafted cliff-edge wooden/stone launch ramp perched on `giantLaunch(giant)`
 * (origin at launch point, facing +z out over the cliff drop), complete with
 * deep support piers, curb rails, and a tall corner windsock mast.
 */
export function launchDeckModel(style = 'crest') {
  const pal = DECK_THEME[style] || DECK_THEME.crest;
  const b = new Builder();

  const halfW = 6.8;
  const zBack = -28;
  const zFront = 15;
  const slope = -0.085; // drops gently toward cliff lip
  const deckY = (z) => 1.5 + (z + 22) * slope;

  // Longitudinal support stringers running the full ramp length
  for (const sx of [-halfW + 0.8, 0, halfW - 0.8]) {
    tube(
      b,
      [sx, deckY(zBack) - 0.7, zBack],
      [sx, deckY(zFront) - 0.7, zFront],
      0.48,
      4,
      pal.beam
    );
  }

  // Cross-planks along the runway deck (18 spaced boards with alternating wood tone)
  const planks = 18;
  const stepZ = (zFront - zBack) / planks;
  for (let i = 0; i < planks; i++) {
    const za = zBack + i * stepZ + 0.15;
    const zb = zBack + (i + 1) * stepZ - 0.15;
    const ym = deckY((za + zb) * 0.5);
    plank(
      b,
      -halfW,
      halfW,
      ym - 0.42,
      ym,
      za,
      zb,
      i % 2 === 0 ? pal.plank : pal.plankAlt,
      pal.beam
    );
  }

  // Low side curb rails so the launch lane frames the cliff vista cleanly
  for (const side of [-1, 1]) {
    const rx = side * (halfW - 0.35);
    tube(
      b,
      [rx, deckY(zBack) + 0.55, zBack + 0.6],
      [rx, deckY(zFront) + 0.55, zFront - 0.6],
      0.26,
      5,
      pal.rail
    );
    // Support posts reaching deep down into the mountain cliff shoulder so the
    // cantilevered deck never floats on steep terrain
    for (const pz of [-24, -10, 4, 13.5]) {
      const topY = deckY(pz);
      const footY = pz > 6 ? topY - 26 : topY - 11;
      tube(b, [rx, footY, pz], [rx, topY + 0.75, pz], 0.38, 5, pal.beam);
    }
  }

  // Diagonal cliff-edge timber struts bracing the cantilevered lip
  for (const side of [-1, 1]) {
    const sx = side * (halfW - 1.1);
    tube(
      b,
      [sx, deckY(4) - 10, 4],
      [sx, deckY(zFront) - 0.6, zFront - 1],
      0.34,
      5,
      pal.beam
    );
  }

  // Tall corner windsock mast at the right-front edge of the deck
  const mastX = halfW + 1.8;
  const mastZ = 4.5;
  const mastBase = deckY(mastZ) - 9;
  const mastTop = deckY(mastZ) + 12.5;
  tube(b, [mastX, mastBase, mastZ], [mastX, mastTop, mastZ], 0.22, 6, pal.pole);
  // Small mounting ring at the mast top
  tube(
    b,
    [mastX, mastTop, mastZ],
    [mastX, mastTop, mastZ + 0.75],
    0.1,
    4,
    pal.pole
  );

  return b.geometry();
}

/** Local positions of the lamps round `landingCircleModel`. */
export const LANDING_LAMPS = Array.from({length: 8}, (_, i) => {
  const a = ((i + 0.5) / 8) * Math.PI * 2;
  const r = LANDING_CIRCLE.OUT + 3;
  return [Math.cos(a) * r, 9.8, Math.sin(a) * r];
});

/** Local position of the windsock pivot by `landingCircleModel`. */
export const LANDING_SOCK = {x: LANDING_CIRCLE.OUT + 14, y: 17, z: 0};

/** Local position of the windsock pivot on `launchDeckModel`. */
export const WINDSOCK_LOCAL = {x: 8.6, y: 12.5 + 1.5 + 26.5 * -0.085, z: 5.25};

/**
 * Striped windsock cone (origin at mouth pivot, extends along +z) that flutters
 * gently in the mountain breeze.
 */
export function windsockConeModel(style = 'crest') {
  const pal = DECK_THEME[style] || DECK_THEME.crest;
  const b = new Builder();
  loft(
    b,
    [
      [0, 0.82, 0.82],
      [1.2, 0.74, 0.74, 0.04],
      [2.4, 0.64, 0.64, 0.08],
      [3.6, 0.54, 0.54, 0.06],
      [4.8, 0.44, 0.44, -0.02],
      [6.0, 0.34, 0.34, -0.06],
    ],
    8,
    (i) => (i % 2 === 1 ? pal.sockA : pal.sockB),
    'z'
  );
  return b.geometry();
}

/**
 * The landing circle painted on the valley floor (origin at its middle, flat on
 * the ground): two rings and a spot, a pennant at each eighth, and a windsock's
 * mast. `LANDING_CIRCLE` in giant-logic.js gives its size.
 */
export function landingCircleModel(style = 'crest') {
  const pal = DECK_THEME[style] || DECK_THEME.crest;
  const b = new Builder();
  const under = [0, -1000, 0];
  const at = (r, a, y = 0) => [Math.cos(a) * r, y, Math.sin(a) * r];
  const ring = (r0, r1, sides, hexes) => {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const c = ((i + 1) / sides) * Math.PI * 2;
      const hex = hexes[Math.floor((i / sides) * 16) % hexes.length];
      b.quad(at(r0, a), at(r1, a), at(r1, c), at(r0, c), hex, under);
    }
  };
  const {OUT, MIDDLE} = LANDING_CIRCLE;
  ring(OUT - 10, OUT, 48, [pal.sockA, pal.sockB]);
  ring(MIDDLE - 6, MIDDLE, 32, [pal.sockB]);
  ring(0, 7, 16, [pal.sockA]);
  LANDING_LAMPS.forEach(([x, , z], i) => {
    tube(b, [x, -2, z], [x, 9, z], 0.2, 5, pal.pole);
    // (a lamp on top, lit after dark: landing-lights.js)
    tube(b, [x, 9, z], [x, 10.6, z], 0.6, 6, 0xffe9b8);
    tube(b, [x, 10.6, z], [x, 11, z], 0.85, 6, pal.beam);
    // (a pennant each side, as a face shows from one side only)
    const p = [x, 8.8, z];
    const q = [x, 6.2, z];
    const r = [x + 4.6, 7.3, z + 1.2];
    const hex = i % 2 ? pal.sockA : pal.sockB;
    b.tri(p, q, r, hex, [x, 7, z - 9]);
    b.tri(p, q, r, hex, [x, 7, z + 9]);
  });
  const {x, y, z} = LANDING_SOCK;
  tube(b, [x, -2, z], [x, y, z], 0.3, 6, pal.pole);
  return b.geometry();
}

const THERMAL_COLOR = {
  crest: [0xfff6d8, 0xffdfa0],
  prism: [0xffd8f0, 0xff9ec8],
  basalt: [0xc2fff0, 0x62f2c8],
};

/**
 * Lightweight rising double-helix translucent thermal wind-ribbon geometry
 * (origin at baseY = 0, rising to height = 1 so `glider.js` scales Y cleanly to
 * each thermal column's span). Tapered at top and bottom for soft edges.
 */
export function thermalRibbonGeometry(style = 'crest') {
  const [colA, colB] = THERMAL_COLOR[style] || THERMAL_COLOR.crest;
  const b = new Builder();
  const turns = 2.4;
  const segs = 64;
  const baseRad = 0.36; // scaled by thermal.radius in glider.js

  for (let strand = 0; strand < 2; strand++) {
    const phase = strand * Math.PI;
    const hex = strand === 0 ? colA : colB;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const env0 = Math.sin(t0 * Math.PI);
      const env1 = Math.sin(t1 * Math.PI);
      const w0 = 0.013 * env0;
      const w1 = 0.013 * env1;
      if (w0 < 0.0005 && w1 < 0.0005) continue;

      const a0 = phase + t0 * turns * Math.PI * 2;
      const a1 = phase + t1 * turns * Math.PI * 2;
      const r0 = baseRad * (0.72 + 0.36 * t0);
      const r1 = baseRad * (0.72 + 0.36 * t1);

      const x0 = Math.cos(a0) * r0;
      const z0 = Math.sin(a0) * r0;
      const x1 = Math.cos(a1) * r1;
      const z1 = Math.sin(a1) * r1;

      const p0a = [x0, t0 - w0, z0];
      const p0b = [x0, t0 + w0, z0];
      const p1a = [x1, t1 - w1, z1];
      const p1b = [x1, t1 + w1, z1];
      const center = [0, (t0 + t1) * 0.5, 0];
      b.quad(p0a, p1a, p1b, p0b, hex, center);
    }
  }
  return b.geometry(false);
}

/**
 * Combined preview group for `debug/debug-models.html` showing the full hang
 * glider wing and pilot suspended in soaring pose.
 */
export function buildGliderPreview(mat, planeColor = null) {
  const outfit = skierOutfit(planeColor);
  const group = new THREE.Group();
  const make = (geo, count) => {
    const m = new THREE.InstancedMesh(geo, mat, count);
    group.add(m);
    return m;
  };
  const parts = {};
  for (const [key, [geo, count]] of Object.entries(gliderParts(outfit))) {
    parts[key] = make(geo, count);
  }
  const c = new THREE.Color();
  for (let i = 0; i < GLIDER_LIMB_COUNT; i++) {
    parts.limbs.setColorAt(i, c.set(gliderLimbColor(i, outfit)));
  }
  if (parts.limbs.instanceColor) parts.limbs.instanceColor.needsUpdate = true;
  poseGliderPilot(parts, new THREE.Matrix4(), {
    airBlend: 1,
    landPrep: 0,
    steer: 0.25,
    dive: 0.2,
    flare: 0,
    stride: 0,
    sway: 0,
  });
  for (const m of Object.values(parts)) m.instanceMatrix.needsUpdate = true;
  return group;
}
