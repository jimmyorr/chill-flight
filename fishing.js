// --- FISHING ---
// Three relaxing fishing spots per world seed (Pond, Pier, Fishing boat),
// accessible from Activities or by flying close to a spot (?fishing=1/2/3 or
// ?fishing=pond/pier/boat starts there; ?fishing=0 disables it).
// While stationary, replaces chunk water with a single anti-aliased water
// surface featuring a 128x128 baked depth/shoreline field, calm Dawn Tarn
// reflections, warm dusk/night lantern sheen, analytic expanding ripples,
// pier piling contact rings, underwater fish silhouettes, a companion dog,
// dynamically flexing bamboo rod, Cast n Chill-inspired push-and-pull reeling,
// unhurried user-dismissed catch showcase, session Catch log, and Chill mode.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {camera, renderer} from './sky.js';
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
import {precipitation} from './weather-manager.js';
import {hooks} from './hooks.js';
import {IMPERIAL, t} from './i18n.js';
import {log} from './logger.js';
import {notificationHaptic, uiImpactHaptic} from './haptics.js';
import {
  playFishingBite,
  playFishingCast,
  playFishingCatch,
  playFishingDogHappy,
  playFishingDrag,
  playFishingPlop,
  playFishingReel,
  playFishingReelTick,
  playFishingRelease,
} from './sfx-events.js';
import {throwUp} from './particles.js';
import {alphaTexture} from './road-traffic.js';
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
import {createDog, createDogMind} from './fishing-dog.js';
import {lookAbout, tall} from './seat-view.js';
import {
  CATCH_DISPLAY_TIME,
  FISHING_CATCHES,
  LANDING_LEAP_TIME,
  LIFT_TIME,
  MAX_RIPPLES,
  RIPPLE_DURATION,
  boatBuoyancy,
  castDistanceFor,
  createAmbientFish,
  createFishingState,
  createRipples,
  dismissCatch,
  findFishingSpots,
  findNearSwirl,
  maxWaterCastDist,
  pullLine,
  releaseCast,
  setActionHeld,
  spawnRipple,
  spotCastMax,
  startCharge,
  stepAmbientFish,
  stepFishing,
  stepSwirls,
  bitesNow,
  kindsFound,
  LEGENDS,
  legendOf,
  outNow,
  readJournal,
} from './fishing-logic.js';
import {
  FISHING_DOG_SEAT,
  FISHING_EYE,
  FISHING_LANTERN_LOCAL,
  PIER_PILINGS,
  bobberModel,
  catchModel,
  deformCatchGeometry,
  deformRodGeometry,
  fishShadowModel,
  fishingBoatModel,
  fishingPierModel,
  fishingPondDeckModel,
  fishingRodModel,
  lanternGlowBulbModel,
  pondShoreDecorGeometry,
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
const FIREFLY_COUNT = 14;
const SPRAY_COLOR = new THREE.Color(0xeef7fc);
const HEART_COLOR = 0xff6f86;
// Hearts over a petted dog: three a pet, with room for a second pet
const HEARTS = {POOL: 6, EACH: 3, APART: 0.28, LIFE: 1.7, RISE: 1.5};
const LINE_CALM_COLOR = new THREE.Color(0xeef5fa);
const LINE_TENSE_COLOR = new THREE.Color(0xffd97d);
const RING_CREAM_COLOR = new THREE.Color(0xfff4d4);
const RING_GOLD_COLOR = new THREE.Color(0xffd97d);
const FLAT_CURIO_SHAPES = new Set(['compass', 'starfish', 'turtle']);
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

// Cached scenic spots for the active world seed & in-session Catch log
let cachedSeed = null;
let cachedSpots = [];
const JOURNAL_KEY = 'chill_flight_fishing';
// Every kind you've caught, on this device: {id: {count, bestCm, keptCount}}
const journal = savedJournal();
function savedJournal() {
  try {
    return readJournal(JSON.parse(localStorage.getItem(JOURNAL_KEY)));
  } catch {
    return {}; // (nothing kept, or storage unavailable)
  }
}
function keepJournal() {
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(journal));
  } catch {
    // (storage unavailable)
  }
}
// (and the big one that's about today)
const todaysLegend = () => legendOf(ChillFlightLogic.WORLD_SEED || 1);
const conditions = () => ({
  ...outNow(terrainUniforms.uSunDirection.value.y, precipitation.rain),
  legend: todaysLegend(),
});
let sessionCaughtCount = 0;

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

// Found on the loading screen: the search takes long enough on a phone to
// stall a frame in flight
if (running) hooks.warmUps.push(async () => void getSpots());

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
      uRippleCount: {value: 0},
      uPilings: {value: pilingVecs},
      uPilingCount: {value: 0},
      uSpotClarity: {value: 0.7},
      uWaveCalm: {value: 0.5},
      uSwellScale: {value: SPOT_SWELL_SCALE.pond},
      uBoatHull: {value: new THREE.Vector4(0, 0, 0, 0)},
      uBoatDir: {value: new THREE.Vector2(0, 1)},
      uLanternPos: {value: new THREE.Vector3(0, WATER_LEVEL + 5, 0)},
      uLanternGlow: {value: 0},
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
    uniform int uRippleCount;
    varying vec3 vWorldPos;
    varying vec3 vSmoothNormal;
    varying vec2 vLocalUV;
    varying vec2 vLocalXZ;
    varying float vRadial;
    varying float vDistanceXZ;
    varying float vFogDepth;
    varying float vCloudShade;
    #ifdef USE_FOG
      varying float vMist;
      varying vec3 vMistColor;
    #endif
    ${WATER_SWELL_GLSL}
    ${SKY_TABLE_GLSL}
    ${FOG_SKY_VERTEX_GLSL}
    ${CLOUD_SHADOW_GLSL}
    ${GROUND_FOG_GLSL}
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
      if (uRippleCount > 0 && vRadial < uLocalRadius) {
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
          if (i >= uRippleCount) break;
          vec4 rp = uRipples[i];
          float age = uTime - rp.z;
          float dist = length(wp.xz - rp.xy);
          float front = age * 7.2;
          float rd = (dist - front) * 0.42;
          float band = exp(-(rd * rd));
          float fade = (1.0 - age / ${RIPPLE_DURATION.toFixed(1)});
          rippleY += sin((dist - front) * 2.15) * band * fade * fade * rp.w * 0.22;
        }
        rippleY *= (1.0 - outsideLocal);
      }

      wp.y += swellN.x + rippleY;
      vWorldPos = wp;
      vSmoothNormal = normalize(vec3(-swellN.y, 1.0, -swellN.z));
      vCloudShade = cloudShadowAt(wp);
      vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
      vFogDepth = -mvPosition.z;
      #ifdef USE_FOG
        fogSkyVertex(wp);
        vMist = groundFogAlong(cameraPosition, wp);
        vMistColor = groundFogColor(vFogSky, cameraPosition, wp);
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
    uniform int uRippleCount;
    uniform vec2 uPilings[${MAX_PILINGS}];
    uniform float uPilingCount;
    uniform float uSpotClarity;
    uniform float uWaveCalm;
    uniform vec4 uBoatHull;
    uniform vec2 uBoatDir;
    uniform vec3 uLanternPos;
    uniform float uLanternGlow;
    #ifdef USE_FOG
      uniform vec3 fogColor;
      #ifdef FOG_EXP2
        uniform float fogDensity;
      #else
        uniform float fogNear;
        uniform float fogFar;
      #endif
      varying float vMist;
      varying vec3 vMistColor;
    #endif
    varying vec3 vWorldPos;
    varying vec3 vSmoothNormal;
    varying vec2 vLocalUV;
    varying vec2 vLocalXZ;
    varying float vRadial;
    varying float vDistanceXZ;
    varying float vFogDepth;
    varying float vCloudShade;
    ${HAZE_SUN_GLSL}
    ${SKY_TABLE_GLSL}
    ${FAR_SEA_GLSL}
    ${FOG_SKY_FRAGMENT_GLSL}
    ${CLOUD_GLSL}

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
        if (ell > 0.96 && ell < 1.32) {
          hullFoam = (1.0 - smoothstep(0.98, 1.26, ell)) * 0.42 * rippleAA;
        }
      }

      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float nearPatch = 1.0 - outsideLocal;
      float dayLit = max(smoothstep(-0.14, 0.14, uSunDirection.y), 0.18 + uMoonBright * 0.36);

      // Gentle precision-safe local ripples (whisper-calm on Dawn Tarn ponds)
      vec2 slope = vec2(0.0);
      if (nearRippleFade > 0.002) {
        float t = wt * 1.35;
        float calmScale = mix(1.0, 0.18, uWaveCalm);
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

      // Interactive bobber, cast, swirl, nibble, and fight wake rings
      float ringSparkle = 0.0;
      if (uRippleCount > 0 && vRadial < uLocalRadius && rippleAA > 0.02) {
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
          if (i >= uRippleCount) break;
          vec4 rp = uRipples[i];
          float age = uTime - rp.z;
          vec2 toP = wp - rp.xy;
          float d = length(toP);
          float front = age * 7.2;
          float delta = d - front;
          float env = exp(-delta * delta * 0.16) * (1.0 - age / ${RIPPLE_DURATION.toFixed(1)});
          if (env > 0.004) {
            vec2 dir = toP / max(d, 0.05);
            float wave = cos(delta * 2.15) * env * env * rp.w * rippleAA;
            slope += dir * (wave * 0.42);
            ringSparkle += max(0.0, sin(delta * 2.15)) * env * env * rp.w * rippleAA;
          }
        }
      }

      // Concentric contact rings hugging wooden pier pilings
      float pilingFoam = hullFoam;
      if (uPilingCount > 0.5 && vRadial < 28.0) {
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
      float cloudShade = vCloudShade;

      // Translucent shallow turquoise -> rich marine/tarn blue-teal
      float deep = smoothstep(1.8, 10.5, depth);
      vec3 shallowCol = mix(vec3(0.18, 0.64, 0.68), vec3(0.16, 0.48, 0.46), uWaveCalm) * dayLit;
      vec3 deepCol = mix(vec3(0.05, 0.25, 0.49), vec3(0.05, 0.23, 0.31), uWaveCalm) * dayLit;
      vec3 body = mix(shallowCol, deepCol, deep);

      // Subtle animated underwater caustics in clear daytime shallows (Pond & Pier)
      if (uSpotClarity > 0.05 && depth < 7.5 && nearPatch > 0.01 && rippleAA > 0.05) {
        vec2 cUV = lp * 0.24;
        float c1 = sin(cUV.x * 1.3 + wt * 1.1 + sin(cUV.y * 1.1 - wt * 0.7) * 1.4);
        float c2 = sin(cUV.y * 1.5 - wt * 0.9 + sin(cUV.x * 1.2 + wt * 0.8) * 1.3);
        float caust = pow(clamp(0.5 + 0.5 * c1 * c2, 0.0, 1.0), 4.0);
        float caustMask = (1.0 - smoothstep(1.2, 6.8, depth)) * smoothstep(0.1, 0.7, depth)
                        * uSpotClarity * nearPatch * rippleAA * cloudShade * smoothstep(0.02, 0.25, uSunDirection.y);
        body += vec3(0.24, 0.46, 0.42) * caust * caustMask * 0.54;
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
      float cosTheta = clamp(dot(viewDir, nF), 0.05, 1.0);
      float skyFresnel = 0.04 + 0.96 * pow(1.0 - cosTheta, 5.0);
      vec3 reflected = skyFromTable(reflDir, uSunDirection);
      if (uShowClouds && uCloudDensity > 0.02 && skyFresnel > 0.12 && vDistanceXZ < uRenderRadius * 0.95) {
        vec4 reflClouds = cloudsAlong(vWorldPos, reflDir, uCloudHeight, uCloudDensity, uSkyTime,
                                      uSunDirection, uTopColor, uBottomColor);
        reflected = mix(reflected, reflClouds.rgb, reflClouds.a);
      }

      // View-aligned planar reflection lookup (glassier on calm Dawn Tarn ponds)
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
          float bendScale = 0.14 * (1.0 - uWaveCalm * 0.72);
          vec2 bend = (side * tSide + fw * tView) * bendScale * edgeTaper * smoothstep(0.2, 2.5, depth);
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

      float reflCeil = mix(0.88, 0.94, uWaveCalm);
      float reflMix = max(skyFresnel * 0.85, planarStrength * (mix(0.06, 0.14, uWaveCalm) + 0.86 * pow(1.0 - cosTheta, 2.4)));
      vec3 col = mix(body, reflected, clamp(reflMix, 0.0, reflCeil));
      col *= mix(1.0, cloudShade, 0.32);

      // Sun / moon glitter on ripples & rings (softened at grazing footprints)
      vec3 halfVec = normalize(uSpecularDir + viewDir);
      float spec = pow(max(dot(n, halfVec), 0.0), 320.0) * 1.45 * mix(0.35, 1.0, rippleAA)
                 + pow(max(dot(n, halfVec), 0.0), 48.0) * 0.16;
      float lowSun = (1.0 - smoothstep(0.04, 0.35, uSpecularDir.y)) * uGlitterWarm;
      vec3 glitterTint = mix(vec3(0.86, 0.93, 1.0), mix(vec3(1.0), vec3(1.0, 0.72, 0.36), lowSun), uGlitterWarm);
      col += uSunColor * glitterTint * min(spec, 2.0) * cloudShade * cloudShade;

      // Crisp bright crest lift on bobber/fish/swirl ripple rings
      vec3 foamLight = vec3(0.88, 0.94, 0.98) * dayLit;
      col = mix(col, foamLight, clamp(ringSparkle * 0.56, 0.0, 0.65));

      // Shoreline foam: quiet wet bank on calm Dawn Tarn ponds (zero harsh surf),
      // full oblique surf wash on coastal pier; zero outside local depth map.
      float shoreFoam = 0.0;
      if (outsideLocal < 0.95 && shoreDist < 24.0) {
        float pondCalm = smoothstep(0.35, 0.92, uWaveCalm);
        float along = dot(lp, vec2(0.045, 0.061));
        float waveSet = 0.65 + 0.35 * sin(wt * 0.35 + along * 0.7);
        float phase = wt * 1.35 + shoreDist * 0.38 + along + sin(lp.x * 0.08 - lp.y * 0.09) * 0.8;
        float crest = smoothstep(0.32, 0.82, 0.5 + 0.5 * sin(phase)) * waveSet;
        float edge = 1.0 - smoothstep(0.8, mix(4.2, 2.0, pondCalm), shoreDist);
        float reach = 1.0 - smoothstep(6.0, mix(22.0, 7.5, pondCalm), shoreDist);
        float surfStrength = mix(1.0, 0.04, pondCalm) * (1.0 - outsideLocal);
        shoreFoam = max(edge * mix(0.82, 0.03, pondCalm), crest * reach * 0.76 * surfStrength);
      }
      float totalFoam = clamp(max(shoreFoam, pilingFoam), 0.0, 0.92);
      col = mix(col, foamLight, totalFoam);

      // Warm golden analytic lantern pool & subtle wave shimmer at dusk/night
      if (uLanternGlow > 0.01 && vRadial < 44.0) {
        float lDist = length(wp - uLanternPos.xz);
        if (lDist < 36.0) {
          float waveMod = 0.86 + 0.14 * clamp((slope.x + slope.y) * 12.0, -1.0, 1.0);
          float lCore = exp(-lDist * 0.22) * 0.42;
          float lPool = exp(-lDist * 0.095) * 0.16 * waveMod;
          float lFade = 1.0 - smoothstep(22.0, 36.0, lDist);
          col += vec3(1.0, 0.74, 0.36) * (lCore + lPool) * lFade * uLanternGlow * (1.0 - totalFoam * 0.5);
        }
      }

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
        col = mix(col, vMistColor, vMist);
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

// --- SOFT RADIAL GLOW TEXTURE ---
// Built directly as a DataTexture (not a 2D canvas gradient): Safari dithers
// premultiplied canvas gradients and turns faint edge texels into vivid
// off-color polka dots when un-premultiplied for WebGL (see road-traffic.js).
function makeFireflyTexture() {
  return alphaTexture(64, 64, (x, y) => {
    const d = Math.max(0, 1 - Math.hypot(x - 32, y - 32) / 30);
    return d * d;
  });
}

// Leaves the art style's outline-mask alpha channel untouched (matching
// ski-lights.js and lanterns.js) so translucent glows/overlays never cause
// painted-style green outline speckles over water when ART_POST is active.
function preservePostAlpha(mat, additive = false) {
  if (!ART_POST) return mat;
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = THREE.SrcAlphaFactor;
  mat.blendDst = additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneFactor;
  return mat;
}

function emitSplash(
  x,
  y,
  z,
  count,
  {color = SPRAY_COLOR, size = 0.45, speed = 10} = {}
) {
  throwUp(x, y, z, color, count, size, speed, 0, 0, true);
}

/** A flat heart about one unit across, facing +z. */
function heartGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.bezierCurveTo(-0.2, -0.28, -0.52, -0.08, -0.52, 0.2);
  s.bezierCurveTo(-0.52, 0.52, -0.12, 0.56, 0, 0.26);
  s.bezierCurveTo(0.12, 0.56, 0.52, 0.52, 0.52, 0.2);
  s.bezierCurveTo(0.52, -0.08, 0.2, -0.28, 0, -0.5);
  return new THREE.ShapeGeometry(s, 8);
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

  // Separate top-level group skipped by water-reflection.js so the fishing
  // line, cast ring, showcase fish, and hand-held rod never cast ghostly
  // reflections onto the mirror-calm water while docks and dog still reflect.
  const overlayRoot = new THREE.Group();
  overlayRoot.name = 'fishing-overlay';
  overlayRoot.visible = false;
  overlayRoot.userData.skipWaterReflection = true;
  scene.add(overlayRoot);

  const pondDeck = new THREE.Mesh(fishingPondDeckModel(), boatMat);
  const pierDeck = new THREE.Mesh(fishingPierModel(), boatMat);
  const boatHull = new THREE.Mesh(fishingBoatModel(), boatMat);
  pondDeck.visible = false;
  pierDeck.visible = false;
  boatHull.visible = false;
  root.add(pondDeck, pierDeck, boatHull);

  // Warm dusk/night self-lit lantern bulb + soft golden halo sprite
  const glowTex = makeFireflyTexture();
  const lanternBulbMat = preservePostAlpha(
    new THREE.MeshBasicMaterial({
      color: 0xffebb0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
    false
  );
  const lanternBulb = new THREE.Mesh(lanternGlowBulbModel(), lanternBulbMat);
  lanternBulb.visible = false;
  root.add(lanternBulb);

  const lanternHaloMat = preservePostAlpha(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffc864,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    true
  );
  const lanternHalo = new THREE.Sprite(lanternHaloMat);
  lanternHalo.scale.set(2.4, 2.4, 1);
  lanternHalo.visible = false;
  lanternHalo.renderOrder = 2;
  root.add(lanternHalo);

  // Vibrant catch showcase material: crisp 3-point studio key/fill/rim lighting
  // with fog disabled so low-poly facets pop clearly even in dusk rain.
  const catchMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
    fog: false,
  });
  catchMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      vec3 cN = normalize(normal);
      float cKey = max(dot(cN, normalize(vec3(0.45, 0.72, 0.55))), 0.0);
      float cFill = max(dot(cN, normalize(vec3(-0.6, -0.25, 0.45))), 0.0);
      float cRim = pow(max(0.0, 1.0 - abs(cN.z)), 3.0) * 0.16;
      totalEmissiveRadiance += diffuseColor.rgb * (0.16 + cKey * 0.48 + cFill * 0.14) + vec3(1.0, 0.95, 0.85) * cRim;`
    );
  };

  // Companion dog
  const dog = createDog(boatMat);
  root.add(dog.mesh);

  // Hand-held dynamically flexing fishing rod
  const rodPivot = new THREE.Group();
  const rodGeo = fishingRodModel();
  const rodMesh = new THREE.Mesh(rodGeo, boatMat);
  rodPivot.add(rodMesh);
  overlayRoot.add(rodPivot);

  // Diegetic cast target ring gliding over the water while charging
  const castRingGeo = new THREE.RingGeometry(1.05, 1.55, 28);
  castRingGeo.rotateX(-Math.PI / 2);
  const castRingMat = preservePostAlpha(
    new THREE.MeshBasicMaterial({
      color: RING_CREAM_COLOR.clone(),
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
    }),
    false
  );
  const castRing = new THREE.Mesh(castRingGeo, castRingMat);
  castRing.visible = false;
  castRing.renderOrder = 1;
  overlayRoot.add(castRing);

  // Floating bobber
  const bobberMesh = new THREE.Mesh(bobberModel(), boatMat);
  bobberMesh.visible = false;
  overlayRoot.add(bobberMesh);

  // Curved fishing line connecting rod tip to bobber (shifts warm under tension)
  const linePos = new Float32Array((LINE_SEGS + 1) * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const lineMat = preservePostAlpha(
    new THREE.LineBasicMaterial({
      color: LINE_CALM_COLOR.clone(),
      transparent: true,
      opacity: 0.82,
    }),
    false
  );
  const lineMesh = new THREE.Line(lineGeo, lineMat);
  lineMesh.frustumCulled = false;
  lineMesh.visible = false;
  overlayRoot.add(lineMesh);

  // Celebratory 3D catch showcase holder + subtle warm glow sprite behind it
  const catchPivot = new THREE.Group();
  catchPivot.visible = false;
  overlayRoot.add(catchPivot);

  const catchHaloMat = preservePostAlpha(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xfff0cc,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    true
  );
  const catchHalo = new THREE.Sprite(catchHaloMat);
  catchHalo.scale.set(3.0, 3.0, 1);
  catchHalo.visible = false;
  catchHalo.renderOrder = 0;
  overlayRoot.add(catchHalo);

  // Little hearts that float up when you pet the dog
  const heartGeo = heartGeometry();
  const hearts = [];
  for (let i = 0; i < HEARTS.POOL; i++) {
    const mesh = new THREE.Mesh(
      heartGeo,
      preservePostAlpha(
        new THREE.MeshBasicMaterial({
          color: HEART_COLOR,
          transparent: true,
          side: THREE.DoubleSide,
          forceSinglePass: true,
          depthWrite: false,
          fog: false,
        }),
        false
      )
    );
    mesh.visible = false;
    mesh.renderOrder = 3;
    overlayRoot.add(mesh);
    hearts.push({mesh, age: Infinity, side: 0, from: new THREE.Vector3()});
  }

  // Ambient underwater fish silhouettes swimming below the water surface
  const shadowGeo = fishShadowModel();
  const shadowMat = preservePostAlpha(
    new THREE.MeshBasicMaterial({
      color: 0x0c2433,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
    }),
    false
  );
  const fishShadows = [];
  for (let i = 0; i < AMBIENT_FISH_COUNT; i++) {
    const m = new THREE.Mesh(shadowGeo, shadowMat);
    m.renderOrder = -1;
    m.visible = false;
    overlayRoot.add(m);
    fishShadows.push(m);
  }

  // Dusk/night fireflies drifting peacefully near the Pond/Pier shore
  const ffPos = new Float32Array(FIREFLY_COUNT * 3);
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  const ffMat = preservePostAlpha(
    new THREE.PointsMaterial({
      size: 1.35,
      color: 0xffe88a,
      map: glowTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    }),
    true
  );
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.visible = false;
  fireflies.renderOrder = 2;
  fireflies.frustumCulled = false;
  overlayRoot.add(fireflies);

  // Spawn fireflies at least 11..36 u ahead of castOrigin (~19..44 u ahead of
  // camera eye) so motes stay delicate and never balloon near the foreground rod.
  const fireflySeeds = Array.from({length: FIREFLY_COUNT}, (_, i) => ({
    angle: ((i + 0.5) / FIREFLY_COUNT - 0.5) * 1.4,
    dist: 11 + (i % 5) * 6.2,
    yOff: 1.5 + (i % 4) * 1.15,
    phase: i * 1.73,
    speed: 0.45 + (i % 3) * 0.22,
  }));

  props = {
    root,
    overlayRoot,
    decks: {pond: pondDeck, pier: pierDeck, boat: boatHull},
    shoreDecor: null,
    lanternBulb,
    lanternBulbMat,
    lanternHalo,
    lanternHaloMat,
    hearts,
    catchMat,
    catchHalo,
    catchHaloMat,
    dog,
    rodPivot,
    rodGeo,
    rodMesh,
    castRing,
    castRingMat,
    bobberMesh,
    lineMesh,
    lineMat,
    linePos,
    catchPivot,
    catchMesh: null,
    catchMeshKey: '',
    fishShadows,
    fireflies,
    ffPos,
    ffMat,
    fireflySeeds,
  };
  compileProps();
  return props;
}

// What only shows later (the cast's ring, a catch) gets its shaders now,
// behind the curtain, not at the first cast and the first catch
function compileProps() {
  const {catchPivot, catchMat, overlayRoot} = props;
  const [sample] = FISHING_CATCHES;
  const mesh = new THREE.Mesh(
    catchModel(sample.shape, sample.colors),
    catchMat
  );
  catchPivot.add(mesh);
  renderer.compile(overlayRoot, camera, scene);
  catchPivot.remove(mesh);
  mesh.geometry.dispose();
}

function disposeShoreDecor() {
  if (props?.shoreDecor) {
    props.root.remove(props.shoreDecor);
    props.shoreDecor.geometry.dispose();
    props.shoreDecor = null;
  }
}

// --- HUD & INPUT ---
const inches = (cm) => Math.max(1, Math.round(cm / 2.54));
const sizeText = (cm) => (IMPERIAL ? `${inches(cm)} in` : `${cm} cm`);
const bestSize = (cm) =>
  IMPERIAL ? `Best: ${inches(cm)} in` : t('Best: {cm} cm', {cm});

let ui = null;
const look = lookAbout([-0.68, 0.88]);
const heldKeys = new Set();

const SPOT_NAMES = {pond: 'Pond', pier: 'Pier', boat: 'Fishing boat'};
function habitText({bites}) {
  if (bites === 'low') return t('Bites most at sunrise and sunset');
  if (bites === 'night') return t('Bites most at night');
  if (bites === 'day') return t('Bites most by day');
  if (bites === 'rain') return t('Bites most in the rain');
  return t('Turns up at any time');
}

// A small picture of a catch for the log, drawn flat from its own model:
// in its colours once you've caught it, and only its dark shape before that
const PICTURE = {W: 58, H: 38, TURN: 0.45, TIP: 0.35};
const pictures = new Map();
function catchPicture(item, known) {
  const key = `${item.id}:${known}`;
  if (pictures.has(key)) return pictures.get(key);
  const canvas = document.createElement('canvas');
  canvas.className = 'fishing-log-picture';
  canvas.width = PICTURE.W * 2;
  canvas.height = PICTURE.H * 2;
  pictures.set(key, canvas);
  const made = catchModel(item.shape, item.colors);
  const flat = made.index ? made.toNonIndexed() : made;
  // Seen from its side, a little from the front and from above
  flat.rotateY(-Math.PI / 2 + PICTURE.TURN).rotateX(PICTURE.TIP);
  flat.computeBoundingBox();
  const {min, max} = flat.boundingBox;
  const scale = Math.min(
    (canvas.width - 6) / (max.x - min.x),
    (canvas.height - 6) / (max.y - min.y)
  );
  const pos = flat.attributes.position;
  const col = flat.attributes.color;
  const px = (i) =>
    canvas.width / 2 + (pos.getX(i) - (min.x + max.x) / 2) * scale;
  const py = (i) =>
    canvas.height / 2 - (pos.getY(i) - (min.y + max.y) / 2) * scale;
  const faces = [];
  for (let i = 0; i < pos.count; i += 3) {
    faces.push({i, z: pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)});
  }
  faces.sort((a, b) => a.z - b.z);
  const ctx = canvas.getContext('2d');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const {i} of faces) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1).sub(a);
    c.fromBufferAttribute(pos, i + 2).sub(a);
    b.cross(c).normalize();
    const light = 0.72 + 0.28 * Math.max(b.y * 0.8 + b.z * 0.6, -0.5);
    const part = (v) => Math.round(Math.min(v * light, 1) * 255);
    ctx.fillStyle = known
      ? `rgb(${part(col.getX(i))}, ${part(col.getY(i))}, ${part(col.getZ(i))})`
      : '#0a1118';
    ctx.strokeStyle = ctx.fillStyle; // (closes the hairlines between faces)
    ctx.beginPath();
    ctx.moveTo(px(i), py(i));
    ctx.lineTo(px(i + 1), py(i + 1));
    ctx.lineTo(px(i + 2), py(i + 2));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  if (flat !== made) flat.dispose();
  made.dispose();
  return canvas;
}

function renderCatchLogList(filter = 'all') {
  if (!ui) return;
  const foundCount = kindsFound(journal);
  ui.logCountEl.textContent = t('{found}/{total} found', {
    found: foundCount,
    total: FISHING_CATCHES.length,
  });
  for (const btn of ui.logFilterBtns) {
    btn.classList.toggle('active', btn.dataset.spot === filter);
  }
  // The day's legend first, then any others you've had, and the usual kinds
  const now = conditions();
  const items = [
    now.legend,
    ...LEGENDS.filter((l) => l !== now.legend && journal[l.id]),
    ...FISHING_CATCHES,
  ].filter((c) => filter === 'all' || c.spot === filter);
  const rows = [];
  for (const item of items) {
    const rec = journal[item.id];
    const row = document.createElement('div');
    row.className = rec ? 'fishing-log-row caught' : 'fishing-log-row';
    row.classList.toggle('legend', LEGENDS.includes(item));
    const info = document.createElement('div');
    info.className = 'fishing-log-info';
    const title = document.createElement('b');
    title.textContent = rec ? t(item.name) : '???';
    const sub = document.createElement('small');
    sub.textContent = rec ? bestSize(rec.bestCm) : t(SPOT_NAMES[item.spot]);
    const today = item === now.legend;
    if (today) sub.textContent = `${t("Today's legend")} · ${sub.textContent}`;
    const habit = document.createElement('small');
    const about = today || !LEGENDS.includes(item);
    const biting = about && bitesNow(item, now);
    habit.className = biting ? 'biting' : '';
    habit.textContent = biting
      ? `${habitText(item)} · ${t('Biting now')}`
      : habitText(item);
    info.append(title, sub, habit);
    const count = document.createElement('span');
    count.className = 'fishing-log-qty';
    count.textContent = rec ? `×${rec.count}` : '';
    row.append(catchPicture(item, Boolean(rec)), info, count);
    rows.push(row);
  }
  ui.logListEl.replaceChildren(...rows);
}

function setCatchLogOpen(open) {
  if (!ui) return;
  ui.logOpen = Boolean(open);
  ui.logModal.hidden = !ui.logOpen;
  if (ui.logOpen) {
    renderCatchLogList(ui.logFilter || 'all');
  }
}

function ensureUI() {
  if (ui) return ui;
  const root = document.createElement('div');
  root.id = 'fishing';
  root.hidden = true;
  root.innerHTML = `
    <button type="button" class="photo-close">✕</button>
    <button type="button" class="fishing-chill" aria-pressed="false">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M18.2 9.4a3.4 3.4 0 1 1 0 5.2c-2.2 0-4.2-5.2-6.4-5.2a3.4 3.4 0 1 0 0 5.2c2.2 0 4.2-5.2 6.4-5.2z"></path></svg>
    </button>
    <button type="button" class="fishing-card">
      <b class="fishing-spot"></b>
      <span class="fishing-count"></span>
    </button>
    <button type="button" class="ride-swap">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7"></path></svg>
    </button>
    <div class="photo-hint" aria-live="polite"></div>
    <div class="fishing-catch" hidden aria-live="polite">
      <div class="fishing-catch-badges"></div>
      <b class="fishing-catch-name"></b>
      <span class="fishing-catch-size"></span>
      <small class="fishing-catch-note"></small>
      <div class="fishing-catch-actions">
        <button type="button" class="fishing-btn-secondary fishing-release"></button>
        <button type="button" class="fishing-btn-primary fishing-keep"></button>
      </div>
      <div class="fishing-catch-timer" hidden><i></i></div>
    </div>
    <div class="fishing-controls">
      <div class="fishing-meter" hidden><i></i></div>
      <div class="fishing-reel" hidden><i></i></div>
      <button type="button" class="fishing-action"></button>
    </div>
    <div class="fishing-log-backdrop" hidden>
      <div class="fishing-log" role="dialog" aria-modal="true">
        <div class="fishing-log-head">
          <div>
            <b class="fishing-log-title"></b>
            <span class="fishing-log-count"></span>
          </div>
          <button type="button" class="fishing-log-close">✕</button>
        </div>
        <div class="fishing-log-tabs">
          <button type="button" data-spot="all" class="active"></button>
          <button type="button" data-spot="pond"></button>
          <button type="button" data-spot="pier"></button>
          <button type="button" data-spot="boat"></button>
        </div>
        <div class="fishing-log-list"></div>
      </div>
    </div>
  `;
  document.body.appendChild(root);
  keepTouches(root);
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  const closeBtn = root.querySelector('.photo-close');
  const chillBtn = root.querySelector('.fishing-chill');
  const cardBtn = root.querySelector('.fishing-card');
  const swapBtn = root.querySelector('.ride-swap');
  const pause = pauseButton(root);
  const spotEl = root.querySelector('.fishing-spot');
  const countEl = root.querySelector('.fishing-count');
  const hintEl = root.querySelector('.photo-hint');
  const catchEl = root.querySelector('.fishing-catch');
  const catchBadgesEl = root.querySelector('.fishing-catch-badges');
  const catchNameEl = root.querySelector('.fishing-catch-name');
  const catchSizeEl = root.querySelector('.fishing-catch-size');
  const catchNoteEl = root.querySelector('.fishing-catch-note');
  const releaseBtn = root.querySelector('.fishing-release');
  const keepBtn = root.querySelector('.fishing-keep');
  const catchTimerEl = root.querySelector('.fishing-catch-timer');
  const catchTimerFillEl = catchTimerEl.querySelector('i');
  const controlsEl = root.querySelector('.fishing-controls');
  const meterEl = root.querySelector('.fishing-meter');
  const meterFillEl = meterEl.querySelector('i');
  const reelEl = root.querySelector('.fishing-reel');
  const reelFillEl = reelEl.querySelector('i');
  const actionBtn = root.querySelector('.fishing-action');
  const logModal = root.querySelector('.fishing-log-backdrop');
  const logTitleEl = root.querySelector('.fishing-log-title');
  const logCountEl = root.querySelector('.fishing-log-count');
  const logCloseBtn = root.querySelector('.fishing-log-close');
  const logFilterBtns = Array.from(
    root.querySelectorAll('.fishing-log-tabs button')
  );
  const logListEl = root.querySelector('.fishing-log-list');

  closeBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    leaveFishing();
  });
  chillBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    if (!fstate) return;
    fstate.chillMode = !fstate.chillMode;
    fstate.chillTimer = 0;
    uiImpactHaptic('LIGHT');
    updateActionUI();
    showHint(
      fstate.chillMode
        ? t('Chill mode on: sit back and watch')
        : t('Chill mode off'),
      2600
    );
  });
  cardBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    uiImpactHaptic('LIGHT');
    setCatchLogOpen(!ui.logOpen);
  });
  swapBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    uiImpactHaptic('LIGHT');
    setCatchLogOpen(false);
    const spots = getSpots();
    if (!spots.length) return;
    const nextIdx = (spotIdx + 1) % spots.length;
    behindCurtain(() => active && settleSpot(nextIdx), spotLandReady);
  });
  logCloseBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    setCatchLogOpen(false);
  });
  logModal.addEventListener('click', (e) => {
    if (e.target === logModal) setCatchLogOpen(false);
  });
  for (const btn of logFilterBtns) {
    btn.addEventListener('click', (e) => {
      e.currentTarget.blur();
      ui.logFilter = btn.dataset.spot;
      renderCatchLogList(ui.logFilter);
    });
  }
  keepBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    handleDismissCatch('keep');
  });
  releaseBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    handleDismissCatch('release');
  });

  // Action button: hold to charge cast, hold to slowly retrieve, tap/hold to reel
  let actionPointer = null;
  actionBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    actionBtn.blur();
    if (!active || !fstate) return;
    actionPointer = e.pointerId;
    try {
      actionBtn.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without an active browser pointer
    }
    handleActionPress();
  });
  const endAction = (e) => {
    if (actionPointer !== e.pointerId) return;
    actionPointer = null;
    handleActionRelease();
  };
  actionBtn.addEventListener('pointerup', endAction);
  actionBtn.addEventListener('pointercancel', endAction);

  // Drag on open background to look around; short tap on companion dog pets it!
  let dragFinger = null;
  root.addEventListener('pointerdown', (e) => {
    if (e.target !== root || dragFinger) return;
    dragFinger = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      moved: 0,
    };
    try {
      root.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer events
    }
  });
  root.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragFinger?.id) return;
    const dx = e.clientX - dragFinger.x;
    const dy = e.clientY - dragFinger.y;
    dragFinger.moved += Math.hypot(dx, dy);
    look.drag(dx, dy);
    dragFinger.x = e.clientX;
    dragFinger.y = e.clientY;
  });
  const endDrag = (e) => {
    if (e.pointerId !== dragFinger?.id) return;
    const tap = dragFinger.moved < 8;
    const cx = e.clientX;
    const cy = e.clientY;
    dragFinger = null;
    if (tap) tryPetDogAt(cx, cy);
  };
  root.addEventListener('pointerup', endDrag);
  root.addEventListener('pointercancel', () => {
    dragFinger = null;
  });

  window.addEventListener(
    'keydown',
    (e) => {
      if (!active || state.isPaused) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Tab') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (ui.logOpen) setCatchLogOpen(false);
        else pauseRide();
        return;
      }
      if (ui.logOpen) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        if (fstate?.phase === 'caught') {
          handleDismissCatch('keep');
        } else {
          handleActionPress();
        }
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
  window.addEventListener('blur', () => {
    heldKeys.clear();
    if (fstate) setActionHeld(fstate, false);
  });

  ui = {
    root,
    closeBtn,
    chillBtn,
    cardBtn,
    swapBtn,
    pause,
    spotEl,
    countEl,
    hintEl,
    catchEl,
    catchBadgesEl,
    catchNameEl,
    catchSizeEl,
    catchNoteEl,
    releaseBtn,
    keepBtn,
    catchTimerEl,
    catchTimerFillEl,
    controlsEl,
    meterEl,
    meterFillEl,
    reelEl,
    reelFillEl,
    actionBtn,
    logModal,
    logTitleEl,
    logCountEl,
    logCloseBtn,
    logFilterBtns,
    logListEl,
    logOpen: false,
    logFilter: 'all',
    hintTimer: 0,
  };
  return ui;
}

function showHint(text, ms = 3600) {
  if (!ui) return;
  ui.hintEl.textContent = text;
  ui.hintEl.classList.add('show');
  clearTimeout(ui.hintTimer);
  ui.hintTimer = setTimeout(() => ui.hintEl.classList.remove('show'), ms);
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
let landSettleAge = 9;
let rodBend = 0;
let rodSway = 0;
let rodStow = 0;
let dogPetTimer = 0;
let dogAlertTimer = 0;
let dogMind = createDogMind();
let reelTickAccum = 0;
let dragTickAccum = 0;
let wakeRippleAccum = 0;
let dripAccum = 0;
let catchSpinAngle = 0;
let catchBaseYaw = 0;
let lastPhase = '';
let lastEffort = '';

const _deckMatrix = new THREE.Matrix4();
const _deckPos = new THREE.Vector3();
const _deckQuat = new THREE.Quaternion();
const _deckEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _one = new THREE.Vector3(1, 1, 1);
const _tipLocal = new THREE.Vector3();
const _tipWorld = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _leapStart = new THREE.Vector3();
const _showcaseTarget = new THREE.Vector3();
const _dogWorld = new THREE.Vector3();
const _lanternWorld = new THREE.Vector3();
const _swellOut = {height: 0, slopeX: 0, slopeZ: 0};

const swellHeightAt = (x, z, time) =>
  waterSwell(x, z, time, 12, _swellOut).height;

function tryPetDogAt(clientX, clientY) {
  if (!props || !active || !spot || ui?.logOpen) return;
  // (between its head and the ground)
  props.dog.headAt(_dogWorld);
  _dogWorld.y = (_dogWorld.y + props.dog.mesh.position.y) / 2 + 0.15;
  _dogWorld.project(camera);
  if (_dogWorld.z > 1) return;
  const sx = (_dogWorld.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-_dogWorld.y * 0.5 + 0.5) * window.innerHeight;
  if (Math.hypot(clientX - sx, clientY - sy) <= 62) {
    petDog();
  }
}

function petDog() {
  dogPetTimer = 2.6;
  playFishingDogHappy();
  uiImpactHaptic('LIGHT');
  // Hearts still in the air are left to finish, however fast you tap
  let n = 0;
  for (const h of props.hearts) {
    if (n === HEARTS.EACH) break;
    if (h.age < HEARTS.LIFE) continue;
    h.age = -n * HEARTS.APART;
    h.side = [-0.4, 0.45, 0.05][n++];
    props.dog.headAt(h.from);
  }
}

function stepHearts(dt) {
  for (const h of props.hearts) {
    const {mesh} = h;
    h.age += dt;
    const u = h.age / HEARTS.LIFE;
    mesh.visible = u > 0 && u < 1;
    if (!mesh.visible) continue;
    // (it may still be getting up from a nap)
    h.from.y = Math.max(h.from.y, _dogWorld.y);
    // Across the screen, so they spread out whichever way you look
    const sway = h.side + Math.sin(h.age * 3.2 + h.side * 5) * 0.08;
    mesh.quaternion.copy(camera.quaternion);
    mesh.position
      .set(sway, 0, 0)
      .applyQuaternion(camera.quaternion)
      .add(h.from);
    mesh.position.y += 0.75 + HEARTS.RISE * u * (1.5 - 0.5 * u);
    const pop = THREE.MathUtils.smoothstep(h.age, 0, 0.22);
    mesh.scale.setScalar(0.34 * pop);
    mesh.material.opacity = 1 - THREE.MathUtils.smoothstep(u, 0.55, 1);
  }
}

// The way from the dog's head (_dogWorld) to `to`, from how it sits
const _dogFloat = {yaw: 0, up: 0};
const _dogFish = {yaw: 0, up: 0};
const _dogYou = {yaw: 0, up: 0};
function dogLook(out, to, seatYaw) {
  const dx = to.x - _dogWorld.x;
  const dz = to.z - _dogWorld.z;
  const yaw = Math.atan2(dx, dz) - spot.yaw - seatYaw;
  out.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  out.up = Math.atan2((to.y ?? WATER_LEVEL) - _dogWorld.y, Math.hypot(dx, dz));
  return out;
}

function updateActionUI() {
  if (!ui || !fstate) return;
  const p = fstate.phase;
  const isCaught = p === 'caught';

  ui.root.classList.toggle('showcasing', isCaught);
  ui.controlsEl.hidden = isCaught;
  ui.meterEl.hidden = p !== 'charging';
  if (p === 'charging') {
    ui.meterFillEl.style.width = `${Math.round(fstate.charge * 100)}%`;
  }
  ui.reelEl.hidden = p !== 'reeling';
  const danger =
    p === 'reeling' && (fstate.dragSlipping || fstate.overTensionTime > 0.05);
  if (p === 'reeling') {
    ui.reelFillEl.style.width = `${Math.round(fstate.reelProgress * 100)}%`;
    ui.reelEl.classList.toggle('pulling', fstate.fishEffort === 'pulling');
    ui.reelEl.classList.toggle('danger', danger);
  }
  ui.actionBtn.classList.toggle('bite', p === 'bite');
  ui.actionBtn.classList.toggle(
    'ease',
    p === 'reeling' && fstate.fishEffort === 'pulling'
  );
  ui.actionBtn.classList.toggle('danger', danger);
  if (p === 'idle') {
    ui.actionBtn.textContent = t('Hold to cast');
  } else if (p === 'charging') {
    ui.actionBtn.textContent = t('Release to cast');
  } else if (p === 'casting') {
    ui.actionBtn.textContent = t('Casting...');
  } else if (p === 'waiting') {
    ui.actionBtn.textContent = t('Reel in');
  } else if (p === 'lifting') {
    ui.actionBtn.textContent = t('Reeling in...');
  } else if (p === 'bite') {
    ui.actionBtn.textContent = t('Hook!');
  } else if (p === 'reeling') {
    ui.actionBtn.textContent =
      fstate.fishEffort === 'pulling' ? t('Ease off') : t('Hold to reel');
  } else if (p === 'landing') {
    ui.actionBtn.textContent = t('Reeling...');
  }

  ui.chillBtn.classList.toggle('active', fstate.chillMode);
  ui.chillBtn.setAttribute('aria-pressed', fstate.chillMode ? 'true' : 'false');

  const found = kindsFound(journal);
  ui.countEl.textContent = `${t('Catch log')} · ${found}/${FISHING_CATCHES.length}`;

  if (isCaught) {
    ui.catchTimerEl.hidden = !fstate.chillMode;
    if (fstate.chillMode) {
      const frac = Math.max(0, 1 - fstate.phaseTime / CATCH_DISPLAY_TIME);
      ui.catchTimerFillEl.style.width = `${Math.round(frac * 100)}%`;
    }
  }
}

function showCatchCard(item, meta = null) {
  if (!ui) return;
  if (!item) {
    ui.catchEl.hidden = true;
    return;
  }
  ui.catchBadgesEl.replaceChildren();
  if (item.isLegend) {
    const b = document.createElement('em');
    b.className = 'badge-legend';
    b.textContent = t("Today's legend");
    ui.catchBadgesEl.appendChild(b);
  }
  if (meta?.isNewSpecies) {
    const b = document.createElement('em');
    b.className = 'badge-new';
    b.textContent = t('New species');
    ui.catchBadgesEl.appendChild(b);
  } else if (meta?.isNewBest) {
    const b = document.createElement('em');
    b.className = 'badge-best';
    b.textContent = t('New best');
    ui.catchBadgesEl.appendChild(b);
  }
  ui.catchNameEl.textContent = t(item.name);
  const rec = journal[item.id];
  const sizeLine =
    rec && rec.count > 1 && !meta?.isNewBest
      ? `${sizeText(item.sizeCm)} · ${bestSize(rec.bestCm)}`
      : sizeText(item.sizeCm);
  ui.catchSizeEl.textContent = sizeLine;
  ui.catchNoteEl.textContent = t(item.note);
  ui.keepBtn.textContent = t('Keep');
  ui.releaseBtn.textContent = t('Release');
  ui.catchEl.hidden = false;
}

function showCatchModel(item) {
  const p = ensureProps();
  if (p.catchMesh) {
    p.catchPivot.remove(p.catchMesh);
    p.catchMesh.geometry.dispose();
    p.catchMesh = null;
    p.catchMeshKey = '';
  }
  if (!item) {
    p.catchPivot.visible = false;
    p.catchHalo.visible = false;
    return;
  }
  p.catchMesh = new THREE.Mesh(catchModel(item.shape, item.colors), p.catchMat);
  p.catchMeshKey = `${item.id}:${item.sizeCm}`;
  p.catchPivot.add(p.catchMesh);
  p.catchPivot.visible = true;
  // Start in crisp side profile facing the player's current view direction
  camera.getWorldDirection(_camFwd);
  catchBaseYaw = Math.atan2(-_camFwd.x, -_camFwd.z) + Math.PI * 0.52;
  catchSpinAngle = 0;
  dripAccum = 0;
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

function waterCapFor(orig, angle) {
  return maxWaterCastDist(
    orig.x,
    orig.z,
    angle,
    getElevation,
    WATER_LEVEL,
    spotCastMax(spot.id)
  );
}

function handleDismissCatch(action = 'keep') {
  if (!fstate || fstate.phase !== 'caught') return;
  const res = dismissCatch(fstate, action, false);
  if (!res) return;
  keepJournal();
  showCatchCard(null);
  showCatchModel(null);
  if (res === 'released') {
    playFishingRelease();
    const orig = castOriginWorld();
    spawnRipple(ripples, orig.x, orig.z, waterUniforms.uTime.value, 0.85);
    emitSplash(orig.x, WATER_LEVEL + 0.25, orig.z, 7, {
      color: SPRAY_COLOR,
      speed: 9.5,
      size: 0.45,
    });
  } else {
    uiImpactHaptic('LIGHT');
  }
  updateActionUI();
}

function handleActionPress() {
  if (!fstate || !spot) return;
  if (fstate.phase === 'idle') {
    showCatchCard(null);
    showCatchModel(null);
    fstate.castAimOffset = THREE.MathUtils.clamp(look.yaw, -0.45, 0.45);
    if (startCharge(fstate)) {
      uiImpactHaptic('LIGHT');
      updateActionUI();
    }
  } else if (fstate.phase === 'bite') {
    const res = pullLine(fstate, conditions());
    if (res === 'hooked') {
      // Carry pointer/key hold smoothly into reeling so players need not re-press
      setActionHeld(fstate, true);
      onFishHooked();
      updateActionUI();
    }
  } else if (fstate.phase === 'waiting') {
    pullLine(fstate);
    updateActionUI();
  } else if (fstate.phase === 'reeling') {
    setActionHeld(fstate, true);
  }
}

function handleActionRelease() {
  if (!fstate || !spot) return;
  if (fstate.phase === 'charging') {
    const orig = castOriginWorld();
    fstate.castAimOffset = THREE.MathUtils.clamp(look.yaw, -0.45, 0.45);
    if (
      releaseCast(fstate, orig.x, orig.z, spot.yaw, WATER_LEVEL, (angle) =>
        waterCapFor(orig, angle)
      )
    ) {
      playFishingCast(fstate.charge);
      uiImpactHaptic('LIGHT');
      updateActionUI();
    }
  } else {
    setActionHeld(fstate, false);
  }
}

function onFishHooked() {
  uiImpactHaptic('MEDIUM');
  playFishingReel();
  spawnRipple(
    ripples,
    fstate.bobber.x,
    fstate.bobber.z,
    waterUniforms.uTime.value,
    1.25
  );
  emitSplash(fstate.bobber.x, WATER_LEVEL + 0.3, fstate.bobber.z, 10, {
    color: SPRAY_COLOR,
    speed: 13,
    size: 0.55,
  });
}

function settleSpot(which) {
  const spots = getSpots();
  spotIdx = ((which % spots.length) + spots.length) % spots.length;
  spot = spots[spotIdx];
  deckReady = false;

  const prevChill = fstate ? fstate.chillMode : false;
  fstate = createFishingState(
    spot.id,
    (ChillFlightLogic.WORLD_SEED || 1) + spotIdx * 97 + sessionCaughtCount * 13,
    journal
  );
  fstate.caughtCount = sessionCaughtCount;
  fstate.chillMode = prevChill;
  ripples = createRipples();
  ambientFish = createAmbientFish(AMBIENT_FISH_COUNT, fstate.rng);
  ambientRippleTimer = 1.6;
  nibbleDip = 0;
  landSettleAge = 9;
  rodBend = 0;
  rodSway = 0;
  rodStow = 0;
  dogPetTimer = 0;
  dogAlertTimer = 0;
  for (const h of ensureProps().hearts) h.age = Infinity;
  dogMind = createDogMind();
  reelTickAccum = 0;
  dragTickAccum = 0;
  wakeRippleAccum = 0;
  dripAccum = 0;
  lastPhase = '';
  lastEffort = '';

  const p = ensureProps();
  p.root.visible = true;
  p.overlayRoot.visible = true;
  p.decks.pond.visible = spot.id === 'pond';
  p.decks.pier.visible = spot.id === 'pier';
  p.decks.boat.visible = spot.id === 'boat';
  p.bobberMesh.visible = false;
  p.lineMesh.visible = false;
  p.castRing.visible = false;
  showCatchModel(null);

  // Build Pond shoreline foliage & mossy river rocks (1 draw call)
  disposeShoreDecor();
  if (spot.id === 'pond') {
    const decorGeo = pondShoreDecorGeometry(
      spot,
      getElevation,
      WATER_LEVEL,
      (ChillFlightLogic.WORLD_SEED || 1) + 77
    );
    if (decorGeo) {
      const m = new THREE.Mesh(decorGeo, boatMat);
      m.position.set(spot.x, WATER_LEVEL, spot.z);
      p.root.add(m);
      p.shoreDecor = m;
    }
  }

  // Configure single close-up-to-horizon water surface for this spot
  const w = ensureFishingWater();
  const calmByte = spot.id === 'pond' ? 230 : spot.id === 'pier' ? 110 : 30;
  bakeLocalDepthMap(spot.x, spot.z, calmByte, w.depthData, w.depthTex);
  w.uniforms.uSpotClarity.value =
    spot.id === 'pond' ? 0.92 : spot.id === 'pier' ? 0.68 : 0.25;
  w.uniforms.uWaveCalm.value =
    spot.id === 'pond' ? 0.92 : spot.id === 'pier' ? 0.48 : 0.08;
  w.uniforms.uSwellScale.value = SPOT_SWELL_SCALE[spot.id];
  w.uniforms.uRippleCount.value = 0;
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
    u.chillBtn.setAttribute('aria-label', t('Chill mode'));
    u.chillBtn.title = t('Chill mode');
    u.swapBtn.setAttribute('aria-label', t('Switch fishing spot'));
    u.swapBtn.title = t('Switch fishing spot');
    u.cardBtn.setAttribute('aria-label', t('Catch log'));
    u.logTitleEl.textContent = t('Catch log');
    u.logFilterBtns[0].textContent = t('All');
    u.logFilterBtns[1].textContent = t('Pond');
    u.logFilterBtns[2].textContent = t('Pier');
    u.logFilterBtns[3].textContent = t('Fishing boat');
    u.pause.name();
    u.root.hidden = false;
    setCatchLogOpen(false);
    heldKeys.clear();
    showHint(t('Hold to cast, drag to look around'), 4500);
  }, spotLandReady);
}

function leftFishing() {
  active = false;
  heldKeys.clear();
  restoreChunkWater();
  disposeShoreDecor();
  if (props) {
    props.root.visible = false;
    props.overlayRoot.visible = false;
    showCatchModel(null);
  }
  if (waterObj) {
    waterObj.mesh.visible = false;
  }
  if (ui) {
    setCatchLogOpen(false);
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
  const sunY = terrainUniforms.uSunDirection.value.y;
  const orig = castOriginWorld();
  const maxDistAt = (angle) => waterCapFor(orig, angle);

  // Update look camera (clamped horizontally so you stay oriented over the water)
  look.update(dt, keyDown);
  look.yaw = THREE.MathUtils.clamp(look.yaw, -1.35, 1.35);

  // Rising-fish surface swirl targets (purely uses existing ripple ring buffer)
  const pulsedSwirls = stepSwirls(
    fstate,
    dt,
    orig.x,
    orig.z,
    spot.yaw,
    maxDistAt
  );
  for (const sw of pulsedSwirls) {
    spawnRipple(ripples, sw.x, sw.z, wTime, 0.68);
  }

  // Advance fishing state machine and react to discrete events
  const events = stepFishing(
    fstate,
    dt,
    conditions(),
    orig,
    spot.yaw,
    WATER_LEVEL,
    maxDistAt
  );
  for (const ev of events) {
    if (ev === 'auto_cast') {
      playFishingCast(fstate.charge);
    } else if (ev === 'landed') {
      landSettleAge = 0;
      playFishingPlop(0.65 + fstate.charge * 0.35);
      spawnRipple(
        ripples,
        fstate.bobber.x,
        fstate.bobber.z,
        wTime,
        0.95 + fstate.charge * 0.45
      );
      emitSplash(fstate.bobber.x, WATER_LEVEL + 0.2, fstate.bobber.z, 6, {
        color: SPRAY_COLOR,
        speed: 10.5,
        size: 0.45,
      });
    } else if (ev === 'nibble') {
      nibbleDip = 0.7;
      dogAlertTimer = Math.max(dogAlertTimer, 0.8);
      playFishingPlop(0.42);
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.72);
      uiImpactHaptic('LIGHT');
    } else if (ev === 'bite') {
      nibbleDip = 1.4;
      dogAlertTimer = 2.4;
      playFishingBite();
      playFishingDogHappy();
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 1.45);
      emitSplash(fstate.bobber.x, WATER_LEVEL + 0.25, fstate.bobber.z, 9, {
        color: SPRAY_COLOR,
        speed: 12,
        size: 0.52,
      });
      notificationHaptic('SUCCESS');
    } else if (ev === 'hooked') {
      onFishHooked();
    } else if (ev === 'fish_pull') {
      playFishingDrag();
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 1.05);
      emitSplash(fstate.bobber.x, WATER_LEVEL + 0.22, fstate.bobber.z, 6, {
        color: SPRAY_COLOR,
        speed: 10,
        size: 0.45,
      });
    } else if (ev === 'lift') {
      playFishingPlop(0.35);
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.5);
    } else if (ev === 'swam_away') {
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.6);
    } else if (ev === 'escaped') {
      playFishingRelease();
      uiImpactHaptic('MEDIUM');
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 1.35);
      emitSplash(fstate.bobber.x, WATER_LEVEL + 0.3, fstate.bobber.z, 10, {
        color: SPRAY_COLOR,
        speed: 12,
        size: 0.5,
      });
      showHint(t('It slipped the hook! Ease off when it pulls'), 3400);
    } else if (ev === 'landing') {
      const special =
        fstate.hookedCatch &&
        (!journal[fstate.hookedCatch.id] ||
          fstate.hookedCatch.sizeCm > journal[fstate.hookedCatch.id].bestCm);
      playFishingCatch(Boolean(special));
      notificationHaptic('SUCCESS');
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 1.45);
      emitSplash(fstate.bobber.x, WATER_LEVEL + 0.35, fstate.bobber.z, 14, {
        color: SPRAY_COLOR,
        speed: 14,
        size: 0.55,
      });
      // Spawn the actual 3D catch right at the water so it leaps into view
      _leapStart.set(fstate.bobber.x, WATER_LEVEL + 0.4, fstate.bobber.z);
      if (fstate.hookedCatch) {
        showCatchModel(fstate.hookedCatch);
      }
    } else if (ev === 'caught') {
      keepJournal();
      sessionCaughtCount = fstate.caughtCount;
      showCatchCard(fstate.lastCatch, fstate.lastCatchMeta);
      const wantKey = fstate.lastCatch
        ? `${fstate.lastCatch.id}:${fstate.lastCatch.sizeCm}`
        : '';
      if (fstate.lastCatch && props?.catchMeshKey !== wantKey) {
        showCatchModel(fstate.lastCatch);
      }
    } else if (ev === 'kept') {
      keepJournal();
      showCatchCard(null);
      showCatchModel(null);
    }
  }

  if (
    fstate.phase !== lastPhase ||
    fstate.fishEffort !== lastEffort ||
    fstate.phase === 'charging' ||
    fstate.phase === 'reeling' ||
    (fstate.phase === 'caught' && fstate.chillMode)
  ) {
    lastPhase = fstate.phase;
    lastEffort = fstate.fishEffort;
    updateActionUI();
  }

  // Soft rhythmic reel ticks & wake ripples while slowly retrieving or reeling in
  const activelyReeling =
    fstate.phase === 'reeling' &&
    (fstate.chillMode ? fstate.fishEffort === 'resting' : fstate.actionHeld);
  if (fstate.isRetrieving) {
    reelTickAccum += dt;
    if (reelTickAccum >= 0.24) {
      reelTickAccum = 0;
      playFishingReelTick(0.1);
    }
    wakeRippleAccum += dt;
    if (wakeRippleAccum >= 0.42) {
      wakeRippleAccum = 0;
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.42);
    }
  } else if (fstate.phase === 'reeling') {
    if (fstate.dragSlipping) {
      dragTickAccum += dt;
      if (dragTickAccum >= 0.14) {
        dragTickAccum = 0;
        playFishingDrag();
      }
    } else if (activelyReeling) {
      reelTickAccum += dt;
      if (reelTickAccum >= 0.14) {
        reelTickAccum = 0;
        playFishingReelTick(fstate.tension);
      }
    }
    wakeRippleAccum += dt;
    const wakeInterval = fstate.fishEffort === 'pulling' ? 0.2 : 0.3;
    if (wakeRippleAccum >= wakeInterval) {
      wakeRippleAccum = 0;
      spawnRipple(
        ripples,
        fstate.bobber.x,
        fstate.bobber.z,
        wTime,
        fstate.fishEffort === 'pulling' ? 0.85 : 0.58
      );
      if (fstate.reelProgress > 0.62 && !fstate.isInanimate) {
        emitSplash(fstate.bobber.x, WATER_LEVEL + 0.2, fstate.bobber.z, 4, {
          color: SPRAY_COLOR,
          speed: 8.5,
          size: 0.4,
        });
      }
    }
  } else {
    reelTickAccum = 0;
    dragTickAccum = 0;
    wakeRippleAccum = 0;
  }

  // Gentle periodic ambient water rings so the pond/bay always feels alive
  ambientRippleTimer -= dt;
  if (ambientRippleTimer <= 0) {
    ambientRippleTimer = 2.8 + fstate.rng() * 3.0;
    const dist = 20 + fstate.rng() * 75;
    const offYaw = spot.yaw + (fstate.rng() - 0.5) * 1.1;
    spawnRipple(
      ripples,
      spot.x + Math.sin(offYaw) * dist,
      spot.z + Math.cos(offYaw) * dist,
      wTime,
      0.5
    );
  }
  // Extra pulsing ring during an active bite
  if (
    fstate.phase === 'bite' &&
    Math.floor(fstate.phaseTime * 2.5) !==
      Math.floor((fstate.phaseTime - dt) * 2.5)
  ) {
    spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.95);
  }

  // Push only active ripples compacted to the front of the shader buffer
  if (waterObj) {
    let activeCount = 0;
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const it = ripples.items[i];
      const age = wTime - it.start;
      if (age > 0 && age < RIPPLE_DURATION && it.amp > 0.001) {
        waterObj.rippleVecs[activeCount++].set(it.x, it.z, it.start, it.amp);
      }
    }
    waterObj.uniforms.uRippleCount.value = activeCount;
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

  // Dusk/night warm lantern bulb, soft golden halo & analytic water sheen
  const lanternGlow = THREE.MathUtils.clamp((0.2 - sunY) / 0.24, 0, 1);
  const lLocal = FISHING_LANTERN_LOCAL[spot.id];
  _lanternWorld.set(lLocal.x, lLocal.y, lLocal.z).applyMatrix4(_deckMatrix);
  p.lanternBulb.position.copy(_lanternWorld);
  p.lanternBulb.quaternion.copy(_deckQuat);
  p.lanternBulb.visible = lanternGlow > 0.04;
  p.lanternBulbMat.opacity = lanternGlow * 0.96;
  p.lanternHalo.position.copy(_lanternWorld);
  p.lanternHalo.visible = lanternGlow > 0.04;
  p.lanternHaloMat.opacity =
    lanternGlow * (0.52 + 0.06 * Math.sin(fstate.time * 3.1));
  if (waterObj) {
    waterObj.uniforms.uLanternPos.value.copy(_lanternWorld);
    waterObj.uniforms.uLanternGlow.value = lanternGlow;
  }

  // Camera sits naturally in the angler's seat
  const eye = FISHING_EYE[spot.id];
  const breath = state.isVRPresenting ? 0 : Math.sin(fstate.time * 1.35) * 0.03;
  lookFrom(_deckMatrix, eye.x, eye.y + breath, eye.z, look);
  setFov(tall() ? FOV.TALL : FOV.WIDE);

  // The dog, beside you on the left, with a mind of its own (fishing-dog.js)
  dogPetTimer = Math.max(0, dogPetTimer - dt);
  dogAlertTimer = Math.max(0, dogAlertTimer - dt);
  const seat = FISHING_DOG_SEAT[spot.id];
  const {mesh: dogMesh} = p.dog;
  dogMesh.position.set(seat.x, seat.y, seat.z).applyMatrix4(_deckMatrix);
  dogMesh.updateMatrix();
  p.dog.headAt(_dogWorld);
  dogMind.step(dt, {
    phase: fstate.phase,
    phaseTime: fstate.phaseTime,
    petting: dogPetTimer,
    alert: dogAlertTimer,
    float: dogLook(_dogFloat, fstate.bobber, seat.yaw),
    fish: dogLook(_dogFish, p.catchPivot.position, seat.yaw),
    you: dogLook(_dogYou, camera.position, seat.yaw),
  });
  dogMesh.quaternion.copy(_deckQuat);
  dogMesh.rotateY(seat.yaw + dogMind.facing);
  p.dog.apply(dogMind.pose);
  stepHearts(dt);

  // Pose & dynamically flex the bamboo fishing rod; stow cleanly aside during showcase
  nibbleDip = Math.max(0, nibbleDip - dt * 2.8);
  landSettleAge += dt;
  const wantStow = fstate.phase === 'caught' ? 1 : 0;
  rodStow += (wantStow - rodStow) * Math.min(1, dt * (wantStow ? 5.2 : 6.8));

  let rodPitch;
  let rodYaw = look.yaw * 0.35 + 0.04;
  let targetBend;
  let targetSway = 0;
  if (fstate.phase === 'charging') {
    rodPitch = -0.12 + fstate.charge * 0.54;
    targetBend = -0.28 * fstate.charge;
  } else if (fstate.phase === 'casting') {
    const u = Math.min(1, fstate.phaseTime / 0.34);
    const ease = 1 - Math.pow(1 - u, 3);
    const whipBounce = Math.sin(u * Math.PI * 2.1) * Math.exp(-u * 3.4) * 0.12;
    rodPitch = 0.42 - ease * 0.64 + whipBounce;
    targetBend = Math.sin(u * Math.PI) * 0.34;
  } else if (fstate.phase === 'lifting') {
    const u = Math.min(1, fstate.phaseTime / LIFT_TIME);
    rodPitch = -0.14 + Math.sin(u * Math.PI) * 0.36;
    targetBend = 0.18;
  } else if (fstate.phase === 'bite') {
    rodPitch = -0.28 - Math.abs(Math.sin(fstate.time * 12)) * 0.1;
    targetBend = 0.45 + Math.abs(Math.sin(fstate.time * 14)) * 0.18;
  } else if (fstate.phase === 'reeling') {
    const pulling = fstate.fishEffort === 'pulling';
    rodPitch = pulling
      ? 0.04 + Math.sin(fstate.time * 9) * 0.05
      : 0.18 + (activelyReeling ? Math.sin(fstate.time * 5.5) * 0.03 : 0);
    targetBend = pulling
      ? 0.72 + fstate.tension * 0.22
      : activelyReeling
        ? 0.38
        : 0.2;
    targetSway = THREE.MathUtils.clamp(fstate.fishSway * 0.09, -0.55, 0.55);
  } else if (fstate.phase === 'landing') {
    rodPitch = 0.36;
    targetBend = 0.18;
  } else if (fstate.phase === 'caught') {
    rodPitch = -0.18;
    targetBend = 0.0;
  } else {
    rodPitch = -0.15 - nibbleDip * 0.09 + Math.sin(fstate.time * 1.35) * 0.014;
    targetBend = fstate.isRetrieving ? 0.14 : nibbleDip * 0.16;
  }
  const bendRate = Math.min(1, dt * 9);
  rodBend += (targetBend - rodBend) * bendRate;
  rodSway += (targetSway - rodSway) * bendRate;
  deformRodGeometry(p.rodGeo, rodBend, rodSway, _tipLocal);

  // Tuck rod naturally down-right out of center frame during catch showcase
  rodYaw -= rodStow * 0.78;
  rodPitch -= rodStow * 0.72;
  _tmpVec.set(
    eye.x - 2.55 - rodStow * 1.15,
    eye.y - 2.18 - rodStow * 0.95 + breath * 0.6,
    eye.z + 2.08
  );
  _tmpVec.applyMatrix4(_deckMatrix);
  p.rodPivot.position.copy(_tmpVec);
  p.rodPivot.quaternion.copy(_deckQuat);
  p.rodPivot.rotateY(rodYaw);
  p.rodPivot.rotateX(-rodPitch);
  p.rodPivot.updateMatrixWorld();

  // Exact world-space flexed rod tip for the fishing line
  _tipWorld.copy(_tipLocal).applyMatrix4(p.rodPivot.matrixWorld);

  // Diegetic water landing ring while charging a cast (water-clamped & distance-scaled)
  if (fstate.phase === 'charging') {
    const aim = THREE.MathUtils.clamp(look.yaw, -0.45, 0.45);
    const castYaw = spot.yaw + aim;
    const dist = castDistanceFor(fstate.charge, maxDistAt(castYaw));
    const rx = orig.x + Math.sin(castYaw) * dist;
    const rz = orig.z + Math.cos(castYaw) * dist;
    const waveY =
      WATER_LEVEL +
      waterSwell(rx, rz, wTime, spot.waterDepth || 4, _swellOut).height *
        SPOT_SWELL_SCALE[spot.id];
    p.castRing.visible = true;
    p.castRing.position.set(rx, waveY + 0.12, rz);
    const distScale = Math.min(2.6, 1 + Math.max(0, dist - 26) * 0.014);
    const pulse = distScale * (1 + 0.06 * Math.sin(fstate.time * 4.2));
    p.castRing.scale.setScalar(pulse);
    const nearSwirl = findNearSwirl(fstate.swirls, rx, rz);
    p.castRingMat.color.copy(nearSwirl ? RING_GOLD_COLOR : RING_CREAM_COLOR);
  } else {
    p.castRing.visible = false;
  }

  // Update cork bobber and fishing line
  const showBobber =
    fstate.phase === 'casting' ||
    fstate.phase === 'waiting' ||
    fstate.phase === 'lifting' ||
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
      const u = Math.min(
        1,
        fstate.phaseTime / Math.max(0.1, fstate.castDuration)
      );
      const startY = _tipWorld.y;
      by =
        startY +
        (waveY - startY) * u +
        Math.sin(u * Math.PI) * fstate.castArcHeight;
    } else if (fstate.phase === 'lifting') {
      const u = Math.min(1, fstate.phaseTime / LIFT_TIME);
      by = waveY + (_tipWorld.y - waveY) * u + Math.sin(u * Math.PI) * 1.4;
    } else if (fstate.phase === 'bite') {
      by = waveY - 0.65 - Math.abs(Math.sin(fstate.time * 11)) * 0.3;
    } else if (fstate.phase === 'waiting') {
      const settle =
        landSettleAge < 0.7
          ? Math.exp(-landSettleAge * 7) * Math.cos(landSettleAge * 16) * 0.35
          : 0;
      by =
        waveY + settle + Math.sin(fstate.time * 2.4) * 0.07 - nibbleDip * 0.38;
    } else if (fstate.phase === 'reeling') {
      by =
        waveY -
        (fstate.fishEffort === 'pulling' ? 0.25 : 0.05) +
        Math.sin(fstate.time * 7) * 0.12;
    }
    fstate.bobber.y = by;
    p.bobberMesh.position.set(bx, by, bz);
    p.bobberMesh.rotation.z = Math.sin(fstate.time * 2.2) * 0.14;
    // Gently scale bobber with distance so 120-165 u casts stay cleanly legible
    const camDist = camera.position.distanceTo(p.bobberMesh.position);
    const bobScale = Math.min(2.3, 1 + Math.max(0, camDist - 26) * 0.013);
    p.bobberMesh.scale.setScalar(bobScale);

    // Warm line tint as fish tension rises above 0.5
    const warm = THREE.MathUtils.clamp((fstate.tension - 0.5) * 2.2, 0, 1);
    p.lineMat.color.copy(LINE_CALM_COLOR).lerp(LINE_TENSE_COLOR, warm);

    // Curved catenary fishing line between flexed rod tip and bobber
    const lp = p.linePos;
    const sag =
      fstate.phase === 'reeling' || fstate.phase === 'bite'
        ? 0.28
        : fstate.isRetrieving
          ? 0.55
          : Math.min(5.2, 1.8 + camDist * 0.025);
    for (let i = 0; i <= LINE_SEGS; i++) {
      const u = i / LINE_SEGS;
      const o = i * 3;
      lp[o] = _tipWorld.x + (bx - _tipWorld.x) * u;
      lp[o + 1] =
        _tipWorld.y +
        (by + 0.55 * bobScale - _tipWorld.y) * u -
        Math.sin(u * Math.PI) * sag;
      lp[o + 2] = _tipWorld.z + (bz - _tipWorld.z) * u;
    }
    p.lineMesh.geometry.attributes.position.needsUpdate = true;
  }

  // Seamless 3D catch landing leap & studio-framed catch showcase
  const activeCatch =
    fstate.phase === 'landing' ? fstate.hookedCatch : fstate.lastCatch;
  if (
    p.catchPivot.visible &&
    (fstate.phase === 'landing' || fstate.phase === 'caught') &&
    activeCatch
  ) {
    const isPortrait = tall();
    const dist = isPortrait ? 7.4 : 5.7;
    const liftY = isPortrait ? 0.62 : 0.42;
    const cmNorm = THREE.MathUtils.clamp((activeCatch.sizeCm - 14) / 72, 0, 1);
    const sizeScale =
      (isPortrait ? 0.68 : 0.78) *
      (0.86 + cmNorm * 0.3) *
      (activeCatch.isLegend ? 1.15 : 1);

    camera.getWorldDirection(_camFwd);
    _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _showcaseTarget
      .copy(camera.position)
      .addScaledVector(_camFwd, dist)
      .addScaledVector(_camUp, liftY);

    if (fstate.phase === 'landing') {
      const u = Math.min(1, fstate.phaseTime / LANDING_LEAP_TIME);
      const ease = 1 - Math.pow(1 - u, 3);
      p.catchPivot.position.lerpVectors(_leapStart, _showcaseTarget, ease);
      p.catchPivot.position.y += Math.sin(u * Math.PI) * 3.8;
      p.catchPivot.scale.setScalar(sizeScale * (0.65 + 0.35 * ease));
      p.catchPivot.rotation.set(
        (1 - ease) * -0.55,
        catchBaseYaw - (1 - ease) * 1.4,
        Math.sin(u * Math.PI) * 0.25
      );
      p.catchHalo.visible = false;
      if (p.catchMesh) {
        deformCatchGeometry(p.catchMesh.geometry, fstate.time * 14, 0.34);
      }
    } else {
      const settle = Math.min(1, fstate.phaseTime / 0.35);
      const bob = Math.sin(fstate.phaseTime * 1.8) * 0.06;
      p.catchPivot.position.copy(_showcaseTarget).addScaledVector(_camUp, bob);
      catchSpinAngle += dt * 0.36; // serene ~17.5s per full revolution
      const tiltX = FLAT_CURIO_SHAPES.has(activeCatch.shape)
        ? 0.54
        : 0.08 + Math.sin(fstate.phaseTime * 1.3) * 0.04;
      p.catchPivot.rotation.set(tiltX, catchBaseYaw + catchSpinAngle, 0);
      p.catchPivot.scale.setScalar(sizeScale);

      // Gentle living tail flutter for fish & squid (no-op for inanimate curios)
      if (p.catchMesh) {
        deformCatchGeometry(p.catchMesh.geometry, fstate.time * 4.8, 0.2);
      }

      // Subtle warm glow sprite tucked cleanly behind the showcased catch
      p.catchHalo.visible = true;
      p.catchHalo.position
        .copy(p.catchPivot.position)
        .addScaledVector(_camFwd, 2.0);
      p.catchHaloMat.opacity =
        settle * (0.12 + 0.025 * Math.sin(fstate.time * 2.2));

      // Shimmering water droplets dripping off a freshly landed catch
      if (fstate.phaseTime < 1.6) {
        dripAccum += dt;
        if (dripAccum >= 0.26) {
          dripAccum = 0;
          emitSplash(
            p.catchPivot.position.x,
            p.catchPivot.position.y - 0.35,
            p.catchPivot.position.z,
            2,
            {
              color: SPRAY_COLOR,
              speed: 4.5,
              size: 0.24,
            }
          );
        }
      }
    }
  } else {
    p.catchHalo.visible = false;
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
            retrieving: fstate.isRetrieving,
          }
        : null,
      fstate.swirls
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

  // Dusk/night fireflies drifting gently above Pond/Pier water & shore reeds
  const fireflyFade =
    spot.id === 'boat' ? 0 : THREE.MathUtils.clamp((0.08 - sunY) / 0.16, 0, 1);
  if (fireflyFade > 0.02) {
    p.fireflies.visible = true;
    p.ffMat.opacity = fireflyFade * (0.72 + 0.18 * Math.sin(fstate.time * 2.1));
    const arr = p.ffPos;
    for (let i = 0; i < FIREFLY_COUNT; i++) {
      const s = p.fireflySeeds[i];
      const a =
        spot.yaw + s.angle + Math.sin(fstate.time * s.speed + s.phase) * 0.12;
      const d = s.dist + Math.cos(fstate.time * s.speed * 0.7 + s.phase) * 2.0;
      const o = i * 3;
      arr[o] = orig.x + Math.sin(a) * d;
      arr[o + 1] =
        WATER_LEVEL +
        s.yOff +
        Math.sin(fstate.time * s.speed * 1.3 + s.phase) * 0.75;
      arr[o + 2] = orig.z + Math.cos(a) * d;
    }
    p.fireflies.geometry.attributes.position.needsUpdate = true;
  } else {
    p.fireflies.visible = false;
  }

  bringVehicle(spot.x, curY, spot.z, spot.yaw + Math.PI);
}

// --- IN-FLIGHT PROXIMITY OFFER & START LINK ---
const offer = offerButton('fishing', () => {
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
  log: () => journal,
  cast: () => {
    handleActionPress();
    handleActionRelease();
  },
  press: () => handleActionPress(),
  release: () => handleActionRelease(),
  dog: () => ({...dogMind, dog: props?.dog}),
  pet: () => petDog(),
  quiet: (seconds) => (dogMind.quiet = seconds),
  dismiss: (action = 'keep') => handleDismissCatch(action),
  toggleLog: (open) => setCatchLogOpen(open),
  setChillMode: (on) => {
    if (fstate) {
      fstate.chillMode = Boolean(on);
      updateActionUI();
    }
  },
};
