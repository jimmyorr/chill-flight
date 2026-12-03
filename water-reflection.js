// Planar water reflection render pass for mid, high, and ultra presets.
// Renders an inverted low-res pass into an offscreen RGBA target cleared to
// alpha = 0 over open sky so waterMaterial blends reflected terrain, mountains,
// piers, buildings, and trees seamlessly over its full-res procedural sky/clouds.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {WATER_LEVEL} from './constants.js';
import {state} from './state.js';
import {dirLight, renderer, skyGroup} from './sky.js';
import {chunks, waterUniforms} from './terrain-geometry.js';
import {performanceMonitor} from './game-performance.js';
import {globalInstancer} from './terrain-chunks.js';
import {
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

function ensureTarget(scale) {
  renderer.getDrawingBufferSize(_bufSize);
  const w = Math.max(128, Math.round(_bufSize.x * scale));
  const h = Math.max(128, Math.round(_bufSize.y * scale));
  if (!reflTarget) {
    reflTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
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

export function updateWaterReflection(scene, camera) {
  if (!renderer || !camera) {
    waterUniforms.uWaterReflAmt.value = 0;
    return;
  }

  // Wait until the directional shadow map has been allocated on frame 1 so
  // WebGL2 never samples a null depth map during the reflection pass.
  if (dirLight.castShadow && !dirLight.shadow.map) {
    waterUniforms.uWaterReflAmt.value = 0;
    return;
  }

  let hasVisibleWater = false;
  for (const chunk of chunks.values()) {
    const w = chunk.userData?.water;
    if (w && w.visible && chunk.visible) {
      hasVisibleWater = true;
      break;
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
    pixelRatioMultiplier: performanceMonitor.pixelRatioMultiplier,
  });

  if (!plan) {
    waterUniforms.uWaterReflAmt.value = 0;
    return;
  }

  const target = ensureTarget(plan.tier.scale);
  computeReflectionCamera(
    camera,
    reflCam,
    waterUniforms.uWaterReflMatrix.value,
    WATER_LEVEL
  );

  // Hide water (prevents sampling the target we are writing to), skyGroup
  // (keeps open sky at alpha = 0 so waterMaterial preserves full-res sky/clouds),
  // auxiliary overlays, and (on mid) global instanced props for low draw-call cost.
  _hidden.length = 0;
  hideForPass(skyGroup);
  if (!plan.tier.includeInstances) {
    hideForPass(globalInstancer.group);
  }
  for (const chunk of chunks.values()) {
    hideForPass(chunk.userData?.water);
  }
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
    for (let i = 0; i < _hidden.length; i++) {
      _hidden[i].visible = true;
    }
    _hidden.length = 0;
  }

  waterUniforms.uWaterReflTex.value = target.texture;
  waterUniforms.uWaterReflAmt.value = plan.strength;
}
