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
  birdVertexColorMat,
  getBirdRig,
  writeBirdMatrices,
} from './bird-models.js';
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
  playFishingLeap,
  playFishingOar,
  playFishingPlop,
  playFishingReel,
  playFishingReelTick,
  playFishingRelease,
  playFishingTwitch,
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
  BOIL_COUNT,
  CATCH_DISPLAY_TIME,
  FISHING_CATCHES,
  LANDING_LEAP_TIME,
  LEGENDS,
  LIFT_TIME,
  MAX_RIPPLES,
  PELICANS_PER_BOIL,
  RIPPLE_DURATION,
  SIGHT_CAST_RADIUS,
  WATER_FISH_COUNT,
  bitesNow,
  boatBuoyancy,
  cancelCharge,
  castArcHeightFor,
  castDistanceFor,
  createBoatState,
  createBoils,
  createFishingState,
  createRipples,
  dismissCatch,
  findFishingSpots,
  findNearBoil,
  findNearFish,
  findNearSwirl,
  isTrophyCatch,
  kindsFound,
  legendOf,
  maxWaterCastDist,
  outNow,
  pelicanPose,
  pullLine,
  readJournal,
  releaseCast,
  setActionHeld,
  setDirectCharge,
  setRodLean,
  spawnRipple,
  spotCastMax,
  startCharge,
  stepBoat,
  stepBoils,
  stepFishing,
  stepSwirls,
  stepWaterFish,
  twitchLine,
} from './fishing-logic.js';
import {
  BOAT_OARLOCKS,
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
  fishingOarModel,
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
const CAST_ARC_DOTS = 14;
const FIREFLY_COUNT = 14;
const SPRAY_COLOR = new THREE.Color(0xeef7fc);
const HEART_COLOR = 0xff6f86;
// Hearts over a petted dog: three a pet, with room for a second pet
const HEARTS = {POOL: 6, EACH: 3, APART: 0.28, LIFE: 1.7, RISE: 1.5};
const LINE_CALM_COLOR = new THREE.Color(0xeef5fa);
const LINE_SWEET_COLOR = new THREE.Color(0xffdf82);
const LINE_TENSE_COLOR = new THREE.Color(0xff7e6b);
const RING_CREAM_COLOR = new THREE.Color(0xfff4d4);
const RING_GOLD_COLOR = new THREE.Color(0xffd97d);
const FLAT_CURIO_SHAPES = new Set(['compass', 'starfish', 'turtle']);
// Shared vertical swell scale between the fishing water vertex shader,
// floating bobber, and buoyant skiff so nothing slices or drifts apart.
const SPOT_SWELL_SCALE = {pond: 0.06, pier: 0.45, boat: 0.85};
// Unified horizontal look and cast range per spot (boat sits in 360-degree open water)
const SPOT_LOOK_YAW_LIMIT = {pond: 0.95, pier: 1.15};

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

  // Animated wooden skiff oars pivoted at the brass oarlocks
  const oarGeo = fishingOarModel();
  const oarL = new THREE.Mesh(oarGeo, boatMat);
  oarL.position.set(
    BOAT_OARLOCKS.left.x,
    BOAT_OARLOCKS.left.y,
    BOAT_OARLOCKS.left.z
  );
  const oarR = new THREE.Mesh(oarGeo, boatMat);
  oarR.position.set(
    BOAT_OARLOCKS.right.x,
    BOAT_OARLOCKS.right.y,
    BOAT_OARLOCKS.right.z
  );
  boatHull.add(oarL, oarR);
  root.add(pondDeck, pierDeck, boatHull);

  // Circling & diving brown pelicans marking open-sea feeding boils on the boat
  // (reuses birdVertexColorMat compiled on the loading screen: zero new shaders)
  const pelicanRig = getBirdRig('pelican');
  const pelicanCount = BOIL_COUNT * PELICANS_PER_BOIL;
  const pelicans = [
    pelicanRig.bodyGeo,
    pelicanRig.wingRGeo,
    pelicanRig.wingLGeo,
  ].map((geo) => {
    const m = new THREE.InstancedMesh(geo, birdVertexColorMat, pelicanCount);
    m.name = 'fishing-pelicans';
    m.frustumCulled = false;
    m.visible = false;
    root.add(m);
    return m;
  });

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

  // Vibrant catch showcase & live fighting-fish material: crisp 3-point studio
  // key/fill/rim lighting with fog disabled so low-poly facets pop clearly.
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

  // Diegetic cast target ring + dotted trajectory arc while aiming a cast
  const castRingGeo = new THREE.RingGeometry(1.15, 1.75, 28);
  castRingGeo.rotateX(-Math.PI / 2);
  const castRingMat = preservePostAlpha(
    new THREE.MeshBasicMaterial({
      color: RING_CREAM_COLOR.clone(),
      transparent: true,
      opacity: 0.78,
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

  const castArcPos = new Float32Array(CAST_ARC_DOTS * 3);
  const castArcGeo = new THREE.BufferGeometry();
  castArcGeo.setAttribute('position', new THREE.BufferAttribute(castArcPos, 3));
  const castArcMat = preservePostAlpha(
    new THREE.PointsMaterial({
      size: 1.05,
      color: RING_CREAM_COLOR.clone(),
      map: glowTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      sizeAttenuation: true,
    }),
    false
  );
  const castArc = new THREE.Points(castArcGeo, castArcMat);
  castArc.visible = false;
  castArc.renderOrder = 2;
  castArc.frustumCulled = false;
  overlayRoot.add(castArc);

  // Floating bobber
  const bobberMesh = new THREE.Mesh(bobberModel(), boatMat);
  bobberMesh.visible = false;
  overlayRoot.add(bobberMesh);

  // Live 3D fighting fish surging & breaching at the end of the line
  const fightPivot = new THREE.Group();
  fightPivot.visible = false;
  overlayRoot.add(fightPivot);

  // Curved fishing line connecting rod tip to bobber/fish (shifts warm under tension)
  const linePos = new Float32Array((LINE_SEGS + 1) * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const lineMat = preservePostAlpha(
    new THREE.LineBasicMaterial({
      color: LINE_CALM_COLOR.clone(),
      transparent: true,
      opacity: 0.85,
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

  // Real sight-fishing underwater silhouettes swimming below the water surface
  const shadowGeo = fishShadowModel();
  const shadowMat = preservePostAlpha(
    new THREE.MeshBasicMaterial({
      color: 0x0c2433,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
    }),
    false
  );
  const legendShadowMat = preservePostAlpha(
    new THREE.MeshBasicMaterial({
      color: 0x6f5b28,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
    }),
    false
  );
  const fishShadows = [];
  for (let i = 0; i < WATER_FISH_COUNT; i++) {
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
    oarL,
    oarR,
    pelicans,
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
    castArc,
    castArcPos,
    castArcMat,
    bobberMesh,
    fightPivot,
    fightMesh: null,
    lineMesh,
    lineMat,
    linePos,
    catchPivot,
    catchMesh: null,
    catchMeshKey: '',
    shadowMat,
    legendShadowMat,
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
    const trophyBest = rec && isTrophyCatch({...item, sizeCm: rec.bestCm});
    sub.textContent = rec
      ? trophyBest
        ? `★ ${bestSize(rec.bestCm)}`
        : bestSize(rec.bestCm)
      : t(SPOT_NAMES[item.spot]);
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

const pullSpan = () => Math.min(260, Math.max(110, window.innerHeight * 0.34));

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
      <div class="fishing-fight" hidden>
        <span class="fishing-lean fishing-lean-l" aria-hidden="true">‹</span>
        <div class="fishing-reel"><i></i></div>
        <span class="fishing-lean fishing-lean-r" aria-hidden="true">›</span>
      </div>
      <div class="fishing-btn-row">
        <button type="button" class="fishing-row-btn" hidden>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20 15 9m0 0 3.2-3.2a2 2 0 0 1 2.8 2.8L17.8 11.8M15 9l2.8 2.8M3 16c2 1.2 4 1.2 6 0s4-1.2 6 0 4 1.2 6 0"></path></svg>
          <span></span>
        </button>
        <button type="button" class="fishing-action"></button>
      </div>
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
  const fightEl = root.querySelector('.fishing-fight');
  const leanLEl = root.querySelector('.fishing-lean-l');
  const leanREl = root.querySelector('.fishing-lean-r');
  const reelEl = root.querySelector('.fishing-reel');
  const reelFillEl = reelEl.querySelector('i');
  const rowBtn = root.querySelector('.fishing-row-btn');
  const rowBtnText = rowBtn.querySelector('span');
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
    if (fstate.chillMode && boat?.rowingMode) setRowingMode(false);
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
  rowBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    if (!boat || !fstate || fstate.phase !== 'idle') return;
    setRowingMode(!boat.rowingMode);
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

  // Action button: tap/hold to cast, short tap to twitch / hold to retrieve,
  // tap to hook, hold & slide sideways to reel and lean the rod!
  let waitHoldTimer = 0;
  actionBtn.addEventListener(
    'touchstart',
    (e) => {
      // Prevent iOS Safari double-tap zoom on rapid twitch taps (uses Pointer Events)
      if (e.cancelable) e.preventDefault();
    },
    {passive: false}
  );
  actionBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    actionBtn.blur();
    if (!active || !fstate || boat?.rowingMode) return;
    actionPointer = {
      id: e.pointerId,
      x0: e.clientX,
      phaseAtDown: fstate.phase,
      startedRetrieve: false,
    };
    try {
      actionBtn.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without an active browser pointer
    }
    if (fstate.phase === 'waiting') {
      clearTimeout(waitHoldTimer);
      waitHoldTimer = setTimeout(() => {
        if (actionPointer && fstate?.phase === 'waiting') {
          actionPointer.startedRetrieve = true;
          pullLine(fstate);
          updateActionUI();
        }
      }, 240);
    } else {
      handleActionPress();
    }
  });
  actionBtn.addEventListener('pointermove', (e) => {
    if (actionPointer?.id !== e.pointerId || !fstate) return;
    if (fstate.phase === 'reeling') {
      setRodLean(fstate, (e.clientX - actionPointer.x0) / 52);
    }
  });
  const endAction = (e) => {
    if (actionPointer?.id !== e.pointerId) return;
    const ap = actionPointer;
    actionPointer = null;
    clearTimeout(waitHoldTimer);
    if (
      ap.phaseAtDown === 'waiting' &&
      !ap.startedRetrieve &&
      fstate?.phase === 'waiting'
    ) {
      handleTwitch();
      return;
    }
    handleActionRelease();
  };
  actionBtn.addEventListener('pointerup', endAction);
  actionBtn.addEventListener('pointercancel', endAction);

  // Direct one-thumb canvas gestures:
  // - Boat rowing: virtual floating stick anywhere on water
  // - Idle: pull down to aim & cast (golf-style), drag sideways to look, tap dog to pet
  // - Waiting: tap water to twitch bobber, drag to look
  // - Bite: press anywhere to hook and carry straight into reeling
  // - Reeling: hold anywhere to reel, slide left/right to lean rod opposite fish's run
  root.addEventListener('pointerdown', (e) => {
    if (e.target !== root || canvasGesture || !active || !fstate) return;
    try {
      root.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer events
    }
    if (boat?.rowingMode) {
      canvasGesture = {
        id: e.pointerId,
        mode: 'row',
        x0: e.clientX,
        y0: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: 0,
      };
      return;
    }
    if (fstate.phase === 'bite') {
      handleActionPress();
      canvasGesture = {
        id: e.pointerId,
        mode: 'fight',
        x0: e.clientX,
        y0: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: 0,
      };
      return;
    }
    if (fstate.phase === 'reeling') {
      setActionHeld(fstate, true);
      canvasGesture = {
        id: e.pointerId,
        mode: 'fight',
        x0: e.clientX,
        y0: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: 0,
      };
      return;
    }
    canvasGesture = {
      id: e.pointerId,
      mode: fstate.phase === 'idle' ? 'idle' : 'look',
      x0: e.clientX,
      y0: e.clientY,
      x: e.clientX,
      y: e.clientY,
      moved: 0,
    };
  });
  root.addEventListener('pointermove', (e) => {
    if (e.pointerId !== canvasGesture?.id || !fstate) return;
    const g = canvasGesture;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    g.moved += Math.hypot(dx, dy);
    g.x = e.clientX;
    g.y = e.clientY;

    if (g.mode === 'row') {
      rowTouchInput.throttle = THREE.MathUtils.clamp(
        (g.y0 - e.clientY) / 70,
        -1,
        1
      );
      rowTouchInput.steer = THREE.MathUtils.clamp(
        (g.x0 - e.clientX) / 72,
        -1,
        1
      );
      return;
    }
    if (g.mode === 'fight') {
      if (fstate.phase === 'reeling') {
        setRodLean(fstate, (e.clientX - g.x0) / 60);
      }
      return;
    }
    if (g.mode === 'idle' && fstate.phase === 'idle' && !fstate.chillMode) {
      const down = e.clientY - g.y0;
      const horiz = Math.abs(e.clientX - g.x0);
      if (down > 18 && down > horiz * 0.72) {
        g.mode = 'pull';
        showCatchCard(null);
        showCatchModel(null);
        fstate.castAimOffset = clampLookYaw(look.yaw);
        startCharge(fstate, true);
        setDirectCharge(
          fstate,
          THREE.MathUtils.clamp((down - 18) / pullSpan(), 0.02, 1)
        );
        uiImpactHaptic('LIGHT');
        updateActionUI();
        return;
      }
    }
    if (g.mode === 'pull' && fstate.phase === 'charging') {
      const down = e.clientY - g.y0;
      if (down < 10) {
        cancelCharge(fstate);
        g.mode = 'idle';
        updateActionUI();
        return;
      }
      setDirectCharge(
        fstate,
        THREE.MathUtils.clamp((down - 18) / pullSpan(), 0.02, 1)
      );
      // Smoothly fine-tune cast aim while holding pull-back (matches golf.js)
      look.yaw = clampLookYaw(look.yaw - dx * 0.0024);
      return;
    }
    look.drag(dx, dy);
  });
  const endCanvasGesture = (e) => {
    if (e.pointerId !== canvasGesture?.id) return;
    const g = canvasGesture;
    canvasGesture = null;
    if (g.mode === 'row') {
      rowTouchInput.throttle = 0;
      rowTouchInput.steer = 0;
      return;
    }
    if (g.mode === 'fight') {
      if (fstate) {
        setActionHeld(fstate, false);
        setRodLean(fstate, 0);
      }
      return;
    }
    if (g.mode === 'pull') {
      if (e.type === 'pointerup' && fstate?.phase === 'charging') {
        handleActionRelease();
      } else if (fstate?.phase === 'charging') {
        cancelCharge(fstate);
        updateActionUI();
      }
      return;
    }
    if (g.moved < 10) {
      if (!tryPetDogAt(e.clientX, e.clientY) && fstate?.phase === 'waiting') {
        handleTwitch();
      }
    }
  };
  root.addEventListener('pointerup', endCanvasGesture);
  root.addEventListener('pointercancel', endCanvasGesture);

  let spaceWaitDownAt = 0;
  let spaceWaitTimer = 0;
  let spaceStartedRetrieve = false;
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
      if (e.code === 'KeyR' && boat && fstate?.phase === 'idle') {
        setRowingMode(!boat.rowingMode);
        return;
      }
      if (e.code === 'Space' || e.code === 'Enter') {
        if (boat?.rowingMode) {
          setRowingMode(false);
          return;
        }
        if (fstate?.phase === 'caught') {
          handleDismissCatch('keep');
        } else if (fstate?.phase === 'waiting') {
          spaceWaitDownAt = performance.now();
          spaceStartedRetrieve = false;
          clearTimeout(spaceWaitTimer);
          spaceWaitTimer = setTimeout(() => {
            if (spaceWaitDownAt && fstate?.phase === 'waiting') {
              spaceStartedRetrieve = true;
              pullLine(fstate);
              updateActionUI();
            }
          }, 240);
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
        clearTimeout(spaceWaitTimer);
        if (spaceWaitDownAt) {
          const wasRetrieve = spaceStartedRetrieve;
          spaceWaitDownAt = 0;
          spaceStartedRetrieve = false;
          if (!wasRetrieve && fstate?.phase === 'waiting') {
            handleTwitch();
            if (!state.isPaused) e.stopImmediatePropagation();
            return;
          }
        }
        handleActionRelease();
      }
      if (!state.isPaused) e.stopImmediatePropagation();
    },
    {capture: true}
  );
  window.addEventListener('blur', () => {
    heldKeys.clear();
    canvasGesture = null;
    actionPointer = null;
    keyLeanActive = false;
    rowTouchInput.throttle = 0;
    rowTouchInput.steer = 0;
    if (fstate) {
      setActionHeld(fstate, false);
      setRodLean(fstate, 0);
    }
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
    fightEl,
    leanLEl,
    leanREl,
    reelEl,
    reelFillEl,
    rowBtn,
    rowBtnText,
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
let boat = null;
let deckY = WATER_LEVEL;
let deckReady = false;
let waterBakeX = 0;
let waterBakeZ = 0;
let fstate = null;
let ripples = null;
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
let lastCounter = false;
let lastRingLocked = false;
let shownLeanHint = false;
let shownRowHint = false;
let canvasGesture = null;
let actionPointer = null;
let keyLeanActive = false;
const rowTouchInput = {throttle: 0, steer: 0};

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
const _pelicanPose = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  bank: 0,
  flap: 0,
  swoop: 0,
};

const swellHeightAt = (x, z, time) =>
  waterSwell(x, z, time, 12, _swellOut).height;

const anchorX = () => (boat ? boat.x : spot.x);
const anchorZ = () => (boat ? boat.z : spot.z);
const anchorYaw = () => (boat ? boat.yaw : spot.yaw);

function tryPetDogAt(clientX, clientY) {
  if (!props || !active || !spot || ui?.logOpen) return false;
  props.dog.headAt(_dogWorld);
  _dogWorld.y = (_dogWorld.y + props.dog.mesh.position.y) / 2 + 0.15;
  _dogWorld.project(camera);
  if (_dogWorld.z > 1) return false;
  const sx = (_dogWorld.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-_dogWorld.y * 0.5 + 0.5) * window.innerHeight;
  if (Math.hypot(clientX - sx, clientY - sy) <= 62) {
    petDog();
    return true;
  }
  return false;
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
  const yaw = Math.atan2(dx, dz) - anchorYaw() - seatYaw;
  out.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  out.up = Math.atan2((to.y ?? WATER_LEVEL) - _dogWorld.y, Math.hypot(dx, dz));
  return out;
}

function setRowingMode(on) {
  if (!boat || !fstate) return;
  const want = Boolean(on);
  if (want && fstate.phase !== 'idle') return;
  boat.rowingMode = want;
  rowTouchInput.throttle = 0;
  rowTouchInput.steer = 0;
  if (want) {
    fstate.chillMode = false;
    look.face(0, -0.14);
    if (!shownRowHint) {
      shownRowHint = true;
      showHint(t('Drag to row toward diving pelicans, tap Fish to cast'), 4600);
    }
  } else {
    look.face(0, -0.2);
  }
  uiImpactHaptic('LIGHT');
  updateActionUI();
}

function updateActionUI() {
  if (!ui || !fstate) return;
  const p = fstate.phase;
  const isCaught = p === 'caught';
  const isRowing = Boolean(boat?.rowingMode);

  ui.root.classList.toggle('showcasing', isCaught);
  ui.root.classList.toggle('rowing', isRowing);
  ui.controlsEl.hidden = isCaught;
  ui.meterEl.hidden = p !== 'charging';
  if (p === 'charging') {
    ui.meterFillEl.style.width = `${Math.round(fstate.charge * 100)}%`;
  }

  const showFight = p === 'reeling';
  ui.fightEl.hidden = !showFight;
  const sweet = showFight && fstate.countering;
  const danger =
    showFight &&
    (fstate.dragSlipping ||
      fstate.overTensionTime > 0.02 ||
      (fstate.fishEffort !== 'resting' && fstate.tension > 0.65 && !sweet));
  if (showFight) {
    ui.reelFillEl.style.width = `${Math.round(fstate.reelProgress * 100)}%`;
    ui.reelEl.classList.toggle('pulling', fstate.fishEffort === 'pulling');
    ui.reelEl.classList.toggle('sweet', sweet);
    ui.reelEl.classList.toggle('danger', danger);
    // Glow the arrow on the side the player should lean (opposite fish's run)
    const wantLeft = fstate.fishEffort === 'pulling' && fstate.fishRunDir > 0;
    const wantRight = fstate.fishEffort === 'pulling' && fstate.fishRunDir < 0;
    ui.leanLEl.classList.toggle('active', wantLeft);
    ui.leanLEl.classList.toggle('sweet', wantLeft && sweet);
    ui.leanREl.classList.toggle('active', wantRight);
    ui.leanREl.classList.toggle('sweet', wantRight && sweet);
  }

  // Row / Fish toggle visible on the Fishing boat whenever the line is in
  const canRow = spot?.id === 'boat' && p === 'idle';
  ui.rowBtn.hidden = !canRow;
  if (canRow) {
    ui.rowBtn.classList.toggle('active', isRowing);
    ui.rowBtnText.textContent = isRowing ? t('Fish') : t('Row');
    const lbl = isRowing ? t('Switch to fishing') : t('Switch to rowing');
    ui.rowBtn.setAttribute('aria-label', lbl);
    ui.rowBtn.title = lbl;
  }

  ui.actionBtn.hidden = isRowing;
  ui.actionBtn.classList.toggle('bite', p === 'bite');
  ui.actionBtn.classList.toggle(
    'ease',
    showFight &&
      (fstate.fishEffort === 'leaping' ||
        (fstate.fishEffort === 'pulling' && !sweet))
  );
  ui.actionBtn.classList.toggle('sweet', sweet);
  ui.actionBtn.classList.toggle('danger', danger);

  if (p === 'idle') {
    ui.actionBtn.textContent = t('Hold to cast');
  } else if (p === 'charging') {
    ui.actionBtn.textContent = t('Release to cast');
  } else if (p === 'casting') {
    ui.actionBtn.textContent = t('Casting...');
  } else if (p === 'waiting') {
    ui.actionBtn.textContent = t('Twitch / Reel');
  } else if (p === 'lifting') {
    ui.actionBtn.textContent = t('Reeling in...');
  } else if (p === 'bite') {
    ui.actionBtn.textContent = t('Hook!');
  } else if (p === 'reeling') {
    if (fstate.fishEffort === 'leaping') {
      ui.actionBtn.textContent = t('Ease off');
    } else if (fstate.fishEffort === 'pulling') {
      ui.actionBtn.textContent = danger ? t('Ease off') : t('Hold & lean');
    } else {
      ui.actionBtn.textContent = t('Hold to reel');
    }
  } else if (p === 'landing') {
    ui.actionBtn.textContent = t('Reeling...');
  }

  ui.chillBtn.classList.toggle('active', fstate.chillMode);
  ui.chillBtn.setAttribute('aria-pressed', fstate.chillMode ? 'true' : 'false');

  const found = kindsFound(journal);
  if (isRowing && boat) {
    const nearBoil = findNearBoil(fstate.boils, boat.x, boat.z, 130);
    const zoneLabel = nearBoil
      ? t('Feeding boil')
      : boat.depth < 6.5
        ? t('Reef shallows')
        : t('Open swell');
    ui.countEl.textContent = `${zoneLabel} · ${found}/${FISHING_CATCHES.length}`;
  } else if (fstate.keptTripCount > 0) {
    ui.countEl.textContent = `${t('{n} kept', {n: fstate.keptTripCount})} · ${found}/${FISHING_CATCHES.length}`;
  } else {
    ui.countEl.textContent = `${t('Catch log')} · ${found}/${FISHING_CATCHES.length}`;
  }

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
  if (meta?.isTrophy && !item.isLegend) {
    const b = document.createElement('em');
    b.className = 'badge-trophy';
    b.textContent = t('Trophy');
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

function showFightModel(item) {
  const p = ensureProps();
  if (p.fightMesh) {
    p.fightPivot.remove(p.fightMesh);
    p.fightMesh.geometry.dispose();
    p.fightMesh = null;
  }
  if (!item) {
    p.fightPivot.visible = false;
    return;
  }
  p.fightMesh = new THREE.Mesh(catchModel(item.shape, item.colors), p.catchMat);
  p.fightPivot.add(p.fightMesh);
  p.fightPivot.visible = true;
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

function clampLookYaw(yaw) {
  const lim = spot ? SPOT_LOOK_YAW_LIMIT[spot.id] : 0.95;
  return lim ? THREE.MathUtils.clamp(yaw, -lim, lim) : yaw;
}

function castOriginWorld(aimYaw = null) {
  const eye = FISHING_EYE[spot.id];
  const baseYaw = anchorYaw();
  const seatX = anchorX() + Math.sin(baseYaw) * eye.z;
  const seatZ = anchorZ() + Math.cos(baseYaw) * eye.z;
  const yaw = aimYaw ?? baseYaw;
  return {
    x: seatX + Math.sin(yaw) * 8,
    z: seatZ + Math.cos(yaw) * 8,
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
    const orig = castOriginWorld(anchorYaw() + clampLookYaw(look.yaw));
    spawnRipple(ripples, orig.x, orig.z, waterUniforms.uTime.value, 0.85);
    emitSplash(orig.x, WATER_LEVEL + 0.25, orig.z, 7, {
      color: SPRAY_COLOR,
      speed: 9.5,
      size: 0.45,
    });
  } else {
    playFishingPlop(0.45);
    uiImpactHaptic('LIGHT');
    dogAlertTimer = Math.max(dogAlertTimer, 0.9);
  }
  updateActionUI();
}

function handleTwitch() {
  if (!fstate || fstate.phase !== 'waiting') return;
  if (twitchLine(fstate) === 'twitch') {
    playFishingTwitch();
    uiImpactHaptic('LIGHT');
    spawnRipple(
      ripples,
      fstate.bobber.x,
      fstate.bobber.z,
      waterUniforms.uTime.value,
      0.85
    );
    emitSplash(fstate.bobber.x, WATER_LEVEL + 0.18, fstate.bobber.z, 4, {
      color: SPRAY_COLOR,
      speed: 8.5,
      size: 0.36,
    });
  }
}

function handleActionPress() {
  if (!fstate || !spot || boat?.rowingMode) return;
  if (fstate.phase === 'idle') {
    showCatchCard(null);
    showCatchModel(null);
    fstate.castAimOffset = clampLookYaw(look.yaw);
    if (startCharge(fstate)) {
      uiImpactHaptic('LIGHT');
      updateActionUI();
    }
  } else if (fstate.phase === 'bite') {
    const res = pullLine(fstate, conditions());
    if (res === 'hooked') {
      // Carry pointer/key hold smoothly into reeling so players need not re-press
      setActionHeld(fstate, true);
      onFishHooked(fstate.sharpHook);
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
    const aim = clampLookYaw(look.yaw);
    const baseYaw = anchorYaw();
    const orig = castOriginWorld(baseYaw + aim);
    fstate.castAimOffset = aim;
    if (
      releaseCast(fstate, orig.x, orig.z, baseYaw, WATER_LEVEL, (angle) =>
        waterCapFor(orig, angle)
      )
    ) {
      playFishingCast(fstate.charge);
      uiImpactHaptic('LIGHT');
      updateActionUI();
    }
  } else {
    setActionHeld(fstate, false);
    setRodLean(fstate, 0);
  }
}

function onFishHooked(sharp = false) {
  uiImpactHaptic(sharp ? 'HEAVY' : 'MEDIUM');
  playFishingReel();
  if (fstate.hookedCatch) {
    showFightModel(fstate.hookedCatch);
  }
  spawnRipple(
    ripples,
    fstate.bobber.x,
    fstate.bobber.z,
    waterUniforms.uTime.value,
    sharp ? 1.5 : 1.25
  );
  emitSplash(
    fstate.bobber.x,
    WATER_LEVEL + 0.3,
    fstate.bobber.z,
    sharp ? 14 : 10,
    {
      color: sharp ? RING_GOLD_COLOR : SPRAY_COLOR,
      speed: sharp ? 14 : 13,
      size: 0.55,
    }
  );
  if (sharp) {
    showHint(t('Sharp hook!'), 1600);
  }
}

function settleSpot(which) {
  const spots = getSpots();
  spotIdx = ((which % spots.length) + spots.length) % spots.length;
  spot = spots[spotIdx];
  boat = spot.id === 'boat' ? createBoatState(spot) : null;
  deckReady = false;
  canvasGesture = null;
  actionPointer = null;
  keyLeanActive = false;
  rowTouchInput.throttle = 0;
  rowTouchInput.steer = 0;

  const prevChill = fstate ? fstate.chillMode : false;
  fstate = createFishingState(
    spot.id,
    (ChillFlightLogic.WORLD_SEED || 1) + spotIdx * 97 + sessionCaughtCount * 13,
    journal
  );
  fstate.caughtCount = sessionCaughtCount;
  fstate.chillMode = prevChill;
  if (spot.id === 'boat') {
    fstate.boils = createBoils(
      boat.x,
      boat.z,
      getElevation,
      WATER_LEVEL,
      fstate.rng
    );
  }
  ripples = createRipples();
  ambientRippleTimer = 4.2;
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
  lastCounter = false;
  lastRingLocked = false;

  const p = ensureProps();
  p.root.visible = true;
  p.overlayRoot.visible = true;
  p.decks.pond.visible = spot.id === 'pond';
  p.decks.pier.visible = spot.id === 'pier';
  p.decks.boat.visible = spot.id === 'boat';
  for (const pm of p.pelicans) pm.visible = spot.id === 'boat';
  p.bobberMesh.visible = false;
  p.lineMesh.visible = false;
  p.castRing.visible = false;
  p.castArc.visible = false;
  showFightModel(null);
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
  waterBakeX = anchorX();
  waterBakeZ = anchorZ();
  bakeLocalDepthMap(waterBakeX, waterBakeZ, calmByte, w.depthData, w.depthTex);
  w.uniforms.uSpotClarity.value =
    spot.id === 'pond' ? 0.92 : spot.id === 'pier' ? 0.7 : 0.42;
  w.uniforms.uWaveCalm.value =
    spot.id === 'pond' ? 0.92 : spot.id === 'pier' ? 0.48 : 0.08;
  w.uniforms.uSwellScale.value = SPOT_SWELL_SCALE[spot.id];
  w.uniforms.uRippleCount.value = 0;
  w.mesh.position.set(waterBakeX, WATER_LEVEL, waterBakeZ);
  w.mesh.visible = true;
  hideChunkWater();

  // Populate real sight-fishing fish immediately so shadows appear from frame 1
  const orig = castOriginWorld();
  stepWaterFish(
    fstate,
    0.016,
    orig.x,
    orig.z,
    anchorYaw(),
    conditions(),
    getElevation,
    WATER_LEVEL
  );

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
    w.uniforms.uBoatHull.value.set(boat.x, boat.z, 8.2, 3.4);
    w.uniforms.uBoatDir.value.set(Math.sin(boat.yaw), Math.cos(boat.yaw));
  } else {
    w.uniforms.uBoatHull.value.set(0, 0, 0, 0);
  }

  // Face gently down toward the water with a cozy framing
  look.face(0, -0.2);
  const u = ensureUI();
  u.spotEl.textContent = t(spot.name);
  showCatchCard(null);
  updateActionUI();

  if (fstate.waterFish.some((f) => f.item.isLegend)) {
    dogAlertTimer = 2.0;
    showHint(t('Something huge is moving beneath the surface'), 4600);
  }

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
  if (!isGroundDrawn(anchorX(), anchorZ())) return false;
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
    if (!fstate.waterFish.some((f) => f.item.isLegend)) {
      showHint(t('Pull down to cast, drag sideways to aim'), 4800);
    }
  }, spotLandReady);
}

function leftFishing() {
  active = false;
  heldKeys.clear();
  canvasGesture = null;
  actionPointer = null;
  keyLeanActive = false;
  rowTouchInput.throttle = 0;
  rowTouchInput.steer = 0;
  restoreChunkWater();
  disposeShoreDecor();
  if (props) {
    props.root.visible = false;
    props.overlayRoot.visible = false;
    showFightModel(null);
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
    const cx = anchorX();
    const cz = anchorZ();
    const cyaw = anchorYaw();
    getOff();
    const dx = Math.sin(cyaw);
    const dz = Math.cos(cyaw);
    let maxH = WATER_LEVEL;
    for (let d = 0; d <= 1200; d += 100) {
      maxH = Math.max(maxH, getElevation(cx + dx * d, cz + dz * d));
    }
    backToVehicle({
      x: cx,
      y: maxH + 110,
      z: cz,
      yaw: Math.atan2(-dx, -dz),
    });
  });
}

// --- PER-FRAME FISHING UPDATE ---
const keyDown = (...codes) => codes.some((c) => heldKeys.has(c));
const noKeys = () => false;

function stepFishingFrame(delta) {
  if (!active || !spot || !fstate) return;
  hideChunkWater();
  const dt = Math.min(delta, 0.1);
  const wTime = waterUniforms.uTime.value;
  const sunY = terrainUniforms.uSunDirection.value.y;
  const cond = conditions();
  const p = ensureProps();

  // 1. Rowable Fishing Boat physics, pelican boils & streaming local depth map
  if (boat) {
    const keyThrottle =
      (keyDown('KeyW', 'ArrowUp') ? 1 : 0) -
      (keyDown('KeyS', 'ArrowDown') ? 1 : 0);
    const keySteer =
      (keyDown('KeyA', 'ArrowLeft') ? 1 : 0) -
      (keyDown('KeyD', 'ArrowRight') ? 1 : 0);
    const rowInput = {
      throttle: THREE.MathUtils.clamp(
        rowTouchInput.throttle + keyThrottle,
        -1,
        1
      ),
      steer: THREE.MathUtils.clamp(rowTouchInput.steer + keySteer, -1, 1),
    };
    const boatEvents = stepBoat(boat, dt, rowInput, getElevation, WATER_LEVEL);
    for (const bev of boatEvents) {
      if (bev === 'oar_dip') {
        playFishingOar();
        const sin = Math.sin(boat.yaw);
        const cos = Math.cos(boat.yaw);
        // Subtle twin splashes where the oar blades enter the water
        for (const s of [-1, 1]) {
          const ox = boat.x + s * cos * 8.2 - sin * 0.5;
          const oz = boat.z - s * sin * 8.2 - cos * 0.5;
          spawnRipple(ripples, ox, oz, wTime, 0.55);
          emitSplash(ox, WATER_LEVEL + 0.15, oz, 3, {
            color: SPRAY_COLOR,
            speed: 6.5,
            size: 0.34,
          });
        }
      } else if (bev === 'wake') {
        const sin = Math.sin(boat.yaw);
        const cos = Math.cos(boat.yaw);
        spawnRipple(
          ripples,
          boat.x - sin * 8.5,
          boat.z - cos * 8.5,
          wTime,
          0.62
        );
      }
    }

    // Re-center and re-bake local depth map smoothly as you row across bays
    if (waterObj) {
      waterObj.uniforms.uBoatHull.value.set(boat.x, boat.z, 8.2, 3.4);
      waterObj.uniforms.uBoatDir.value.set(
        Math.sin(boat.yaw),
        Math.cos(boat.yaw)
      );
      if (Math.hypot(boat.x - waterBakeX, boat.z - waterBakeZ) > 48) {
        waterBakeX = boat.x;
        waterBakeZ = boat.z;
        bakeLocalDepthMap(
          waterBakeX,
          waterBakeZ,
          30,
          waterObj.depthData,
          waterObj.depthTex
        );
        waterObj.mesh.position.set(waterBakeX, WATER_LEVEL, waterBakeZ);
      }
    }

    // Animate wooden skiff oars (tucked aft along gunwales when fishing, sweeping & dipping when rowing)
    const ob = boat.oarBlend;
    const ph = boat.oarPhase;
    const sweepL = -Math.cos(ph) * 0.42 * boat.leftEffort * ob;
    const sweepR = Math.cos(ph) * 0.42 * boat.rightEffort * ob;
    const dipL =
      Math.sin(ph) * 0.22 * Math.min(1, Math.abs(boat.leftEffort)) * ob;
    const dipR =
      Math.sin(ph) * 0.22 * Math.min(1, Math.abs(boat.rightEffort)) * ob;
    p.oarL.rotation.set(
      0,
      THREE.MathUtils.lerp(Math.PI * 0.52, -0.18, ob) + sweepL,
      THREE.MathUtils.lerp(-0.04, -0.26, ob) - dipL
    );
    p.oarR.rotation.set(
      0,
      THREE.MathUtils.lerp(Math.PI * 0.48, Math.PI + 0.18, ob) + sweepR,
      THREE.MathUtils.lerp(-0.04, -0.26, ob) - dipR
    );

    // Pelican feeding boils across open coastal waters
    const busyPt =
      fstate.phase === 'waiting' ||
      fstate.phase === 'bite' ||
      fstate.phase === 'reeling'
        ? fstate.bobber
        : null;
    const pulsedBoils = stepBoils(
      fstate.boils,
      dt,
      boat.x,
      boat.z,
      getElevation,
      WATER_LEVEL,
      fstate.rng,
      busyPt
    );
    for (const b of pulsedBoils) {
      const rx = b.x + (fstate.rng() - 0.5) * 16;
      const rz = b.z + (fstate.rng() - 0.5) * 16;
      spawnRipple(ripples, rx, rz, wTime, 0.92);
      if (Math.hypot(b.x - boat.x, b.z - boat.z) < 260) {
        emitSplash(rx, WATER_LEVEL + 0.25, rz, 4, {
          color: SPRAY_COLOR,
          speed: 9.5,
          size: 0.46,
        });
      }
    }

    // Update wheeling & swooping brown pelicans over each boil (3 draw calls)
    const [pBody, pWingR, pWingL] = p.pelicans.map(
      (m) => m.instanceMatrix.array
    );
    let pIdx = 0;
    for (let bi = 0; bi < fstate.boils.length && bi < BOIL_COUNT; bi++) {
      const b = fstate.boils[bi];
      for (let j = 0; j < PELICANS_PER_BOIL; j++) {
        const pose = pelicanPose(b, j, fstate.time, WATER_LEVEL, _pelicanPose);
        writeBirdMatrices(
          pBody,
          pWingR,
          pWingL,
          pIdx++,
          pose.x,
          pose.y,
          pose.z,
          pose.pitch,
          pose.yaw,
          pose.bank,
          pose.flap,
          1.25
        );
      }
    }
    for (const m of p.pelicans) {
      m.count = pIdx;
      m.instanceMatrix.needsUpdate = true;
    }
  }

  const curX = anchorX();
  const curZ = anchorZ();
  const curYaw = anchorYaw();
  const orig = castOriginWorld();
  const maxDistAt = (angle) => waterCapFor(orig, angle);

  // Keyboard rod leaning during active fights (without fighting touch/button slides)
  const keyboardFighting =
    fstate.phase === 'reeling' &&
    !fstate.chillMode &&
    !canvasGesture &&
    !actionPointer;
  if (keyboardFighting) {
    const keyLean =
      (keyDown('ArrowRight', 'KeyD') ? 1 : 0) -
      (keyDown('ArrowLeft', 'KeyA') ? 1 : 0);
    if (keyLean !== 0 || keyLeanActive) {
      keyLeanActive = keyLean !== 0 || Math.abs(fstate.rodLean) > 0.02;
      setRodLean(
        fstate,
        keyLeanActive
          ? fstate.rodLean + (keyLean - fstate.rodLean) * Math.min(1, dt * 10)
          : 0
      );
    }
  } else {
    keyLeanActive = false;
  }

  // Update look camera (suppress arrow-key look while rowing or leaning the rod)
  const allowKeyLook = !boat?.rowingMode && fstate.phase !== 'reeling';
  look.update(dt, allowKeyLook ? keyDown : noKeys);
  look.yaw = clampLookYaw(look.yaw);

  // Real sight-fishing fish cruising & surfacing across all spots
  const fishRises = stepWaterFish(
    fstate,
    dt,
    orig.x,
    orig.z,
    curYaw,
    cond,
    getElevation,
    WATER_LEVEL
  );
  for (const r of fishRises) {
    spawnRipple(ripples, r.x, r.z, wTime, r.isLegend ? 1.15 : 0.88);
    emitSplash(r.x, WATER_LEVEL + 0.18, r.z, r.isLegend ? 6 : 3, {
      color: r.isLegend ? RING_GOLD_COLOR : SPRAY_COLOR,
      speed: r.isLegend ? 9.5 : 7.5,
      size: r.isLegend ? 0.48 : 0.36,
    });
  }

  // Rising-fish surface swirl targets (purely uses existing ripple ring buffer)
  const pulsedSwirls = stepSwirls(
    fstate,
    dt,
    orig.x,
    orig.z,
    curYaw,
    maxDistAt
  );
  for (const sw of pulsedSwirls) {
    spawnRipple(ripples, sw.x, sw.z, wTime, 0.82);
  }

  // Advance fishing state machine and react to discrete events
  const events = stepFishing(
    fstate,
    dt,
    cond,
    orig,
    curYaw,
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
    } else if (ev === 'sight_cast') {
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 1.15);
      emitSplash(fstate.bobber.x, WATER_LEVEL + 0.25, fstate.bobber.z, 5, {
        color: RING_GOLD_COLOR,
        speed: 9.0,
        size: 0.38,
      });
      if (!fstate.chillMode) showHint(t('Nice cast!'), 1400);
    } else if (ev === 'nibble') {
      nibbleDip = 0.7;
      dogAlertTimer = Math.max(dogAlertTimer, 0.8);
      playFishingPlop(0.42);
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.78);
      uiImpactHaptic('LIGHT');
    } else if (ev === 'bite') {
      nibbleDip = 1.4;
      dogAlertTimer = 2.4;
      playFishingBite();
      playFishingDogHappy();
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 1.45);
      emitSplash(fstate.bobber.x, WATER_LEVEL + 0.25, fstate.bobber.z, 10, {
        color: SPRAY_COLOR,
        speed: 12.5,
        size: 0.54,
      });
      notificationHaptic('SUCCESS');
    } else if (ev === 'hooked') {
      onFishHooked(fstate.sharpHook);
    } else if (ev === 'fish_pull') {
      playFishingDrag();
      spawnRipple(ripples, fstate.fishX, fstate.fishZ, wTime, 1.1);
      emitSplash(fstate.fishX, WATER_LEVEL + 0.25, fstate.fishZ, 7, {
        color: SPRAY_COLOR,
        speed: 10.5,
        size: 0.46,
      });
      if (!shownLeanHint && !fstate.chillMode) {
        shownLeanHint = true;
        showHint(t('Lean rod opposite the run'), 3600);
      }
    } else if (ev === 'fish_leap') {
      playFishingLeap();
      uiImpactHaptic('MEDIUM');
      dogAlertTimer = Math.max(dogAlertTimer, 1.4);
      spawnRipple(ripples, fstate.fishX, fstate.fishZ, wTime, 1.4);
      emitSplash(fstate.fishX, WATER_LEVEL + 0.4, fstate.fishZ, 14, {
        color: SPRAY_COLOR,
        speed: 14.5,
        size: 0.56,
      });
    } else if (ev === 'fish_splashdown') {
      playFishingPlop(0.95);
      spawnRipple(ripples, fstate.fishX, fstate.fishZ, wTime, 1.3);
      emitSplash(fstate.fishX, WATER_LEVEL + 0.3, fstate.fishZ, 11, {
        color: SPRAY_COLOR,
        speed: 12,
        size: 0.5,
      });
    } else if (ev === 'lift') {
      playFishingPlop(0.35);
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.5);
    } else if (ev === 'swam_away') {
      spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 0.6);
    } else if (ev === 'line_slip') {
      playFishingDrag();
      uiImpactHaptic('MEDIUM');
      spawnRipple(ripples, fstate.fishX, fstate.fishZ, wTime, 1.35);
      emitSplash(fstate.fishX, WATER_LEVEL + 0.3, fstate.fishZ, 10, {
        color: SPRAY_COLOR,
        speed: 12,
        size: 0.5,
      });
      if (!fstate.chillMode) {
        showHint(t('Lean rod opposite the run'), 2600);
      }
    } else if (ev === 'landing') {
      showFightModel(null);
      const special =
        fstate.hookedCatch &&
        (fstate.hookedCatch.isLegend ||
          isTrophyCatch(fstate.hookedCatch) ||
          !journal[fstate.hookedCatch.id] ||
          fstate.hookedCatch.sizeCm > journal[fstate.hookedCatch.id].bestCm);
      playFishingCatch(Boolean(special));
      notificationHaptic('SUCCESS');
      spawnRipple(ripples, fstate.fishX, fstate.fishZ, wTime, 1.45);
      emitSplash(fstate.fishX, WATER_LEVEL + 0.35, fstate.fishZ, 15, {
        color: special ? RING_GOLD_COLOR : SPRAY_COLOR,
        speed: 14.5,
        size: 0.58,
      });
      _leapStart.set(fstate.fishX, WATER_LEVEL + 0.4, fstate.fishZ);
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
    fstate.countering !== lastCounter ||
    fstate.phase === 'charging' ||
    fstate.phase === 'reeling' ||
    boat?.rowingMode ||
    (fstate.phase === 'caught' && fstate.chillMode)
  ) {
    lastPhase = fstate.phase;
    lastEffort = fstate.fishEffort;
    lastCounter = fstate.countering;
    updateActionUI();
  }

  // Soft rhythmic reel ticks & wake ripples while retrieving or fighting
  const activelyReeling =
    fstate.phase === 'reeling' &&
    (fstate.chillMode ? fstate.fishEffort !== 'leaping' : fstate.actionHeld);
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
    } else if (activelyReeling && fstate.fishEffort !== 'leaping') {
      reelTickAccum += dt;
      if (reelTickAccum >= (fstate.countering ? 0.11 : 0.14)) {
        reelTickAccum = 0;
        playFishingReelTick(fstate.tension);
      }
    }
    wakeRippleAccum += dt;
    const wakeInterval = fstate.fishEffort === 'pulling' ? 0.18 : 0.28;
    if (wakeRippleAccum >= wakeInterval && fstate.fishEffort !== 'leaping') {
      wakeRippleAccum = 0;
      spawnRipple(
        ripples,
        fstate.fishX,
        fstate.fishZ,
        wTime,
        fstate.fishEffort === 'pulling' ? 0.92 : 0.6
      );
      if (!fstate.isInanimate) {
        emitSplash(
          fstate.fishX,
          WATER_LEVEL + 0.22,
          fstate.fishZ,
          fstate.fishEffort === 'pulling' ? 5 : 3,
          {
            color: SPRAY_COLOR,
            speed: fstate.fishEffort === 'pulling' ? 10 : 7.5,
            size: 0.42,
          }
        );
      }
    }
  } else {
    reelTickAccum = 0;
    dragTickAccum = 0;
    wakeRippleAccum = 0;
  }

  // Quiet occasional ambient ripple (dialed back so real fish rises stand out!)
  ambientRippleTimer -= dt;
  if (ambientRippleTimer <= 0) {
    ambientRippleTimer = 5.5 + fstate.rng() * 4.5;
    const dist = 28 + fstate.rng() * 75;
    const offYaw = curYaw + (fstate.rng() - 0.5) * 1.1;
    spawnRipple(
      ripples,
      curX + Math.sin(offYaw) * dist,
      curZ + Math.cos(offYaw) * dist,
      wTime,
      0.34
    );
  }
  // Extra pulsing ring during an active bite
  if (
    fstate.phase === 'bite' &&
    Math.floor(fstate.phaseTime * 2.5) !==
      Math.floor((fstate.phaseTime - dt) * 2.5)
  ) {
    spawnRipple(ripples, fstate.bobber.x, fstate.bobber.z, wTime, 1.05);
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
  let pitch = 0;
  let roll = 0;
  let curY = deckY;
  if (boat) {
    const buoy = boatBuoyancy(
      curX,
      curZ,
      curYaw,
      wTime,
      7.2,
      3.0,
      swellHeightAt
    );
    curY = WATER_LEVEL + buoy.y * SPOT_SWELL_SCALE.boat;
    // Slight bow lift on strong oar strokes
    const strokeLift =
      boat.rowingMode && boat.speed > 2
        ? -Math.min(0.04, boat.speed * 0.0012)
        : 0;
    pitch = buoy.pitch * SPOT_SWELL_SCALE.boat * 0.78 + strokeLift;
    roll = buoy.roll * SPOT_SWELL_SCALE.boat * 0.78 - boat.yawRate * 0.05;
  }
  _deckEuler.set(pitch, curYaw, roll);
  _deckQuat.setFromEuler(_deckEuler);
  _deckMatrix.compose(_deckPos.set(curX, curY, curZ), _deckQuat, _one);

  const deckMesh = p.decks[spot.id];
  deckMesh.position.set(curX, curY, curZ);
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

  // Companion dog watches the float, leaps, or nearest pelican boil when rowing
  dogPetTimer = Math.max(0, dogPetTimer - dt);
  dogAlertTimer = Math.max(0, dogAlertTimer - dt);
  const seat = FISHING_DOG_SEAT[spot.id];
  const {mesh: dogMesh} = p.dog;
  dogMesh.position.set(seat.x, seat.y, seat.z).applyMatrix4(_deckMatrix);
  dogMesh.updateMatrix();
  p.dog.headAt(_dogWorld);
  let dogWatchTarget = fstate.bobber;
  if (fstate.phase === 'reeling') {
    dogWatchTarget = {
      x: fstate.fishX,
      y: WATER_LEVEL + fstate.fishLeapHeight,
      z: fstate.fishZ,
    };
  } else if (boat?.rowingMode && fstate.boils.length) {
    const nb = findNearBoil(fstate.boils, curX, curZ, 800) || fstate.boils[0];
    dogWatchTarget = {x: nb.x, y: WATER_LEVEL + 16, z: nb.z};
  }
  dogMind.step(dt, {
    phase: boat?.rowingMode ? 'casting' : fstate.phase,
    phaseTime: fstate.phaseTime,
    petting: dogPetTimer,
    alert: dogAlertTimer,
    float: dogLook(_dogFloat, dogWatchTarget, seat.yaw),
    fish: dogLook(_dogFish, p.catchPivot.position, seat.yaw),
    you: dogLook(_dogYou, camera.position, seat.yaw),
  });
  dogMesh.quaternion.copy(_deckQuat);
  dogMesh.rotateY(seat.yaw + dogMind.facing);
  p.dog.apply(dogMind.pose);
  stepHearts(dt);

  // Pose & dynamically flex the bamboo fishing rod; stow during showcase or rowing
  nibbleDip = Math.max(0, nibbleDip - dt * 2.8);
  landSettleAge += dt;
  const wantStow = fstate.phase === 'caught' || boat?.rowingMode ? 1 : 0;
  rodStow += (wantStow - rodStow) * Math.min(1, dt * (wantStow ? 5.2 : 6.8));

  let rodPitch;
  let rodYaw = look.yaw + 0.04;
  let targetBend;
  let targetSway = 0;
  if (fstate.phase === 'charging') {
    rodPitch = -0.1 + fstate.charge * 0.58;
    targetBend = -0.3 * fstate.charge;
  } else if (fstate.phase === 'casting') {
    const u = Math.min(1, fstate.phaseTime / 0.34);
    const ease = 1 - Math.pow(1 - u, 3);
    const whipBounce = Math.sin(u * Math.PI * 2.1) * Math.exp(-u * 3.4) * 0.12;
    rodPitch = 0.44 - ease * 0.66 + whipBounce;
    targetBend = Math.sin(u * Math.PI) * 0.36;
  } else if (fstate.phase === 'lifting') {
    const u = Math.min(1, fstate.phaseTime / LIFT_TIME);
    rodPitch = -0.14 + Math.sin(u * Math.PI) * 0.36;
    targetBend = 0.18;
  } else if (fstate.phase === 'bite') {
    rodPitch = -0.28 - Math.abs(Math.sin(fstate.time * 12)) * 0.1;
    targetBend = 0.48 + Math.abs(Math.sin(fstate.time * 14)) * 0.18;
  } else if (fstate.phase === 'reeling') {
    const pulling = fstate.fishEffort === 'pulling';
    const leaping = fstate.fishEffort === 'leaping';
    // Visually swing the rod opposite the run as the player leans left/right!
    rodYaw += -fstate.rodLean * 0.46;
    const shudder = fstate.dragSlipping
      ? Math.sin(fstate.time * 28) * 0.065
      : 0;
    rodPitch = leaping
      ? 0.28 + Math.sin(fstate.time * 10) * 0.04
      : pulling
        ? (fstate.countering ? 0.14 : 0.02) +
          Math.sin(fstate.time * 9) * 0.045 +
          shudder
        : 0.2 + (activelyReeling ? Math.sin(fstate.time * 5.5) * 0.03 : 0);
    targetBend = leaping
      ? 0.28
      : pulling
        ? 0.72 + fstate.tension * 0.28
        : activelyReeling
          ? 0.42
          : 0.2;
    // Tip flexes toward the fish's screen-side pull (negated for local +X = left)
    targetSway = THREE.MathUtils.clamp(-fstate.fishSway * 0.085, -0.6, 0.6);
  } else if (fstate.phase === 'landing') {
    rodPitch = 0.36;
    targetBend = 0.18;
  } else if (fstate.phase === 'caught') {
    rodPitch = -0.18;
    targetBend = 0.0;
  } else {
    rodPitch =
      -0.15 -
      nibbleDip * 0.09 +
      fstate.twitchImpulse * 0.24 +
      Math.sin(fstate.time * 1.35) * 0.014;
    targetBend = fstate.isRetrieving
      ? 0.15
      : fstate.twitchImpulse * 0.22 + nibbleDip * 0.16;
  }
  const bendRate = Math.min(1, dt * 10);
  rodBend += (targetBend - rodBend) * bendRate;
  rodSway += (targetSway - rodSway) * bendRate;
  deformRodGeometry(p.rodGeo, rodBend, rodSway, _tipLocal);

  // Pivot the rod around the angler's eye so it stays cleanly in hand as you look around
  rodYaw -= rodStow * 0.78;
  rodPitch -= rodStow * 0.72;
  const rxOff = -2.55 - rodStow * 1.15;
  const rzOff = 2.08;
  const cL = Math.cos(look.yaw);
  const sL = Math.sin(look.yaw);
  _tmpVec.set(
    eye.x + rxOff * cL + rzOff * sL,
    eye.y - 2.18 - rodStow * 0.95 + breath * 0.6,
    eye.z - rxOff * sL + rzOff * cL
  );
  _tmpVec.applyMatrix4(_deckMatrix);
  p.rodPivot.position.copy(_tmpVec);
  p.rodPivot.quaternion.copy(_deckQuat);
  p.rodPivot.rotateY(rodYaw);
  p.rodPivot.rotateX(-rodPitch);
  p.rodPivot.updateMatrixWorld();

  // Exact world-space flexed rod tip for the fishing line & cast arc
  _tipWorld.copy(_tipLocal).applyMatrix4(p.rodPivot.matrixWorld);

  // Diegetic water landing ring + dotted cast trajectory arc while aiming
  if (fstate.phase === 'charging') {
    const aim = clampLookYaw(look.yaw);
    const castYaw = curYaw + aim;
    const castOrig = castOriginWorld(castYaw);
    const dist = castDistanceFor(fstate.charge, waterCapFor(castOrig, castYaw));
    const rx = castOrig.x + Math.sin(castYaw) * dist;
    const rz = castOrig.z + Math.cos(castYaw) * dist;
    const waveY =
      WATER_LEVEL +
      waterSwell(rx, rz, wTime, spot.waterDepth || 4, _swellOut).height *
        SPOT_SWELL_SCALE[spot.id];
    p.castRing.visible = true;
    p.castRing.position.set(rx, waveY + 0.14, rz);
    const distScale = Math.min(2.6, 1 + Math.max(0, dist - 26) * 0.014);
    const locked = Boolean(
      findNearFish(fstate.waterFish, rx, rz, SIGHT_CAST_RADIUS) ||
      findNearBoil(fstate.boils, rx, rz) ||
      findNearSwirl(fstate.swirls, rx, rz)
    );
    if (locked && !lastRingLocked) uiImpactHaptic('LIGHT');
    lastRingLocked = locked;
    const pulse =
      distScale *
      (locked
        ? 1.12 + 0.09 * Math.sin(fstate.time * 7.5)
        : 1 + 0.05 * Math.sin(fstate.time * 4.2));
    p.castRing.scale.setScalar(pulse);
    const targetCol = locked ? RING_GOLD_COLOR : RING_CREAM_COLOR;
    p.castRingMat.color.copy(targetCol);
    p.castArcMat.color.copy(targetCol);

    // Dotted parabolic preview arc from flexed rod tip to water target ring
    const arcH = castArcHeightFor(fstate.charge, dist);
    const ap = p.castArcPos;
    for (let i = 0; i < CAST_ARC_DOTS; i++) {
      const u = 0.12 + (i / Math.max(1, CAST_ARC_DOTS - 1)) * 0.84;
      const o = i * 3;
      ap[o] = _tipWorld.x + (rx - _tipWorld.x) * u;
      ap[o + 1] =
        _tipWorld.y +
        (waveY + 0.25 - _tipWorld.y) * u +
        Math.sin(u * Math.PI) * arcH * 0.52;
      ap[o + 2] = _tipWorld.z + (rz - _tipWorld.z) * u;
    }
    p.castArc.geometry.attributes.position.needsUpdate = true;
    p.castArc.visible = true;
  } else {
    p.castRing.visible = false;
    p.castArc.visible = false;
    lastRingLocked = false;
  }

  // Update cork bobber, visible 3D fighting fish, and fishing line
  const showLine =
    fstate.phase === 'casting' ||
    fstate.phase === 'waiting' ||
    fstate.phase === 'lifting' ||
    fstate.phase === 'bite' ||
    fstate.phase === 'reeling';
  const showBobber = showLine && fstate.phase !== 'reeling';
  p.bobberMesh.visible = showBobber;
  p.lineMesh.visible = showLine;

  if (showLine) {
    const bx = fstate.phase === 'reeling' ? fstate.fishX : fstate.bobber.x;
    const bz = fstate.phase === 'reeling' ? fstate.fishZ : fstate.bobber.z;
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
      by = waveY - 0.72 - Math.abs(Math.sin(fstate.time * 12)) * 0.34;
    } else if (fstate.phase === 'waiting') {
      const settle =
        landSettleAge < 0.7
          ? Math.exp(-landSettleAge * 7) * Math.cos(landSettleAge * 16) * 0.35
          : 0;
      by =
        waveY +
        settle +
        fstate.twitchImpulse * 0.65 +
        Math.sin(fstate.time * 2.4) * 0.07 -
        nibbleDip * 0.38;
    } else if (fstate.phase === 'reeling') {
      by =
        fstate.fishEffort === 'leaping'
          ? waveY + fstate.fishLeapHeight
          : waveY - 0.14 + Math.sin(fstate.time * 11) * 0.18;
    }
    fstate.bobber.y = by;

    let endOffsetY = 0.25;
    const camDist = Math.hypot(
      camera.position.x - bx,
      camera.position.y - by,
      camera.position.z - bz
    );
    if (showBobber) {
      p.bobberMesh.position.set(bx, by, bz);
      p.bobberMesh.rotation.z =
        Math.sin(fstate.time * 2.2) * 0.14 + fstate.twitchImpulse * 0.32;
      const bobScale = Math.min(2.3, 1 + Math.max(0, camDist - 26) * 0.013);
      p.bobberMesh.scale.setScalar(bobScale);
      endOffsetY = 0.55 * bobScale;
    }

    // Live 3D fighting fish surging & leaping right at the end of the line!
    if (fstate.phase === 'reeling' && p.fightMesh && fstate.hookedCatch) {
      const item = fstate.hookedCatch;
      const cmNorm = THREE.MathUtils.clamp((item.sizeCm - 14) / 72, 0, 1);
      const fightScale =
        (0.92 + cmNorm * 1.25) *
        (item.isLegend ? 1.25 : 1) *
        Math.min(1.85, 1 + Math.max(0, camDist - 28) * 0.01);
      p.fightPivot.visible = true;
      p.fightPivot.position.set(bx, by, bz);
      p.fightPivot.scale.setScalar(fightScale);
      const leaping = fstate.fishEffort === 'leaping';
      const leapPitch = leaping
        ? (fstate.fishLeap - 0.5) * 1.5
        : fstate.fishEffort === 'pulling'
          ? -0.14
          : 0.06;
      const bankRoll = leaping
        ? Math.sin(fstate.fishLeap * Math.PI * 2) * 0.45
        : fstate.fishRunDir * 0.36;
      p.fightPivot.rotation.order = 'YXZ';
      p.fightPivot.rotation.set(leapPitch, fstate.fishHeading, bankRoll);
      deformCatchGeometry(
        p.fightMesh.geometry,
        fstate.time * (fstate.fishEffort === 'pulling' || leaping ? 18 : 10),
        0.34
      );
      endOffsetY = leaping ? 0.15 : 0.05;
    } else if (p.fightPivot.visible) {
      p.fightPivot.visible = false;
    }

    // Line tint: calm silver -> warm gold in counter sweet spot -> coral near redline
    if (fstate.phase === 'reeling' && fstate.countering) {
      p.lineMat.color.copy(LINE_SWEET_COLOR);
    } else if (fstate.tension > 0.65) {
      const hot = THREE.MathUtils.clamp((fstate.tension - 0.65) * 2.8, 0, 1);
      p.lineMat.color.copy(LINE_SWEET_COLOR).lerp(LINE_TENSE_COLOR, hot);
    } else {
      const warm = THREE.MathUtils.clamp((fstate.tension - 0.35) * 2.4, 0, 1);
      p.lineMat.color.copy(LINE_CALM_COLOR).lerp(LINE_SWEET_COLOR, warm);
    }

    // Curved catenary fishing line between flexed rod tip and bobber/fish
    const lp = p.linePos;
    const sag =
      fstate.phase === 'reeling' || fstate.phase === 'bite'
        ? fstate.fishEffort === 'leaping'
          ? 0.9
          : 0.24
        : fstate.isRetrieving
          ? 0.55
          : Math.min(5.2, 1.8 + camDist * 0.025);
    for (let i = 0; i <= LINE_SEGS; i++) {
      const u = i / LINE_SEGS;
      const o = i * 3;
      lp[o] = _tipWorld.x + (bx - _tipWorld.x) * u;
      lp[o + 1] =
        _tipWorld.y +
        (by + endOffsetY - _tipWorld.y) * u -
        Math.sin(u * Math.PI) * sag;
      lp[o + 2] = _tipWorld.z + (bz - _tipWorld.z) * u;
    }
    p.lineMesh.geometry.attributes.position.needsUpdate = true;
  } else if (p.fightPivot.visible) {
    p.fightPivot.visible = false;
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
      catchSpinAngle += dt * 0.36;
      const tiltX = FLAT_CURIO_SHAPES.has(activeCatch.shape)
        ? 0.54
        : 0.08 + Math.sin(fstate.phaseTime * 1.3) * 0.04;
      p.catchPivot.rotation.set(tiltX, catchBaseYaw + catchSpinAngle, 0);
      p.catchPivot.scale.setScalar(sizeScale);

      if (p.catchMesh) {
        deformCatchGeometry(p.catchMesh.geometry, fstate.time * 4.8, 0.2);
      }

      p.catchHalo.visible = true;
      p.catchHalo.position
        .copy(p.catchPivot.position)
        .addScaledVector(_camFwd, 2.0);
      const glowBoost =
        activeCatch.isLegend || isTrophyCatch(activeCatch) ? 0.2 : 0.12;
      p.catchHaloMat.opacity =
        settle * (glowBoost + 0.03 * Math.sin(fstate.time * 2.2));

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

  // Real sight-fishing underwater fish shadows (sized & tinted for Legends!)
  p.shadowMat.opacity = spot.id === 'boat' ? 0.42 : 0.62;
  for (let i = 0; i < p.fishShadows.length; i++) {
    const m = p.fishShadows[i];
    const f = fstate.waterFish[i];
    if (!f) {
      m.visible = false;
      continue;
    }
    const groundY = getElevation(f.x, f.z);
    const depth = WATER_LEVEL - groundY;
    if (depth < 0.8) {
      m.visible = false;
      continue;
    }
    m.visible = true;
    m.material = f.item.isLegend ? p.legendShadowMat : p.shadowMat;
    const swimY = Math.max(
      groundY + 0.35,
      WATER_LEVEL - Math.min(f.depth, depth * 0.55)
    );
    m.position.set(f.x, swimY, f.z);
    m.rotation.set(0, f.heading + Math.sin(f.wiggle) * 0.1, 0);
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
        curYaw + s.angle + Math.sin(fstate.time * s.speed + s.phase) * 0.12;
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

  bringVehicle(curX, curY, curZ, curYaw + Math.PI);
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
  boat: () => boat,
  log: () => journal,
  cast: () => {
    handleActionPress();
    handleActionRelease();
  },
  press: () => handleActionPress(),
  release: () => handleActionRelease(),
  twitch: () => handleTwitch(),
  lean: (v) => fstate && setRodLean(fstate, v),
  row: (on) => setRowingMode(on),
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
