// Planar water reflection render pass for mid, high, and ultra presets.
// Renders an inverted low-res pass into an offscreen RGBA target cleared to
// alpha = 0 over open sky so waterMaterial blends reflected terrain, mountains,
// piers, buildings, and trees seamlessly over its full-res procedural sky/clouds.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {hooks} from './hooks.js';
import {BASE_FLIGHT_SPEED, WATER_LEVEL} from './constants.js';
import {state} from './state.js';
import {planeGroup} from './airplane.js';
import {dirLight, renderer, skyGroup} from './sky.js';
import {chunks, waterUniforms} from './terrain-geometry.js';
import {globalInstancer} from './terrain-chunks.js';
import {hideUnseenChunks, showHidden} from './scene-culling.js';
import {
  WATER_REFL_TIERS,
  computePlayerWaterReflection,
  computeReflectionCamera,
  parseWaterReflParam,
  resolveWaterReflectionPlan,
} from './water-reflection-logic.js';

const urlOverride = parseWaterReflParam(
  ChillFlightLogic.urlParams.get('waterRefl')
);

const reflCam = new THREE.PerspectiveCamera();
const _bufSize = new THREE.Vector2();
const _camPos = new THREE.Vector3();
const _savedClearColor = new THREE.Color();
const _clearZero = new THREE.Color(0x000000);
const _hidden = [];

let reflTarget = null;

// Higher than this over the water the mirror image is drawn every other frame:
// the shader looks it up with the matrix it was drawn with, so it stays in
// place, and the plane's own reflection, which moves, is far below. A turn of
// more than REUSE_TURN (radians) redraws it, or its edge would come into view.
// Fishing looks at the same shore from the same spot, with water over half the
// screen: every third frame there, as drawing the land twice slows an iPhone.
const REUSE_HEIGHT = 150;
const FISHING_REUSES = 2;
const REUSE_TURN = 0.01;
const _drawnFrom = new THREE.Quaternion();
const _facing = new THREE.Quaternion();
let drawnTier = null;
let reusesLeft = 0; // frames that may show the mirror image drawn last

function reuseLastMirror(camera, height, tier) {
  camera.getWorldQuaternion(_facing);
  const fishing = state.riding === 'fishing';
  const reuse =
    reusesLeft > 0 &&
    hooks.perfTest?.oldWay !== 'mirror' &&
    tier === drawnTier &&
    (fishing || height > REUSE_HEIGHT) &&
    _facing.angleTo(_drawnFrom) < REUSE_TURN;
  if (reuse) {
    reusesLeft--;
  } else {
    reusesLeft = fishing ? FISHING_REUSES : 1;
    _drawnFrom.copy(_facing);
  }
  drawnTier = tier;
  return reuse;
}

function ensureTarget(scale) {
  // Sized from the screen at its own pixel density (up to 2x), not the
  // drawing buffer: Mid draws at 0.75x and adaptive resolution can drop that
  // to 0.56x, which left a phone's Mid mirror about 110 px wide and blocky
  renderer.getSize(_bufSize);
  const density = Math.min(window.devicePixelRatio || 1, 2) * scale;
  const w = Math.max(128, Math.round(_bufSize.x * density));
  const h = Math.max(128, Math.round(_bufSize.y * density));
  if (!reflTarget) {
    reflTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      // Smooths the stair-stepped edges of mountains and the plane, which
      // the water magnifies several times (cheap on phone GPUs)
      samples: ChillFlightLogic.MSAA ?? 4,
    });
    reflTarget.texture.generateMipmaps = false;
  } else if (reflTarget.width !== w || reflTarget.height !== h) {
    reflTarget.setSize(w, h);
  }
  return reflTarget;
}

function hideForPass(obj) {
  if (obj && obj.visible) {
    obj.visible = false;
    _hidden.push(obj);
  }
}

function renderReflectionPass(scene, camera, tier, hidePlayer = false) {
  const target = ensureTarget(tier.scale);
  hooks.beforeRender?.(camera);
  computeReflectionCamera(
    camera,
    reflCam,
    waterUniforms.uWaterReflMatrix.value,
    WATER_LEVEL
  );

  // Hide water (prevents sampling the target we are writing to), skyGroup
  // (keeps open sky at alpha = 0 so waterMaterial preserves full-res sky/clouds),
  // auxiliary overlays, global instanced props on mid, and far-LOD instanced
  // tiles on high/ultra (distant 1-pixel tree smears in a low-res mirror).
  _hidden.length = 0;
  hideForPass(skyGroup);
  if (hidePlayer) {
    // Not planeGroup, which holds the headlight: with a light fewer than in the
    // main picture, every material changed shaders twice a frame, and the
    // shaders for that were compiled in the middle of a water landing
    hideForPass(state.airplaneModel);
  }
  if (!tier.includeInstances) {
    hideForPass(globalInstancer.group);
  } else {
    hideForPass(globalInstancer.farGroup);
  }
  for (const chunk of chunks.values()) {
    hideForPass(chunk.userData?.water);
  }
  hideUnseenChunks(reflCam, _hidden);
  const children = scene.children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.userData?.skipWaterReflection) {
      hideForPass(child);
    }
  }

  const prevTarget = renderer.getRenderTarget();
  renderer.getClearColor(_savedClearColor);
  const prevClearAlpha = renderer.getClearAlpha();
  const prevShadowAuto = renderer.shadowMap.autoUpdate;
  const prevShadowNeeds = renderer.shadowMap.needsUpdate;
  const prevXrEnabled = renderer.xr.enabled;

  try {
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(target);
    renderer.setClearColor(_clearZero, 0);
    renderer.clear(true, true, false);
    renderer.render(scene, reflCam);
  } finally {
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(_savedClearColor, prevClearAlpha);
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    renderer.shadowMap.needsUpdate = prevShadowNeeds;
    renderer.xr.enabled = prevXrEnabled;
    showHidden(_hidden);
  }

  waterUniforms.uWaterReflTex.value = target.texture;
}

export function updateWaterReflection(scene, camera) {
  if (!renderer || !camera) {
    waterUniforms.uWaterReflAmt.value = 0;
    waterUniforms.uPlaneReflWake.value.set(0, 0, 0, 0);
    return;
  }

  // Wait until the directional shadow map has been allocated on frame 1 so
  // WebGL2 never samples a null depth map during the reflection pass.
  if (dirLight.castShadow && !dirLight.shadow.map) {
    waterUniforms.uWaterReflAmt.value = 0;
    waterUniforms.uPlaneReflWake.value.set(0, 0, 0, 0);
    return;
  }

  let hasVisibleWater = state.riding === 'fishing';
  if (!hasVisibleWater) {
    for (const chunk of chunks.values()) {
      const w = chunk.userData?.water;
      if (w && w.visible && chunk.visible) {
        hasVisibleWater = true;
        break;
      }
    }
  }

  camera.updateMatrixWorld();
  _camPos.setFromMatrixPosition(camera.matrixWorld);

  const plan = resolveWaterReflectionPlan({
    preset: state.graphicsPreset,
    urlOverride,
    isVR: renderer.xr.isPresenting || state.isVRPresenting,
    camY: _camPos.y,
    waterLevel: WATER_LEVEL,
    hasVisibleWater,
  });

  if (!plan) {
    reusesLeft = 0;
    waterUniforms.uWaterReflAmt.value = 0;
    waterUniforms.uPlaneReflWake.value.set(0, 0, 0, 0);
    return;
  }

  const speedKts =
    BASE_FLIGHT_SPEED * Math.abs(state.flightSpeedMultiplier || 0) * 60;
  const playerRefl = planeGroup
    ? computePlayerWaterReflection({
        isOnWater: Boolean(state.isOnWater),
        isOnGround: Boolean(state.isOnGround),
        planeY: planeGroup.position.y,
        waterLevel: WATER_LEVEL,
        speedKts,
        isBuggy: Boolean(state.airplaneModel?.isBuggy),
      })
    : {calmAmt: 0, wakeFade: 0, hidePlayer: false};

  waterUniforms.uPlaneReflWake.value.set(
    planeGroup ? planeGroup.position.x : 0,
    planeGroup ? planeGroup.position.z : 0,
    playerRefl.wakeFade,
    playerRefl.calmAmt
  );

  if (!reuseLastMirror(camera, _camPos.y - WATER_LEVEL, plan.tier)) {
    renderReflectionPass(scene, camera, plan.tier, playerRefl.hidePlayer);
  }
  waterUniforms.uWaterReflAmt.value = plan.strength;
}

// Allocates the planar reflection FBO and runs one inverted pass during
// loading-screen warm-up regardless of camera altitude (on mid, the boot orbit
// camera sits above altMax so updateWaterReflection would otherwise wait until
// the intro camera swoops down).
export function warmWaterReflection(scene, camera) {
  if (
    !renderer ||
    !camera ||
    renderer.xr.isPresenting ||
    state.isVRPresenting ||
    urlOverride === false
  ) {
    return;
  }
  if (dirLight.castShadow && !dirLight.shadow.map) return;

  let tier = WATER_REFL_TIERS[state.graphicsPreset] || null;
  if (urlOverride === true && !tier) {
    tier = WATER_REFL_TIERS.high;
  }
  if (!tier) return;

  camera.updateMatrixWorld();
  renderReflectionPass(scene, camera, tier);
  waterUniforms.uWaterReflAmt.value = 0;
}
