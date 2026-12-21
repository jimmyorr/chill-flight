// Pure planar water reflection math and preset budgeting (no DOM or WebGL).
// Used by water-reflection.js and unit-tested directly in Node.
import * as THREE from 'three';

export const WATER_REFL_ALT_MIN = 1.5;

// Tiered budgets per graphics preset (scale is of the screen at its own pixel
// density up to 2x, whatever the preset's or adaptive resolution's buffer):
// - low: off (sky + clouds only)
// - mid: 0.25x scale (~6% pixels), skips global instanced props so only
//   terrain, mountains, islands, arches, waterfalls, airports and landmarks reflect
// - high: 0.40x buffer scale (~16% pixels), full landscape + trees/buildings/piers
// - ultra: 0.50x buffer scale (25% pixels), sharper full reflection
export const WATER_REFL_TIERS = {
  mid: {
    scale: 0.25,
    altFull: 240,
    altMax: 450,
    includeInstances: false,
  },
  high: {
    scale: 0.4,
    altFull: 350,
    altMax: 650,
    includeInstances: true,
  },
  ultra: {
    scale: 0.5,
    altFull: 350,
    altMax: 650,
    includeInstances: true,
  },
};

export function parseWaterReflParam(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === '0' || s === 'false' || s === 'off') return false;
  if (s === '1' || s === 'true' || s === 'on') return true;
  return null;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function waterReflectionStrength(camY, waterLevel, altFull, altMax) {
  const alt = camY - waterLevel;
  if (alt <= WATER_REFL_ALT_MIN || alt >= altMax) return 0;
  const lowIn = smoothstep(WATER_REFL_ALT_MIN, WATER_REFL_ALT_MIN + 2.5, alt);
  const highOut = 1 - smoothstep(altFull, altMax, alt);
  return lowIn * highOut;
}

// Returns {strength, tier} or null when the reflection pass should be skipped.
export function resolveWaterReflectionPlan({
  preset,
  urlOverride = null,
  isVR = false,
  camY,
  waterLevel,
  hasVisibleWater = true,
}) {
  if (isVR || !hasVisibleWater || urlOverride === false) return null;

  let tier = WATER_REFL_TIERS[preset] || null;
  if (urlOverride === true && !tier) {
    tier = WATER_REFL_TIERS.high;
  }
  if (!tier) return null;

  const strength = waterReflectionStrength(
    camY,
    waterLevel,
    tier.altFull,
    tier.altMax
  );
  if (strength <= 0.001) return null;

  return {strength, tier};
}

// Computes how the player vehicle's water reflection should behave near or on
// water:
// - Parked / slow on water: strongly calms swell & ripple distortion locally
//   around the hull/floats so the reflection stays steady instead of shearing.
// - Accelerating across water (10..36 kts): smoothly dissolves the reflection
//   into the vehicle's churned wake footprint (zero pop).
// - High speed on water (>= 36 kts): hides planeGroup from the reflection pass
//   once dissolved so stray wingtips/tail never wobble, and relaxes the local
//   wake mask back to a subtle 0.35 churn so nearby mountain reflections remain.
// - Airborne low passes or dry coastal roads: full reflection stays untouched.
export function computePlayerWaterReflection({
  isOnWater = false,
  isOnGround = false,
  planeY = 0,
  waterLevel = 40,
  speedKts = 0,
  isBuggy = false,
}) {
  if (isOnGround && !isOnWater) {
    return {calmAmt: 0, wakeFade: 0, hidePlayer: false};
  }
  const restHeight = isBuggy ? 2.0 : 5.0;
  const agl = isOnWater ? 0 : Math.max(0, planeY - waterLevel - restHeight);

  const lowProx = isOnWater ? 1 : 1 - smoothstep(0, 14, agl);
  const calmAmt = 0.92 * lowProx;

  const wakeContact = isOnWater ? 1 : 1 - smoothstep(0.5, 3.0, agl);
  if (wakeContact <= 0.001) {
    return {calmAmt, wakeFade: 0, hidePlayer: false};
  }

  const absSpeed = Math.abs(speedKts || 0);
  const rampUp = smoothstep(10, 36, absSpeed);
  const hidePlayer = wakeContact >= 0.98 && rampUp >= 0.99;
  const highSpeedRelax = hidePlayer ? smoothstep(36, 56, absSpeed) * 0.65 : 0;
  const wakeFade = wakeContact * Math.max(0, rampUp - highSpeedRelax);

  return {calmAmt, wakeFade, hidePlayer};
}

// Reusable scratch objects for computeReflectionCamera (zero per-frame GC)
const _camPos = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _reflPos = new THREE.Vector3();
const _reflFwd = new THREE.Vector3();
const _reflUp = new THREE.Vector3();
const _planeNormal = new THREE.Vector3(0, 1, 0);
const _planePoint = new THREE.Vector3();
const _clipPlaneObj = new THREE.Plane();
const _clipVec = new THREE.Vector4();
const _qVec = new THREE.Vector4();

// Configures `reflCam` as the right-handed mirror of `mainCam` across y = waterLevel,
// writes the un-obliqued projection * view matrix to `outMatrix` for projective UV
// sampling in the water shader, and then applies Lengyel's oblique near-plane clip
// at y = waterLevel - clipOffset so underwater geometry never leaks into reflections.
export function computeReflectionCamera(
  mainCam,
  reflCam,
  outMatrix,
  waterLevel,
  clipOffset = 0.45
) {
  _camPos.setFromMatrixPosition(mainCam.matrixWorld);
  _camFwd.set(0, 0, -1).transformDirection(mainCam.matrixWorld);
  _camUp.set(0, 1, 0).transformDirection(mainCam.matrixWorld);

  _reflPos.set(_camPos.x, 2 * waterLevel - _camPos.y, _camPos.z);
  _reflFwd.set(_camFwd.x, -_camFwd.y, _camFwd.z);
  // Reflecting both forward and right across Y reverses cross-product parity;
  // negating X and Z of up keeps the reflection basis right-handed (preserving
  // FrontSide triangle winding) at any pitch, yaw, or aircraft bank angle.
  _reflUp.set(-_camUp.x, _camUp.y, -_camUp.z);

  reflCam.fov = mainCam.fov;
  reflCam.aspect = mainCam.aspect;
  reflCam.near = mainCam.near;
  reflCam.far = mainCam.far;
  reflCam.position.copy(_reflPos);
  reflCam.up.copy(_reflUp);
  reflCam.lookAt(
    _reflPos.x + _reflFwd.x,
    _reflPos.y + _reflFwd.y,
    _reflPos.z + _reflFwd.z
  );
  reflCam._reversedDepth = mainCam.reversedDepth;
  reflCam.updateMatrixWorld(true);
  reflCam.projectionMatrix.copy(mainCam.projectionMatrix);

  outMatrix.multiplyMatrices(
    reflCam.projectionMatrix,
    reflCam.matrixWorldInverse
  );

  // Oblique near-plane clipping (Lengyel): clips everything below waterLevel - clipOffset
  // without toggling renderer.clippingPlanes (which would recompile every shader).
  _planePoint.set(0, waterLevel - clipOffset, 0);
  _clipPlaneObj.setFromNormalAndCoplanarPoint(_planeNormal, _planePoint);
  _clipPlaneObj.applyMatrix4(reflCam.matrixWorldInverse);
  _clipVec.set(
    _clipPlaneObj.normal.x,
    _clipPlaneObj.normal.y,
    _clipPlaneObj.normal.z,
    _clipPlaneObj.constant
  );

  const pm = reflCam.projectionMatrix;
  const e = pm.elements;
  if (mainCam.reversedDepth) {
    // Reversed depth (NDC z in [0, 1], near = 1, far = 0): map the water clip
    // plane to z_ndc = 1 while keeping the opposite far frustum corner at 0.
    _qVec.set(
      (Math.sign(_clipVec.x) + e[8]) / e[0],
      (Math.sign(_clipVec.y) + e[9]) / e[5],
      -1,
      e[10] / e[14]
    );

    const dot = _clipVec.dot(_qVec);
    if (Math.abs(dot) > 1e-6) {
      _clipVec.multiplyScalar(-1 / dot);
      e[2] = _clipVec.x;
      e[6] = _clipVec.y;
      e[10] = _clipVec.z - 1;
      e[14] = _clipVec.w;
    }
  } else {
    _qVec.set(
      (Math.sign(_clipVec.x) + e[8]) / e[0],
      (Math.sign(_clipVec.y) + e[9]) / e[5],
      -1,
      (1 + e[10]) / e[14]
    );

    const dot = _clipVec.dot(_qVec);
    if (Math.abs(dot) > 1e-6) {
      _clipVec.multiplyScalar(2 / dot);
      e[2] = _clipVec.x;
      e[6] = _clipVec.y;
      e[10] = _clipVec.z + 1;
      e[14] = _clipVec.w;
    }
  }

  return outMatrix;
}
