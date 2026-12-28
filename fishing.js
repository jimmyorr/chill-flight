// --- FISHING ---
// Three relaxing fishing spots per world seed (Pond, Pier, Fishing boat),
// accessible from Activities or by flying close to a spot (?fishing=1/2/3 or
// ?fishing=pond/pier/boat starts there; ?fishing=0 disables it).
// While stationary, swaps in a finely subdivided local close-up water patch
// with a 128x128 baked shoreline depth/distance field, analytic expanding
// ripples for casts/bobber/nibbles/splashes, pier piling contact rings,
// translucent shallows with subtle caustics, underwater fish silhouettes, and
// 4-point swell buoyancy on the open-water boat.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {
  CLOUD_GLSL,
  CLOUD_SHADOW_GLSL,
  FAR_SEA_GLSL,
  FOG_SKY_FRAGMENT_GLSL,
  FOG_SKY_VERTEX_GLSL,
  GROUND_FOG_GLSL,
  HAZE_SUN_GLSL,
  SKY_TABLE_GLSL,
  WATER_LEVEL,
  addAtmosphereUniforms,
  moonlightUniforms,
  terrainUniforms,
  waterSwell,
} from './constants.js';
import {ART_PAINTED, ART_POST} from './art-style.js';
import {skyUniforms} from './sky-uniforms.js';
import {planeGroup} from './airplane.js';
import {boatMat} from './boat-models.js';
import {
  WATER_SWELL_GLSL,
  chunks,
  getElevation,
  waterUniforms,
} from './terrain-geometry.js';
import {drawnGroundHeight, isGroundDrawn} from './terrain-chunks.js';
import {t} from './i18n.js';
import {log} from './logger.js';
import {notificationHaptic, uiImpactHaptic} from './haptics.js';
import {
  playFishingBite,
  playFishingCast,
  playFishingCatch,
  playFishingPlop,
  playFishingReel,
} from './sfx-events.js';
import {throwUp} from './particles.js';
import {
  backToVehicle,
  behindCurtain,
  bringVehicle,
  canRide,
  getOff,
  getOn,
  isFading,
  keepTouches,
  lookFrom,
  offerButton,
  pauseButton,
  pauseRide,
  setFov,
} from './ride.js';
import {lookAbout, tall} from './seat-view.js';
import {
  CAST_FLIGHT_TIME,
  MAX_RIPPLES,
  REEL_TIME,
  RIPPLE_DURATION,
  boatBuoyancy,
  createAmbientFish,
  createFishingState,
  createRipples,
  findFishingSpots,
  pullLine,
  releaseCast,
  spawnRipple,
  startCharge,
  stepAmbientFish,
  stepFishing,
} from './fishing-logic.js';
import {
  FISHING_EYE,
  PIER_PILINGS,
  ROD_TIP_LOCAL,
  bobberModel,
  catchModel,
  fishShadowModel,
  fishingBoatModel,
  fishingPierModel,
  fishingPondDeckModel,
  fishingRodModel,
} from './fishing-models.js';

const OFFER = 850;
const FORGET = 1150;
const FOV = {WIDE: 54, TALL: 68};
const LOCAL_WATER_RADIUS = 235;
const OUTER_WATER_RADIUS = 8500;
const LOCAL_DEPTH_RES = 128;
const LOCAL_DEPTH_SPAN = LOCAL_WATER_RADIUS * 2;
const MAX_PILINGS = 6;
const AMBIENT_FISH_COUNT = 6;
const SPRAY_COLOR = new THREE.Color(0xeef7fc);
// Shared vertical swell scale between the fishing water vertex shader,
// floating bobber, and buoyant skiff so nothing slices or drifts apart.
const SPOT_SWELL_SCALE = {pond: 0.06, pier: 0.45, boat: 0.85};

const params = new URLSearchParams(window.location.search);
const fishingParam = params.get('fishing');
const running =
  ChillFlightLogic.SHOW_OBJECTS !== false &&
  fishingParam !== '0' &&
  fishingParam !== 'false';

function parseStartSpot(raw) {
  if (!raw || raw === '0' || raw === 'false') return null;
  const s = raw.toLowerCase();
  if (s === '1' || s === 'true' || s === 'pond') return 'pond';
  if (s === '2' || s === 'pier') return 'pier';
  if (s === '3' || s === 'boat') return 'boat';
  return 'pond';
}
const startSpotId = parseStartSpot(fishingParam);

// Cached scenic spots for the active world seed
let cachedSeed = null;
let cachedSpots = [];

const inTheWay = (x, z) =>
  ChillFlightLogic.roadDistance(x, z) < 55 ||
  ChillFlightLogic.railDistance(x, z) < 55 ||
  ChillFlightLogic.isOnAirport(x, z, 65);

function getSpots() {
  if (!running) return [];
  const seed = ChillFlightLogic.WORLD_SEED || 1;
  if (cachedSeed !== seed || !cachedSpots.length) {
    cachedSeed = seed;
    cachedSpots = findFishingSpots(getElevation, inTheWay, seed, WATER_LEVEL);
  }
  return cachedSpots;
}

// --- LOCAL CLOSE-UP FISHING WATER ---
// Built lazily on first entry (behind the fade curtain) so players who never
// fish pay zero shader compile time or GPU memory. While fishing is active,
// chunk water meshes are hidden and this single surface spans smoothly from
// fine close-up rings out to the draw-distance horizon, eliminating dual-mesh
// Z-fighting and swell slicing.
let waterObj = null; // {mesh, mat, uniforms, depthTex, depthData}
const hiddenChunkWater = new Set();

function hideChunkWater() {
  for (const chunk of chunks.values()) {
    const w = chunk.userData?.water;
    if (w && w.visible) {
      w.visible = false;
      hiddenChunkWater.add(w);
    }
  }
}

function restoreChunkWater() {
  for (const w of hiddenChunkWater) {
    w.visible = true;
  }
  hiddenChunkWater.clear();
}

function buildPolarDiscGeometry(
  localRadius = LOCAL_WATER_RADIUS,
  outerRadius = OUTER_WATER_RADIUS
) {
  // Dense rings near the angler (0.8..235 u) for close-up ripples and swells,
  // then geometric rings out to outerRadius (rescaled in the vertex shader to
  // match the active preset's uRenderRadius cleanly).
  const radii = [];
  let r = 0.8;
  while (r < localRadius) {
    radii.push(r);
    const step = r < 24 ? 1.4 : r < 70 ? 2.8 : r < 140 ? 6.0 : 12.0;
    r += step;
  }
  radii.push(localRadius);
  const outerRings = 24;
  for (let k = 1; k <= outerRings; k++) {
    const u = k / outerRings;
    radii.push(localRadius + (outerRadius - localRadius) * u * u);
  }
  const segs = 64;
  const pos = [0, 0, 0];
  const idx = [];
  for (const rr of radii) {
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    }
  }
  for (let j = 0; j < segs; j++) idx.push(0, 1 + ((j + 1) % segs), 1 + j);
  for (let i = 1; i < radii.length; i++) {
    const o0 = 1 + (i - 1) * segs;
    const o1 = 1 + i * segs;
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      idx.push(o0 + j, o0 + j1, o1 + j, o0 + j1, o1 + j1, o1 + j);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

// Bakes a 128x128 RGBA8 texture centered at (cx, cz) covering LOCAL_DEPTH_SPAN:
//   R = depth / 24.0 (0 = dry, 1 = 24+ units deep)
//   G = horizontal distance to nearest dry shoreline / 48.0 (2-pass chamfer EDT)
//   B = calm factor (1 = sheltered pond, 0 = open sea)
//   A = 255
function bakeLocalDepthMap(cx, cz, calmByte, data, tex) {
  const N = LOCAL_DEPTH_RES;
  const half = LOCAL_DEPTH_SPAN * 0.5;
  const step = LOCAL_DEPTH_SPAN / N;
  const dist = new Float32Array(N * N);

  for (let j = 0; j < N; j++) {
    const wz = cz - half + (j + 0.5) * step;
    for (let i = 0; i < N; i++) {
      const wx = cx - half + (i + 0.5) * step;
      const depth = WATER_LEVEL - getElevation(wx, wz);
      const idx = j * N + i;
      const o = idx * 4;
      data[o] = Math.max(0, Math.min(255, Math.round((depth / 24) * 255)));
      data[o + 2] = calmByte;
      data[o + 3] = 255;
      dist[idx] = depth <= 0 ? 0 : 9999;
    }
  }

  // Two-pass 2D chamfer distance transform (< 1 ms for 128x128)
  const diag = step * 1.41421356;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const idx = j * N + i;
      let d = dist[idx];
      if (d === 0) continue;
      if (i > 0) d = Math.min(d, dist[idx - 1] + step);
      if (j > 0) {
        d = Math.min(d, dist[idx - N] + step);
        if (i > 0) d = Math.min(d, dist[idx - N - 1] + diag);
        if (i < N - 1) d = Math.min(d, dist[idx - N + 1] + diag);
      }
      dist[idx] = d;
    }
  }
  for (let j = N - 1; j >= 0; j--) {
    for (let i = N - 1; i >= 0; i--) {
      const idx = j * N + i;
      let d = dist[idx];
      if (d === 0) continue;
      if (i < N - 1) d = Math.min(d, dist[idx + 1] + step);
      if (j < N - 1) {
        d = Math.min(d, dist[idx + N] + step);
        if (i < N - 1) d = Math.min(d, dist[idx + N + 1] + diag);
        if (i > 0) d = Math.min(d, dist[idx + N - 1] + diag);
      }
      dist[idx] = d;
    }
  }

  for (let idx = 0; idx < N * N; idx++) {
    data[idx * 4 + 1] = Math.max(
      0,
      Math.min(255, Math.round((dist[idx] / 48) * 255))
    );
  }
  tex.needsUpdate = true;
}

function ensureFishingWater() {
  if (waterObj) return waterObj;

  const depthData = new Uint8Array(LOCAL_DEPTH_RES * LOCAL_DEPTH_RES * 4);
  const depthTex = new THREE.DataTexture(
    depthData,
    LOCAL_DEPTH_RES,
    LOCAL_DEPTH_RES,
    THREE.RGBAFormat
  );
  depthTex.minFilter = THREE.LinearFilter;
  depthTex.magFilter = THREE.LinearFilter;
  depthTex.wrapS = THREE.ClampToEdgeWrapping;
  depthTex.wrapT = THREE.ClampToEdgeWrapping;
  depthTex.generateMipmaps = false;

  const rippleVecs = Array.from(
    {length: MAX_RIPPLES},
    () => new THREE.Vector4(0, 0, -999, 0)
  );
  const pilingVecs = Array.from(
    {length: MAX_PILINGS},
    () => new THREE.Vector2(0, 0)
  );

  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: waterUniforms.uTime,
      uSkyTime: skyUniforms.uTime,
      uNoiseTex: skyUniforms.uNoiseTex,
      uCloudNoiseTex: skyUniforms.uCloudNoiseTex,
      uCloudDensity: skyUniforms.uCloudDensity,
      uCloudHeight: skyUniforms.uCloudHeight,
      uShowClouds: skyUniforms.uShowClouds,
      uCloudTypes: skyUniforms.uCloudTypes,
      uCloudCover: skyUniforms.uCloudCover,
      uSnowDeck: skyUniforms.uSnowDeck,
      uSunDirection: terrainUniforms.uSunDirection,
      uTopColor: terrainUniforms.uTopColor,
      uBottomColor: terrainUniforms.uBottomColor,
      uStormSky: terrainUniforms.uStormSky,
      uRenderRadius: terrainUniforms.uRenderRadius,
      uNearEdgeFade: terrainUniforms.uNearEdgeFade,
      uSpecularDir: waterUniforms.uSpecularDir,
      uSunColor: waterUniforms.uSunColor,
      uGlitterWarm: waterUniforms.uGlitterWarm,
      uWhitecaps: waterUniforms.uWhitecaps,
      uWaterReflTex: waterUniforms.uWaterReflTex,
      uWaterReflMatrix: waterUniforms.uWaterReflMatrix,
      uWaterReflAmt: waterUniforms.uWaterReflAmt,
      uMoonDir: moonlightUniforms.uMoonDir,
      uMoonBright: moonlightUniforms.uMoonBright,
      uLocalDepthTex: {value: depthTex},
      uLocalSpan: {value: LOCAL_DEPTH_SPAN},
      uLocalRadius: {value: LOCAL_WATER_RADIUS},
      uRipples: {value: rippleVecs},
      uPilings: {value: pilingVecs},
      uPilingCount: {value: 0},
      uSpotClarity: {value: 0.7},
      uWaveCalm: {value: 0.5},
      uSwellScale: {value: SPOT_SWELL_SCALE.pond},
      uBoatHull: {value: new THREE.Vector4(0, 0, 0, 0)},
      uBoatDir: {value: new THREE.Vector2(0, 1)},
    },
  ]);
  // Re-bind live shared uniform objects (UniformsUtils.merge clones them)
  uniforms.uTime = waterUniforms.uTime;
  uniforms.uSkyTime = skyUniforms.uTime;
  uniforms.uNoiseTex = skyUniforms.uNoiseTex;
  uniforms.uCloudNoiseTex = skyUniforms.uCloudNoiseTex;
  uniforms.uCloudDensity = skyUniforms.uCloudDensity;
  uniforms.uCloudHeight = skyUniforms.uCloudHeight;
  uniforms.uShowClouds = skyUniforms.uShowClouds;
  uniforms.uCloudTypes = skyUniforms.uCloudTypes;
  uniforms.uCloudCover = skyUniforms.uCloudCover;
  uniforms.uSnowDeck = skyUniforms.uSnowDeck;
  uniforms.uSunDirection = terrainUniforms.uSunDirection;
  uniforms.uTopColor = terrainUniforms.uTopColor;
  uniforms.uBottomColor = terrainUniforms.uBottomColor;
  uniforms.uStormSky = terrainUniforms.uStormSky;
  uniforms.uRenderRadius = terrainUniforms.uRenderRadius;
  uniforms.uNearEdgeFade = terrainUniforms.uNearEdgeFade;
  uniforms.uSpecularDir = waterUniforms.uSpecularDir;
  uniforms.uSunColor = waterUniforms.uSunColor;
  uniforms.uGlitterWarm = waterUniforms.uGlitterWarm;
  uniforms.uWhitecaps = waterUniforms.uWhitecaps;
  uniforms.uWaterReflTex = waterUniforms.uWaterReflTex;
  uniforms.uWaterReflMatrix = waterUniforms.uWaterReflMatrix;
  uniforms.uWaterReflAmt = waterUniforms.uWaterReflAmt;
  uniforms.uMoonDir = moonlightUniforms.uMoonDir;
  uniforms.uMoonBright = moonlightUniforms.uMoonBright;
  addAtmosphereUniforms({uniforms});

  const vertexShader = `
    uniform float uTime;
    uniform sampler2D uLocalDepthTex;
    uniform float uLocalSpan;
    uniform float uLocalRadius;
    uniform float uRenderRadius;
    uniform vec3 uSunDirection;
    uniform float uSwellScale;
    uniform vec4 uRipples[${MAX_RIPPLES}];
    varying vec3 vWorldPos;
    varying vec3 vSmoothNormal;
    varying vec2 vLocalUV;
    varying vec2 vLocalXZ;
    varying float vRadial;
    varying float vDistanceXZ;
    varying float vFogDepth;
    ${WATER_SWELL_GLSL}
    ${SKY_TABLE_GLSL}
    ${FOG_SKY_VERTEX_GLSL}
    void main() {
      float rawR = length(position.xz);
      vec2 localXZ = position.xz;
      if (rawR > uLocalRadius) {
        float frac = clamp(
          (rawR - uLocalRadius) / (${OUTER_WATER_RADIUS.toFixed(1)} - uLocalRadius),
          0.0,
          1.0
        );
        float maxR = max(uRenderRadius * 1.03, uLocalRadius + 400.0);
        float worldR = mix(uLocalRadius, maxR, frac);
        localXZ *= worldR / rawR;
      }
      vec3 wp = (modelMatrix * vec4(localXZ.x, 0.0, localXZ.y, 1.0)).xyz;
      vLocalXZ = localXZ;
      vRadial = length(localXZ);
      vDistanceXZ = length(wp.xz - cameraPosition.xz);
      vLocalUV = clamp(localXZ / uLocalSpan + 0.5, 0.004, 0.996);

      float outsideLocal = smoothstep(uLocalRadius * 0.82, uLocalRadius, vRadial);
      float depth = mix(texture2D(uLocalDepthTex, vLocalUV).r * 24.0, 12.0, outsideLocal);
      float swellDistFade = 1.0 - smoothstep(220.0, 480.0, vRadial);
      float swellCalm = smoothstep(1.0, 6.0, depth) * uSwellScale * swellDistFade;
      vec3 swellN = swell(wp.xz, uTime) * swellCalm;

      float rippleY = 0.0;
      if (vRadial < uLocalRadius) {
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
          vec4 rp = uRipples[i];
          float age = uTime - rp.z;
          if (age > 0.0 && age < ${RIPPLE_DURATION.toFixed(1)} && rp.w > 0.001) {
            float dist = length(wp.xz - rp.xy);
            float front = age * 7.2;
            float band = exp(-pow((dist - front) * 0.42, 2.0));
            float fade = (1.0 - age / ${RIPPLE_DURATION.toFixed(1)});
            rippleY += sin((dist - front) * 2.15) * band * fade * fade * rp.w * 0.22;
          }
        }
        rippleY *= (1.0 - outsideLocal);
      }

      wp.y += swellN.x + rippleY;
      vWorldPos = wp;
      vSmoothNormal = normalize(vec3(-swellN.y, 1.0, -swellN.z));
      vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
      vFogDepth = -mvPosition.z;
      #ifdef USE_FOG
        fogSkyVertex(wp);
      #endif
      gl_Position = projectionMatrix * mvPosition;
    }
  `;

  const fragmentShader = `
    ${ART_PAINTED ? '#define ANIME_WATER\n' : ''}
    uniform float uTime;
    uniform float uSkyTime;
    uniform float uCloudDensity;
    uniform float uCloudHeight;
    uniform bool uShowClouds;
    uniform vec3 uSunDirection;
    uniform vec3 uSpecularDir;
    uniform vec3 uSunColor;
    uniform float uGlitterWarm;
    uniform float uWhitecaps;
    uniform vec3 uTopColor;
    uniform vec3 uBottomColor;
    uniform float uRenderRadius;
    uniform float uNearEdgeFade;
    uniform sampler2D uWaterReflTex;
    uniform mat4 uWaterReflMatrix;
    uniform float uWaterReflAmt;
    uniform sampler2D uLocalDepthTex;
    uniform float uLocalRadius;
    uniform vec4 uRipples[${MAX_RIPPLES}];
    uniform vec2 uPilings[${MAX_PILINGS}];
    uniform float uPilingCount;
    uniform float uSpotClarity;
    uniform float uWaveCalm;
    uniform vec4 uBoatHull;
    uniform vec2 uBoatDir;
    #ifdef USE_FOG
      uniform vec3 fogColor;
      #ifdef FOG_EXP2
        uniform float fogDensity;
      #else
        uniform float fogNear;
        uniform float fogFar;
      #endif
    #endif
    varying vec3 vWorldPos;
    varying vec3 vSmoothNormal;
    varying vec2 vLocalUV;
    varying vec2 vLocalXZ;
    varying float vRadial;
    varying float vDistanceXZ;
    varying float vFogDepth;
    ${HAZE_SUN_GLSL}
    ${SKY_TABLE_GLSL}
    ${FAR_SEA_GLSL}
    ${FOG_SKY_FRAGMENT_GLSL}
    ${CLOUD_GLSL}
    ${CLOUD_SHADOW_GLSL}
    ${GROUND_FOG_GLSL}

    void main() {
      // Compute screen-space pixel footprint before any branch or discard so
      // 2x2 pixel quads keep well-defined derivatives along shorelines and
      // grazing high-DPI angles never alias into moire stippling.
      vec2 dLpX = dFdx(vLocalXZ);
      vec2 dLpY = dFdy(vLocalXZ);
      float footprint = length(abs(dLpX) + abs(dLpY));
      float rippleAA = 1.0 - smoothstep(1.2, 5.5, footprint);
      float nearRippleFade = (1.0 - smoothstep(160.0, 900.0, vRadial)) * rippleAA;

      float outsideLocal = smoothstep(uLocalRadius * 0.82, uLocalRadius, vRadial);
      vec4 localInfo = texture2D(uLocalDepthTex, vLocalUV);
      float depth = mix(localInfo.r * 24.0, 12.0, outsideLocal);
      float shoreDist = mix(localInfo.g * 48.0, 48.0, outsideLocal);
      if (outsideLocal < 0.5 && depth < 0.04) discard;

      vec2 wp = vWorldPos.xz;
      vec2 lp = vLocalXZ;
      float wt = mod(uTime, 628.3185);

      float hullFoam = 0.0;
      if (uBoatHull.z > 0.5 && vRadial < 30.0) {
        vec2 rel = wp - uBoatHull.xy;
        vec2 fwd = uBoatDir;
        vec2 right = vec2(fwd.y, -fwd.x);
        float lz = dot(rel, fwd);
        float lx = dot(rel, right);
        float ell = length(vec2(lx / uBoatHull.w, lz / uBoatHull.z));
        if (ell < 0.94) discard;
        if (ell > 0.96 && ell < 1.85) {
          float ringP = (ell - 1.0) * 14.0 - wt * 2.1;
          float env = 1.0 - smoothstep(1.0, 1.82, ell);
          hullFoam = max((1.0 - smoothstep(0.98, 1.2, ell)) * 0.7,
                         smoothstep(0.55, 0.95, sin(ringP)) * env * 0.42) * rippleAA;
        }
      }

      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float nearPatch = 1.0 - outsideLocal;
      float dayLit = max(smoothstep(-0.14, 0.14, uSunDirection.y), 0.18 + uMoonBright * 0.36);

      // Gentle precision-safe local ripples attenuated by pixel footprint
      vec2 slope = vec2(0.0);
      if (nearRippleFade > 0.002) {
        float t = wt * 1.45;
        float calmScale = mix(1.0, 0.34, uWaveCalm);
        vec2 rp1 = lp * 0.16;
        vec2 rp2 = lp * 0.42;
        float w1 = sin(dot(rp1, vec2(0.82, 0.57)) + t);
        float w2 = sin(dot(rp1, vec2(-0.55, 0.83)) + t * 1.25);
        float w3 = sin(dot(rp2, vec2(0.91, -0.41)) - t * 1.65);
        float w4 = sin(dot(rp2, vec2(0.32, 0.95)) + t * 1.9);
        slope = vec2(
          (w1 * 0.65 - w2 * 0.5 + w3 * 0.4 + w4 * 0.3),
          (w1 * 0.5 + w2 * 0.65 - w3 * 0.3 + w4 * 0.45)
        ) * (0.062 * calmScale * nearRippleFade * smoothstep(0.15, 2.5, depth));
      }

      // Interactive bobber, cast, nibble, and splash rings
      float ringSparkle = 0.0;
      if (vRadial < uLocalRadius && rippleAA > 0.02) {
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
          vec4 rp = uRipples[i];
          float age = uTime - rp.z;
          if (age > 0.0 && age < ${RIPPLE_DURATION.toFixed(1)} && rp.w > 0.001) {
            vec2 toP = wp - rp.xy;
            float d = length(toP);
            float front = age * 7.2;
            float delta = d - front;
            float env = exp(-delta * delta * 0.16) * (1.0 - age / ${RIPPLE_DURATION.toFixed(1)});
            if (env > 0.004) {
              vec2 dir = toP / max(d, 0.05);
              float wave = cos(delta * 2.15) * env * env * rp.w * rippleAA;
              slope += dir * (wave * 0.4);
              ringSparkle += max(0.0, sin(delta * 2.15)) * env * env * rp.w * rippleAA;
            }
          }
        }
      }

      // Concentric contact rings hugging wooden pier pilings
      float pilingFoam = hullFoam;
      if (uPilingCount > 0.5 && vRadial < 80.0) {
        for (int i = 0; i < ${MAX_PILINGS}; i++) {
          if (float(i) >= uPilingCount) break;
          vec2 toPost = wp - uPilings[i];
          float pd = length(toPost);
          if (pd < 8.5) {
            float ringPhase = pd * 2.3 - wt * 1.9 + float(i) * 1.1;
            float ringEnv = (1.0 - smoothstep(0.6, 8.2, pd)) * smoothstep(0.25, 0.9, pd);
            slope += (toPost / max(pd, 0.1)) * (cos(ringPhase) * ringEnv * 0.1 * rippleAA);
            float collar = 1.0 - smoothstep(0.55, 1.65, pd);
            float crestRing = smoothstep(0.55, 0.95, sin(ringPhase)) * ringEnv * 0.48 * rippleAA;
            pilingFoam = max(pilingFoam, max(collar * 0.72, crestRing));
          }
        }
      }

      vec3 n = normalize(vSmoothNormal + vec3(slope.x, 0.0, slope.y));
      float cloudShade = cloudShadowAt(vWorldPos);

      // Translucent shallow turquoise -> rich marine/pond blue
      float deep = smoothstep(1.8, 10.5, depth);
      vec3 shallowCol = mix(vec3(0.18, 0.64, 0.68), vec3(0.20, 0.54, 0.50), uWaveCalm) * dayLit;
      vec3 deepCol = mix(vec3(0.05, 0.25, 0.49), vec3(0.07, 0.29, 0.36), uWaveCalm) * dayLit;
      vec3 body = mix(shallowCol, deepCol, deep);

      // Subtle animated underwater caustics in clear daytime shallows (Pond & Pier)
      if (uSpotClarity > 0.05 && depth < 7.5 && nearPatch > 0.01 && rippleAA > 0.05) {
        vec2 cUV = lp * 0.24;
        float c1 = sin(cUV.x * 1.3 + wt * 1.1 + sin(cUV.y * 1.1 - wt * 0.7) * 1.4);
        float c2 = sin(cUV.y * 1.5 - wt * 0.9 + sin(cUV.x * 1.2 + wt * 0.8) * 1.3);
        float caust = pow(clamp(0.5 + 0.5 * c1 * c2, 0.0, 1.0), 4.0);
        float caustMask = (1.0 - smoothstep(1.2, 6.8, depth)) * smoothstep(0.1, 0.7, depth)
                        * uSpotClarity * nearPatch * rippleAA * cloudShade * smoothstep(0.02, 0.25, uSunDirection.y);
        body += vec3(0.24, 0.46, 0.42) * caust * caustMask * 0.58;
      }

      // Storm overcast cooling matching waterMaterial
      float stormSea = smoothstep(0.42, 0.88, uCloudDensity) * deep;
      float lum = dot(body, vec3(0.299, 0.587, 0.114));
      body = mix(body, vec3(lum) * vec3(0.56, 0.72, 0.84), stormSea * 0.65);

      // Sky & cloud reflection (Fresnel)
      vec3 reflNormal = normalize(mix(vec3(0.0, 1.0, 0.0), vSmoothNormal, 0.38) + vec3(slope.x, 0.0, slope.y) * 0.92);
      vec3 reflDir = reflect(-viewDir, reflNormal);
      reflDir.y = abs(reflDir.y) * 0.4 + max(reflDir.y, 0.0) * 0.6;
      reflDir = normalize(reflDir);
      vec3 nF = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.42));
      float cosTheta = max(dot(viewDir, nF), 0.05);
      float skyFresnel = 0.04 + 0.96 * pow(1.0 - cosTheta, 5.0);
      vec3 reflected = skyFromTable(reflDir, uSunDirection);
      if (uShowClouds && skyFresnel > 0.08) {
        vec4 reflClouds = cloudsAlong(vWorldPos, reflDir, uCloudHeight, uCloudDensity, uSkyTime,
                                      uSunDirection, uTopColor, uBottomColor);
        reflected = mix(reflected, reflClouds.rgb, reflClouds.a);
      }

      // View-aligned planar reflection lookup (stretches along view axis, calm sideways)
      float planarStrength = 0.0;
      if (uWaterReflAmt > 0.001) {
        vec4 planarClip = uWaterReflMatrix * vec4(vWorldPos.x, ${WATER_LEVEL.toFixed(1)}, vWorldPos.z, 1.0);
        if (planarClip.w > 0.01) {
          vec2 planarUV = (planarClip.xy / planarClip.w) * 0.5 + 0.5;
          vec2 edgeTaper = smoothstep(vec2(0.0), vec2(0.05), planarUV)
                         * smoothstep(vec2(1.0), vec2(0.95), planarUV);
          vec2 fw = normalize(-viewDir.xz + vec2(1e-5, 0.0));
          vec2 side = vec2(-fw.y, fw.x);
          vec2 tilt = slope * 1.25 + vSmoothNormal.xz * 0.35;
          float tSide = dot(tilt, side) * (0.25 + 0.75 * viewDir.y);
          float tView = dot(tilt, fw);
          vec2 bend = (side * tSide + fw * tView) * 0.14 * edgeTaper * smoothstep(0.2, 2.5, depth);
          vec4 planarSample = texture2D(uWaterReflTex, clamp(planarUV + bend, vec2(0.002), vec2(0.998)));
          if (planarSample.a > 0.02) {
            vec3 planarRGB = min(planarSample.rgb / planarSample.a, vec3(1.5));
            float edgeAlpha = smoothstep(0.05, 0.72, planarSample.a);
            float pMask = edgeAlpha * uWaterReflAmt * (1.0 - uWhitecaps * 0.45);
            reflected = mix(reflected, planarRGB, pMask);
            planarStrength = pMask;
          }
        }
      }

      float reflMix = max(skyFresnel * 0.85, planarStrength * (0.06 + 0.86 * pow(1.0 - cosTheta, 2.5)));
      vec3 col = mix(body, reflected, clamp(reflMix, 0.0, 0.88));
      col *= mix(1.0, cloudShade, 0.32);

      // Sun / moon glitter on ripples & rings (softened at grazing footprints)
      vec3 halfVec = normalize(uSpecularDir + viewDir);
      float spec = pow(max(dot(n, halfVec), 0.0), 320.0) * 1.45 * mix(0.35, 1.0, rippleAA)
                 + pow(max(dot(n, halfVec), 0.0), 48.0) * 0.16;
      float lowSun = (1.0 - smoothstep(0.04, 0.35, uSpecularDir.y)) * uGlitterWarm;
      vec3 glitterTint = mix(vec3(0.86, 0.93, 1.0), mix(vec3(1.0), vec3(1.0, 0.72, 0.36), lowSun), uGlitterWarm);
      col += uSunColor * glitterTint * min(spec, 2.0) * cloudShade * cloudShade;

      // Crisp bright crest lift on bobber/fish ripple rings
      vec3 foamLight = vec3(0.88, 0.94, 0.98) * dayLit;
      col = mix(col, foamLight, clamp(ringSparkle * 0.56, 0.0, 0.65));

      // Gentle shoreline foam: subtle waterline rim on calm inland ponds,
      // full oblique surf wash on coastal pier; zero outside local depth map.
      float shoreFoam = 0.0;
      if (outsideLocal < 0.95 && shoreDist < 24.0) {
        float along = dot(lp, vec2(0.045, 0.061));
        float waveSet = 0.65 + 0.35 * sin(wt * 0.35 + along * 0.7);
        float phase = wt * 1.35 + shoreDist * 0.38 + along + sin(lp.x * 0.08 - lp.y * 0.09) * 0.8;
        float crest = smoothstep(0.32, 0.82, 0.5 + 0.5 * sin(phase)) * waveSet;
        float edge = 1.0 - smoothstep(0.8, mix(4.2, 2.4, uWaveCalm), shoreDist);
        float reach = 1.0 - smoothstep(6.0, mix(22.0, 8.5, uWaveCalm), shoreDist);
        float surfStrength = mix(1.0, 0.2, uWaveCalm) * (1.0 - outsideLocal);
        shoreFoam = max(edge * mix(0.82, 0.22, uWaveCalm), crest * reach * 0.76 * surfStrength);
      }
      float totalFoam = clamp(max(shoreFoam, pilingFoam), 0.0, 0.92);
      col = mix(col, foamLight, totalFoam);

      // Clear translucent shallows for spotting fish shadows, opaque toward deep & horizon
      float clearDepth = mix(0.46, 0.78, 1.0 - uSpotClarity * nearPatch);
      float alpha = mix(clearDepth, 0.96, deep);
      alpha = max(alpha, max(skyFresnel * 0.9, totalFoam));
      alpha *= mix(smoothstep(0.04, 0.55, depth), 1.0, outsideLocal);

      // Horizon handoff into far-terrain sea ring (matching terrain-geometry.js)
      float farSeaBlend = smoothstep(uRenderRadius * 0.8, uRenderRadius * 0.97, vDistanceXZ) * (1.0 - uNearEdgeFade);
      col = mix(col, farSeaColor(viewDir, uSunDirection), farSeaBlend);
      alpha = mix(alpha, 1.0, farSeaBlend);

      #ifdef USE_FOG
        vec3 fogSkyColor = fogSkyColorAt(vWorldPos);
        #ifdef FOG_EXP2
          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #else
          float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
        #endif
        float xzFogFactor = smoothstep(0.9, 0.99, vDistanceXZ / max(uRenderRadius, 1.0)) * uNearEdgeFade;
        float finalFogFactor = max(fogFactor, xzFogFactor);
        float mistHere = groundFogAlong(cameraPosition, vWorldPos);
        col = mix(col, groundFogColor(fogSkyColor, cameraPosition, vWorldPos), mistHere);
        col = mix(col, fogSkyColor, finalFogFactor);
      #endif

      // Smoothly taper off past the draw distance when far-terrain sea takes over
      if (uNearEdgeFade < 0.5) {
        alpha *= 1.0 - smoothstep(uRenderRadius * 0.98, uRenderRadius * 1.03, vDistanceXZ);
      }

      gl_FragColor = vec4(col, alpha);
    }
  `;

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  if (ART_POST) {
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.SrcAlphaFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    mat.blendSrcAlpha = THREE.ZeroFactor;
    mat.blendDstAlpha = THREE.ZeroFactor;
  }

  const mesh = new THREE.Mesh(buildPolarDiscGeometry(), mat);
  mesh.name = 'fishing-water';
  mesh.renderOrder = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.userData.skipWaterReflection = true;
  scene.add(mesh);

  waterObj = {mesh, mat, uniforms, depthTex, depthData, rippleVecs, pilingVecs};
  return waterObj;
}

// --- SCENE PROPS (LAZILY BUILT ON FIRST FISHING SESSION) ---
let props = null;
const LINE_SEGS = 12;

function ensureProps() {
  if (props) return props;
  const root = new THREE.Group();
  root.name = 'fishing-scene';
  root.visible = false;
  scene.add(root);

  const pondDeck = new THREE.Mesh(fishingPondDeckModel(), boatMat);
  const pierDeck = new THREE.Mesh(fishingPierModel(), boatMat);
  const boatHull = new THREE.Mesh(fishingBoatModel(), boatMat);
  pondDeck.visible = false;
  pierDeck.visible = false;
  boatHull.visible = false;
  root.add(pondDeck, pierDeck, boatHull);

  // Hand-held fishing rod attached to a pivot positioned near the seat
  const rodPivot = new THREE.Group();
  const rodMesh = new THREE.Mesh(fishingRodModel(), boatMat);
  rodPivot.add(rodMesh);
  rodPivot.userData.skipWaterReflection = true;
  root.add(rodPivot);

  // Floating bobber
  const bobberMesh = new THREE.Mesh(bobberModel(), boatMat);
  bobberMesh.visible = false;
  bobberMesh.userData.skipWaterReflection = true;
  root.add(bobberMesh);

  // Curved fishing line connecting rod tip to bobber
  const linePos = new Float32Array((LINE_SEGS + 1) * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const lineMat = new THREE.LineBasicMaterial({
    color: 0xeef5fa,
    transparent: true,
    opacity: 0.78,
  });
  const lineMesh = new THREE.Line(lineGeo, lineMat);
  lineMesh.frustumCulled = false;
  lineMesh.visible = false;
  lineMesh.userData.skipWaterReflection = true;
  root.add(lineMesh);

  // Celebratory 3D catch display holder
  const catchPivot = new THREE.Group();
  catchPivot.visible = false;
  catchPivot.userData.skipWaterReflection = true;
  root.add(catchPivot);

  // Ambient underwater fish silhouettes swimming below the water surface
  const shadowGeo = fishShadowModel();
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x0c2433,
    transparent: true,
    opacity: 0.56,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
  });
  const fishShadows = [];
  for (let i = 0; i < AMBIENT_FISH_COUNT; i++) {
    const m = new THREE.Mesh(shadowGeo, shadowMat);
    m.renderOrder = -1;
    m.visible = false;
    m.userData.skipWaterReflection = true;
    root.add(m);
    fishShadows.push(m);
  }

  props = {
    root,
    decks: {pond: pondDeck, pier: pierDeck, boat: boatHull},
    rodPivot,
    rodMesh,
    bobberMesh,
    lineMesh,
    linePos,
    catchPivot,
    catchMesh: null,
    fishShadows,
  };
  return props;
}

// --- HUD & INPUT ---
let ui = null;
const look = lookAbout([-0.68, 0.88]);
const heldKeys = new Set();

function ensureUI() {
  if (ui) return ui;
  const root = document.createElement('div');
  root.id = 'fishing';
  root.hidden = true;
  root.innerHTML = `
    <button type="button" class="photo-close">✕</button>
    <div class="fishing-card">
      <b class="fishing-spot"></b>
      <span class="fishing-count"></span>
    </div>
    <button type="button" class="ride-swap">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7"></path></svg>
    </button>
    <div class="photo-hint" aria-live="polite"></div>
    <div class="fishing-catch" hidden aria-live="polite">
      <b class="fishing-catch-name"></b>
      <span class="fishing-catch-size"></span>
      <small class="fishing-catch-note"></small>
    </div>
    <div class="fishing-controls">
      <div class="fishing-meter" hidden><i></i></div>
      <button type="button" class="fishing-action"></button>
    </div>
  `;
  document.body.appendChild(root);
  keepTouches(root);
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  const closeBtn = root.querySelector('.photo-close');
  const swapBtn = root.querySelector('.ride-swap');
  const pause = pauseButton(root);
  const spotEl = root.querySelector('.fishing-spot');
  const countEl = root.querySelector('.fishing-count');
  const hintEl = root.querySelector('.photo-hint');
  const catchEl = root.querySelector('.fishing-catch');
  const catchNameEl = root.querySelector('.fishing-catch-name');
  const catchSizeEl = root.querySelector('.fishing-catch-size');
  const catchNoteEl = root.querySelector('.fishing-catch-note');
  const meterEl = root.querySelector('.fishing-meter');
  const meterFillEl = meterEl.querySelector('i');
  const actionBtn = root.querySelector('.fishing-action');

  closeBtn.addEventListener('click', () => leaveFishing());
  swapBtn.addEventListener('click', () => {
    uiImpactHaptic('LIGHT');
    const spots = getSpots();
    if (!spots.length) return;
    const nextIdx = (spotIdx + 1) % spots.length;
    behindCurtain(() => active && settleSpot(nextIdx), spotLandReady);
  });

  // Action button: press-and-hold to charge cast, or tap to cast / reel in / pull in
  let actionPointer = null;
  actionBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (!active || !fstate) return;
    actionPointer = e.pointerId;
    actionBtn.setPointerCapture?.(e.pointerId);
    handleActionPress();
  });
  const endAction = (e) => {
    if (actionPointer !== e.pointerId) return;
    actionPointer = null;
    handleActionRelease();
  };
  actionBtn.addEventListener('pointerup', endAction);
  actionBtn.addEventListener('pointercancel', endAction);

  // Drag on open background to look around peacefully
  let dragFinger = null;
  root.addEventListener('pointerdown', (e) => {
    if (e.target !== root || dragFinger) return;
    dragFinger = {id: e.pointerId, x: e.clientX, y: e.clientY};
    root.setPointerCapture?.(e.pointerId);
  });
  root.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragFinger?.id) return;
    look.drag(e.clientX - dragFinger.x, e.clientY - dragFinger.y);
    dragFinger.x = e.clientX;
    dragFinger.y = e.clientY;
  });
  const endDrag = (e) => {
    if (e.pointerId === dragFinger?.id) dragFinger = null;
  };
  root.addEventListener('pointerup', endDrag);
  root.addEventListener('pointercancel', endDrag);

  window.addEventListener(
    'keydown',
    (e) => {
      if (!active || state.isPaused) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Tab') return;
      const onBtn = e.target?.closest?.('#fishing button');
      if (onBtn && (e.key === 'Enter' || e.key === ' ')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.key === 'Escape') {
        pauseRide();
      } else if (e.code === 'Space' || e.code === 'Enter') {
        handleActionPress();
      } else {
        heldKeys.add(e.code);
      }
    },
    {capture: true}
  );
  window.addEventListener(
    'keyup',
    (e) => {
      if (!active) return;
      heldKeys.delete(e.code);
      if (e.code === 'Space' || e.code === 'Enter') {
        handleActionRelease();
      }
      if (!state.isPaused) e.stopImmediatePropagation();
    },
    {capture: true}
  );
  window.addEventListener('blur', () => heldKeys.clear());

  ui = {
    root,
    closeBtn,
    swapBtn,
    pause,
    spotEl,
    countEl,
    hintEl,
    catchEl,
    catchNameEl,
    catchSizeEl,
    catchNoteEl,
    meterEl,
    meterFillEl,
    actionBtn,
    hintTimer: 0,
  };
  return ui;
}

// --- RUNTIME STATE ---
let active = false;
let spotIdx = 0;
let spot = null;
let deckY = WATER_LEVEL;
let deckReady = false;
let fstate = null;
let ripples = null;
let ambientFish = null;
let ambientRippleTimer = 0;
let nibbleDip = 0;
let rodFlick = 0;
let lastPhase = '';

const _deckMatrix = new THREE.Matrix4();
const _deckPos = new THREE.Vector3();
const _deckQuat = new THREE.Quaternion();
const _deckEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _one = new THREE.Vector3(1, 1, 1);
const _tipWorld = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();
const _swellOut = {height: 0, slopeX: 0, slopeZ: 0};

const swellHeightAt = (x, z, time) =>
  waterSwell(x, z, time, 12, _swellOut).height;

function updateActionUI() {
  if (!ui || !fstate) return;
  const p = fstate.phase;
  ui.meterEl.hidden = p !== 'charging';
  if (p === 'charging') {
    ui.meterFillEl.style.width = `${Math.round(fstate.charge * 100)}%`;
  }
  ui.actionBtn.classList.toggle('bite', p === 'bite');
  if (p === 'idle' || p === 'caught') {
    ui.actionBtn.textContent = t('Cast line');
  } else if (p === 'charging') {
    ui.actionBtn.textContent = t('Release to cast');
  } else if (p === 'casting') {
    ui.actionBtn.textContent = t('Casting...');
  } else if (p === 'waiting') {
    ui.actionBtn.textContent = t('Pull in');
  } else if (p === 'bite') {
    ui.actionBtn.textContent = t('Reel in!');
  } else if (p === 'reeling') {
    ui.actionBtn.textContent = t('Reeling...');
  }
  ui.countEl.textContent = t('{count} caught', {count: fstate.caughtCount});
}

function showCatchCard(item) {
  if (!ui) return;
  if (!item) {
    ui.catchEl.hidden = true;
    return;
  }
  ui.catchNameEl.textContent = t(item.name);
  ui.catchSizeEl.textContent = `${item.sizeCm} cm`;
  ui.catchNoteEl.textContent = t(item.note);
  ui.catchEl.hidden = false;
}

function showCatchModel(item) {
  const p = ensureProps();
  if (p.catchMesh) {
    p.catchPivot.remove(p.catchMesh);
    p.catchMesh.geometry.dispose();
    p.catchMesh = null;
  }
  if (!item) {
    p.catchPivot.visible = false;
    return;
  }
  p.catchMesh = new THREE.Mesh(catchModel(item.shape, item.colors), boatMat);
  p.catchPivot.add(p.catchMesh);
  p.catchPivot.visible = true;
}

function castOriginWorld() {
  const eye = FISHING_EYE[spot.id];
  const sin = Math.sin(spot.yaw);
  const cos = Math.cos(spot.yaw);
  return {
    x: spot.x + sin * (eye.z + 8),
    z: spot.z + cos * (eye.z + 8),
  };
}

function handleActionPress() {
  if (!fstate || !spot) return;
  if (fstate.phase === 'idle' || fstate.phase === 'caught') {
    showCatchCard(null);
    showCatchModel(null);
    // Aim cast slightly with the player's current horizontal glance (clamped)
    fstate.castAimOffset = THREE.MathUtils.clamp(look.yaw, -0.45, 0.45);
    if (startCharge(fstate)) {
      uiImpactHaptic('LIGHT');
      updateActionUI();
    }
  } else if (fstate.phase === 'bite') {
    const res = pullLine(fstate);
    if (res === 'hooked') {
      uiImpactHaptic('MEDIUM');
      playFishingReel();
      spawnRipple(
        ripples,
        fstate.bobber.x,
        fstate.bobber.z,
        waterUniforms.uTime.value,
        1.25
      );
      throwUp(fstate.bobber.x, WATER_LEVEL + 0.3, fstate.bobber.z, 10, {
        color: SPRAY_COLOR,
        speed: 6,
        spread: 1.5,
        size: 0.7,
        life: 0.55,
      });
      updateActionUI();
    }
  } else if (fstate.phase === 'waiting') {
    const res = pullLine(fstate);
    if (res === 'retrieved') {
      uiImpactHaptic('LIGHT');
      playFishingPlop(0.4);
      spawnRipple(
        ripples,
        fstate.bobber.x,
        fstate.bobber.z,
        waterUniforms.uTime.value,
        0.55
      );
      updateActionUI();
    }
  }
}

function handleActionRelease() {
  if (!fstate || !spot) return;
  if (fstate.phase === 'charging') {
    const orig = castOriginWorld();
    if (releaseCast(fstate, orig.x, orig.z, spot.yaw, WATER_LEVEL)) {
      rodFlick = 1.0;
      playFishingCast(fstate.charge);
      uiImpactHaptic('LIGHT');
      updateActionUI();
    }
  }
}

function settleSpot(which) {
  const spots = getSpots();
  spotIdx = ((which % spots.length) + spots.length) % spots.length;
  spot = spots[spotIdx];
  deckReady = false;

  const prevCount = fstate ? fstate.caughtCount : 0;
  const prevBasket = fstate ? fstate.basket : [];
  fstate = createFishingState(
    spot.id,
    (ChillFlightLogic.WORLD_SEED || 1) + spotIdx * 97 + prevCount * 13
  );
  fstate.caughtCount = prevCount;
  fstate.basket = prevBasket;
  ripples = createRipples();
  ambientFish = createAmbientFish(AMBIENT_FISH_COUNT, fstate.rng);
  ambientRippleTimer = 1.6;
  nibbleDip = 0;
  rodFlick = 0;
  lastPhase = '';

  const p = ensureProps();
  p.root.visible = true;
  p.decks.pond.visible = spot.id === 'pond';
  p.decks.pier.visible = spot.id === 'pier';
  p.decks.boat.visible = spot.id === 'boat';
  p.bobberMesh.visible = false;
  p.lineMesh.visible = false;
  showCatchModel(null);

  // Configure single close-up-to-horizon water surface for this spot
  const w = ensureFishingWater();
  const calmByte = spot.id === 'pond' ? 230 : spot.id === 'pier' ? 110 : 30;
  bakeLocalDepthMap(spot.x, spot.z, calmByte, w.depthData, w.depthTex);
  w.uniforms.uSpotClarity.value =
    spot.id === 'pond' ? 0.92 : spot.id === 'pier' ? 0.68 : 0.25;
  w.uniforms.uWaveCalm.value =
    spot.id === 'pond' ? 0.92 : spot.id === 'pier' ? 0.48 : 0.08;
  w.uniforms.uSwellScale.value = SPOT_SWELL_SCALE[spot.id];
  w.mesh.position.set(spot.x, WATER_LEVEL, spot.z);
  w.mesh.visible = true;
  hideChunkWater();

  // Upload pier piling world positions for concentric piling rings
  if (spot.id === 'pier') {
    const sin = Math.sin(spot.yaw);
    const cos = Math.cos(spot.yaw);
    for (let i = 0; i < MAX_PILINGS; i++) {
      const [lx, lz] = PIER_PILINGS[i];
      w.pilingVecs[i].set(
        spot.x + lx * cos + lz * sin,
        spot.z - lx * sin + lz * cos
      );
    }
    w.uniforms.uPilingCount.value = MAX_PILINGS;
  } else {
    w.uniforms.uPilingCount.value = 0;
  }
  if (spot.id === 'boat') {
    w.uniforms.uBoatHull.value.set(spot.x, spot.z, 8.2, 3.4);
    w.uniforms.uBoatDir.value.set(Math.sin(spot.yaw), Math.cos(spot.yaw));
  } else {
    w.uniforms.uBoatHull.value.set(0, 0, 0, 0);
  }

  // Face gently down toward the water with a cozy framing
  look.face(0, -0.2);
  const u = ensureUI();
  u.spotEl.textContent = t(spot.name);
  showCatchCard(null);
  updateActionUI();

  log.info(`[Fishing] ${spot.name}: X = ${spot.x | 0}, Z = ${spot.z | 0}`);
}

function deckGroundMax(s, xs, zs) {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  let maxY = -Infinity;
  for (const lx of xs) {
    for (const lz of zs) {
      const wx = s.x + lx * cos + lz * sin;
      const wz = s.z - lx * sin + lz * cos;
      if (!isGroundDrawn(wx, wz)) return null;
      maxY = Math.max(maxY, drawnGroundHeight(wx, wz));
    }
  }
  return maxY;
}

const spotLandReady = () => {
  if (!active || !spot) return true;
  if (!isGroundDrawn(spot.x, spot.z)) return false;
  if (deckReady) return true;
  if (spot.id === 'boat') {
    deckY = WATER_LEVEL;
  } else if (spot.id === 'pier') {
    const bankY = deckGroundMax(spot, [-4.9, 0, 4.9], [-4.0, 0.0, 4.0]);
    if (bankY === null) return false;
    deckY = Math.max(WATER_LEVEL + 3.0, bankY + 2.4);
  } else {
    // Sample every corner of the Pond dock and lift clear of tall grass (~2.2 u)
    const bankY = deckGroundMax(spot, [-5.4, 0, 5.4], [-4.5, 2.5, 9.6]);
    if (bankY === null) return false;
    deckY = Math.max(WATER_LEVEL + 2.3, bankY + 2.4);
  }
  deckReady = true;
  return true;
};

// --- ENTRY / EXIT ---
export const fishingOpen = () => running && getSpots().length > 0;

export function fishingPlaces() {
  return getSpots().map((s) => ({
    name: t(s.name),
    go: () => goFishing(s.id),
  }));
}

export function goFishing(spotId = 'pond') {
  if (!fishingOpen() || !canRide(false)) return;
  const spots = getSpots();
  const idx = Math.max(
    0,
    spots.findIndex((s) => s.id === spotId)
  );
  offer.show(false);
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!canRide(false)) return;
    active = true;
    const u = ensureUI();
    getOn(
      {kind: 'fishing', camera: stepFishingFrame, stepOff: leaveFishing},
      leftFishing
    );
    settleSpot(idx);
    u.closeBtn.setAttribute('aria-label', t('Back to flying'));
    u.closeBtn.title = t('Back to flying');
    u.swapBtn.setAttribute('aria-label', t('Switch fishing spot'));
    u.swapBtn.title = t('Switch fishing spot');
    u.pause.name();
    u.root.hidden = false;
    heldKeys.clear();
    u.hintEl.textContent = t('Hold or tap to cast, drag to look around');
    u.hintEl.classList.add('show');
    clearTimeout(u.hintTimer);
    u.hintTimer = setTimeout(() => u.hintEl.classList.remove('show'), 4500);
  }, spotLandReady);
}

function leftFishing() {
  active = false;
  heldKeys.clear();
  restoreChunkWater();
  if (props) {
    props.root.visible = false;
    showCatchModel(null);
  }
  if (waterObj) {
    waterObj.mesh.visible = false;
  }
  if (ui) {
    ui.root.hidden = true;
    showCatchCard(null);
  }
  log.info('[Fishing] Back to flight');
}

function leaveFishing() {
  if (!active) return;
  behindCurtain(() => {
    if (!active) return;
    const cur = spot;
    getOff();
    const dx = Math.sin(cur.yaw);
    const dz = Math.cos(cur.yaw);
    let maxH = WATER_LEVEL;
    for (let d = 0; d <= 1200; d += 100) {
      maxH = Math.max(maxH, getElevation(cur.x + dx * d, cur.z + dz * d));
    }
    backToVehicle({
      x: cur.x,
      y: maxH + 110,
      z: cur.z,
      yaw: Math.atan2(-dx, -dz),
    });
  });
}

// --- PER-FRAME FISHING UPDATE ---
const keyDown = (...codes) => codes.some((c) => heldKeys.has(c));

function stepFishingFrame(delta) {
  if (!active || !spot || !fstate) return;
  hideChunkWater();
  const dt = Math.min(delta, 0.1);
  const wTime = waterUniforms.uTime.value;
  const isNight = terrainUniforms.uSunDirection.value.y < -0.04;

  // Update look camera (clamped horizontally so you stay oriented over the water)
  look.update(dt, keyDown);
  look.yaw = THREE.MathUtils.clamp(look.yaw, -1.35, 1.35);

  // Advance fishing state machine and react to discrete events
  const events = stepFishing(fstate, dt, isNight);
  for (const ev of events) {
    if (ev === 'landed') {
      playFishingPlop(0.8);
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 1.15);
      throwUp(fstate.bobber.x, WATER_LEVEL + 0.2, fstate.bobber.z, 6, {
        color: SPRAY_COLOR,
        speed: 4.5,
        spread: 1.0,
        size: 0.55,
        life: 0.45,
      });
    } else if (ev === 'nibble') {
      nibbleDip = 0.7;
      playFishingPlop(0.45);
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.75);
      uiImpactHaptic('LIGHT');
    } else if (ev === 'bite') {
      nibbleDip = 1.4;
      playFishingBite();
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 1.45);
      throwUp(fstate.bobber.x, WATER_LEVEL + 0.25, fstate.bobber.z, 9, {
        color: SPRAY_COLOR,
        speed: 5.5,
        spread: 1.3,
        size: 0.65,
        life: 0.5,
      });
      notificationHaptic('SUCCESS');
    } else if (ev === 'swam_away') {
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.6);
    } else if (ev === 'caught') {
      playFishingCatch();
      notificationHaptic('SUCCESS');
      showCatchCard(fstate.lastCatch);
      showCatchModel(fstate.lastCatch);
    } else if (ev === 'cleared') {
      showCatchCard(null);
      showCatchModel(null);
    }
  }
  if (fstate.phase !== lastPhase || fstate.phase === 'charging') {
    lastPhase = fstate.phase;
    updateActionUI();
  }

  // Gentle periodic ambient water rings so the pond/bay always feels alive
  ambientRippleTimer -= dt;
  if (ambientRippleTimer <= 0) {
    ambientRippleTimer = 2.4 + fstate.rng() * 2.8;
    const dist = 16 + fstate.rng() * 44;
    const offYaw = spot.yaw + (fstate.rng() - 0.5) * 1.1;
    spawnRipple(
      ripples,
      spot.x + Math.sin(offYaw) * dist,
      spot.z + Math.cos(offYaw) * dist,
      wTime,
      0.55
    );
  }
  // Trailing wake ripples while reeling in
  if (
    fstate.phase === 'reeling' &&
    Math.floor(fstate.phaseTime * 6) !== Math.floor((fstate.phaseTime - dt) * 6)
  ) {
    spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.65);
  }
  // Extra pulsing ring during an active bite
  if (
    fstate.phase === 'bite' &&
    Math.floor(fstate.phaseTime * 2.5) !==
      Math.floor((fstate.phaseTime - dt) * 2.5)
  ) {
    spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.95);
  }

  // Push ripple ring buffer to the local close-up water shader
  if (waterObj) {
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const it = ripples.items[i];
      waterObj.rippleVecs[i].set(it.x, it.z, it.start, it.amp);
    }
  }

  // Position the spot's deck or buoyant fishing boat
  const p = ensureProps();
  let pitch = 0;
  let roll = 0;
  let curY = deckY;
  if (spot.id === 'boat') {
    const buoy = boatBuoyancy(
      spot.x,
      spot.z,
      spot.yaw,
      wTime,
      7.2,
      3.0,
      swellHeightAt
    );
    curY = WATER_LEVEL + buoy.y * SPOT_SWELL_SCALE.boat;
    pitch = buoy.pitch * SPOT_SWELL_SCALE.boat * 0.78;
    roll = buoy.roll * SPOT_SWELL_SCALE.boat * 0.78;
  }
  _deckEuler.set(pitch, spot.yaw, roll);
  _deckQuat.setFromEuler(_deckEuler);
  _deckMatrix.compose(_deckPos.set(spot.x, curY, spot.z), _deckQuat, _one);

  const deckMesh = p.decks[spot.id];
  deckMesh.position.set(spot.x, curY, spot.z);
  deckMesh.quaternion.copy(_deckQuat);

  // Camera sits naturally in the angler's seat
  const eye = FISHING_EYE[spot.id];
  const breath = state.isVRPresenting ? 0 : Math.sin(fstate.time * 1.35) * 0.03;
  lookFrom(_deckMatrix, eye.x, eye.y + breath, eye.z, look);
  setFov(tall() ? FOV.TALL : FOV.WIDE);

  // Pose the first-person fishing rod in the lower-right foreground (-X in +Z view)
  nibbleDip = Math.max(0, nibbleDip - dt * 3.0);
  rodFlick = Math.max(0, rodFlick - dt * 2.6);
  let rodPitch;
  let rodYaw = look.yaw * 0.35 + 0.14;
  if (fstate.phase === 'charging') {
    rodPitch = 0.15 + fstate.charge * 0.42;
  } else if (fstate.phase === 'casting') {
    const u = Math.min(1, fstate.phaseTime / CAST_FLIGHT_TIME);
    rodPitch = 0.52 - u * 0.78;
  } else if (fstate.phase === 'bite') {
    rodPitch = -0.32 - Math.abs(Math.sin(fstate.time * 14)) * 0.12;
  } else if (fstate.phase === 'reeling') {
    rodPitch = 0.12 + Math.sin(fstate.time * 10) * 0.05;
  } else if (fstate.phase === 'caught') {
    rodPitch = 0.22;
  } else {
    rodPitch =
      -0.16 -
      nibbleDip * 0.1 -
      rodFlick * 0.08 +
      Math.sin(fstate.time * 1.35) * 0.015;
  }
  _tmpVec.set(eye.x - 1.75, eye.y - 1.9 + breath * 0.6, eye.z + 1.45);
  _tmpVec.applyMatrix4(_deckMatrix);
  p.rodPivot.position.copy(_tmpVec);
  p.rodPivot.quaternion.copy(_deckQuat);
  p.rodPivot.rotateY(rodYaw);
  p.rodPivot.rotateX(-rodPitch);
  p.rodPivot.updateMatrixWorld();

  // Compute world-space rod tip for the fishing line
  _tipWorld.copy(ROD_TIP_LOCAL).applyMatrix4(p.rodPivot.matrixWorld);

  // Update cork bobber and fishing line
  const showBobber =
    fstate.phase === 'casting' ||
    fstate.phase === 'waiting' ||
    fstate.phase === 'bite' ||
    fstate.phase === 'reeling';
  p.bobberMesh.visible = showBobber;
  p.lineMesh.visible = showBobber;

  if (showBobber) {
    const bx = fstate.bobber.x;
    const bz = fstate.bobber.z;
    const waveY =
      WATER_LEVEL +
      waterSwell(bx, bz, wTime, spot.waterDepth || 4, _swellOut).height *
        SPOT_SWELL_SCALE[spot.id];
    let by = waveY;
    if (fstate.phase === 'casting') {
      const u = Math.min(1, fstate.phaseTime / CAST_FLIGHT_TIME);
      const startY = _tipWorld.y;
      by = startY + (waveY - startY) * u + Math.sin(u * Math.PI) * 9.5;
    } else if (fstate.phase === 'bite') {
      by = waveY - 0.55 - Math.abs(Math.sin(fstate.time * 11)) * 0.35;
    } else if (fstate.phase === 'waiting') {
      by = waveY + Math.sin(fstate.time * 2.8) * 0.08 - nibbleDip * 0.38;
    } else if (fstate.phase === 'reeling') {
      const u = Math.min(1, fstate.phaseTime / REEL_TIME);
      by = waveY + Math.sin(u * Math.PI) * 0.6;
    }
    fstate.bobber.y = by;
    p.bobberMesh.position.set(bx, by, bz);
    p.bobberMesh.rotation.z = Math.sin(fstate.time * 2.2) * 0.14;

    // Update curved catenary fishing line between rod tip and bobber
    const lp = p.linePos;
    const sag =
      fstate.phase === 'reeling' || fstate.phase === 'bite' ? 0.4 : 2.1;
    for (let i = 0; i <= LINE_SEGS; i++) {
      const u = i / LINE_SEGS;
      const o = i * 3;
      lp[o] = _tipWorld.x + (bx - _tipWorld.x) * u;
      lp[o + 1] =
        _tipWorld.y +
        (by + 0.55 - _tipWorld.y) * u -
        Math.sin(u * Math.PI) * sag;
      lp[o + 2] = _tipWorld.z + (bz - _tipWorld.z) * u;
    }
    p.lineMesh.geometry.attributes.position.needsUpdate = true;
  }

  // Celebratory 3D catch showcase gently bobbing and turning in front of angler
  if (p.catchPivot.visible && fstate.phase === 'caught') {
    const pop = Math.min(1, fstate.phaseTime / 0.35);
    const ease = 1 - (1 - pop) * (1 - pop);
    _tmpVec.set(
      eye.x,
      eye.y - 0.6 + ease * 0.4 + Math.sin(fstate.time * 3.2) * 0.12,
      eye.z + 7.2
    );
    _tmpVec.applyMatrix4(_deckMatrix);
    p.catchPivot.position.copy(_tmpVec);
    p.catchPivot.rotation.set(0.12, spot.yaw + fstate.time * 1.4, 0);
    p.catchPivot.scale.setScalar(0.85 * ease);
  }

  // Ambient underwater fish silhouettes swimming beneath the translucent water
  const showFish = spot.id !== 'boat';
  const aheadX = Math.sin(spot.yaw);
  const aheadZ = Math.cos(spot.yaw);
  if (showFish) {
    stepAmbientFish(
      ambientFish,
      dt,
      spot.x,
      spot.z,
      aheadX,
      aheadZ,
      fstate.phase === 'waiting' || fstate.phase === 'bite'
        ? {
            active: true,
            x: fstate.bobber.x,
            z: fstate.bobber.z,
            biting: fstate.phase === 'bite',
          }
        : null
    );
  }
  for (let i = 0; i < p.fishShadows.length; i++) {
    const m = p.fishShadows[i];
    if (!showFish) {
      m.visible = false;
      continue;
    }
    const f = ambientFish[i];
    const groundY = getElevation(f.x, f.z);
    const depth = WATER_LEVEL - groundY;
    if (depth < 0.8) {
      m.visible = false;
      continue;
    }
    m.visible = true;
    const swimY = Math.max(
      groundY + 0.35,
      WATER_LEVEL - Math.min(f.depth, depth * 0.55)
    );
    m.position.set(f.x, swimY, f.z);
    m.rotation.set(0, f.heading + Math.sin(f.wiggle) * 0.09, 0);
    m.scale.setScalar(f.size);
  }

  bringVehicle(spot.x, curY, spot.z, spot.yaw + Math.PI);
}

// --- IN-FLIGHT PROXIMITY OFFER & START LINK ---
const offer = offerButton(() => {
  if (nearestSpot) goFishing(nearestSpot.id);
});
let nearestSpot = null;
let startedFromLink = false;
// Wait a few seconds into flight before scanning for proximity offers so
// startup frames and other ride start links never pay spot-search overhead.
let probeTimer = startSpotId ? 0 : 6.0;

/** Called once per frame while flying (game-loop.js). */
export function updateFishing(delta) {
  if (!running || active) return;
  if (offer.near && !canRide(false)) offer.show(false);
  probeTimer -= delta;
  if (probeTimer > 0) return;
  probeTimer = 0.25;

  const can = canRide(false) && !isFading();
  if (startSpotId && can && !startedFromLink) {
    startedFromLink = true;
    goFishing(startSpotId);
    return;
  }

  const spots = getSpots();
  if (!spots.length) {
    offer.show(false);
    return;
  }
  const {x, z} = planeGroup.position;
  let best = null;
  let bestDist = Infinity;
  for (const s of spots) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  nearestSpot = best;
  offer.show(
    can && bestDist < (offer.near ? FORGET : OFFER),
    t('Go fishing'),
    bestDist
  );
}

export const isFishing = () => active;
export const __fishing = {
  spots: () => getSpots(),
  state: () => fstate,
  cast: () => {
    handleActionPress();
    handleActionRelease();
  },
};
