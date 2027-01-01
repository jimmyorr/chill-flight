// --- NIGHT FIREWORKS ---
// Deterministic world-scheduled night fireworks (#23):
// - One night in three on the shared world clock (`state.worldClockNow`; the
//   lantern festival and the balloons have the others), one of the
//   world's ~8 curated market towns, harbors, and overlooks hosts an ~82-second
//   fireworks festival (rotating through all venues via a seeded shuffle-bag so
//   every player in a multiplayer room sees the exact same town light up at the
//   exact same time, visible from up to ~8.5 km away on the night horizon).
// - On New Year's Eve, New Year's Day, and July 4th (or with `?fireworks=1`),
//   every venue in the roster celebrates simultaneously.
// - Rendered in a single additive `InstancedBufferGeometry` draw call (`0` draw
//   calls when idle, zero per-frame CPU updates per star) using curved GPU
//   ballistic ribbons, space-pinned brocade embers, and volumetric burst halos.
import * as THREE from 'three';
import {log} from './logger.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {
  FIREWORK_MODES,
  SHOW_DURATION_SEC,
  buildFireworkVenues,
  canRunFireworks,
  emitBurstSparks,
  emitLaunchSparks,
  isInsideFireworkShow,
  mixHash,
  mulberry32,
  nightClockState,
  planFireworkShow,
  resolveFireworksMode,
  scheduledVenuesForNight,
  showDetail,
} from './fireworks-logic.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {MOUNTAIN_LEVEL, WATER_LEVEL} from './constants.js';
import {simplex} from './noise.js';
import {scene} from './scene.js';
import {skyUniforms} from './sky-uniforms.js';
import {camera, getCameraWorldPosition} from './sky.js';
import {planeGroup} from './airplane.js';
import {WIND_DIR_GLSL, getElevation, windUniforms} from './terrain-geometry.js';
import {playFireworkBurst, playFireworkLaunch} from './sfx-events.js';
import {fireworkHaptic} from './haptics.js';
import {Achievements} from './achievements.js';
import {
  isLightningFlashing,
  lightningLight,
  precipitation,
} from './weather-manager.js';

const PRESET = ChillFlightLogic.GRAPHICS_PRESET || 'mid';
const POOL_SIZE = PRESET === 'low' ? 5120 : 6144;
const SPARK_DENSITY = PRESET === 'low' ? 0.72 : PRESET === 'mid' ? 0.9 : 1.0;
const RIBBON_SEGS = PRESET === 'low' ? 4 : 5;
const MAX_RENDER_DIST = 17500;
const MAX_RENDER_DIST_SQ = MAX_RENDER_DIST * MAX_RENDER_DIST;
const MAX_AUDIO_DIST = 5500;
const MAX_THUMP_DIST = 1750;

// Each star is a ribbon along the way it came, and a round glow at its head
// (z = 1), so the glow keeps its shape however the ribbon bends or stretches
const geometry = new THREE.InstancedBufferGeometry();
{
  const position = [];
  const index = [];
  const quad = (a) => index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  for (let i = 0; i <= RIBBON_SEGS; i++) {
    position.push(-1, i / RIBBON_SEGS, 0, 1, i / RIBBON_SEGS, 0);
    if (i < RIBBON_SEGS) quad(i * 2);
  }
  quad(position.length / 3);
  position.push(-1, -1, 1, 1, -1, 1, -1, 1, 1, 1, 1, 1);
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(position, 3)
  );
  geometry.setIndex(index);
}
geometry.instanceCount = 0;

function makePoolAttr(name, itemSize) {
  const attr = new THREE.InstancedBufferAttribute(
    new Float32Array(POOL_SIZE * itemSize),
    itemSize
  );
  attr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute(name, attr);
  return attr;
}

const aStart = makePoolAttr('aStart', 3); // world x, y, z
const aVel = makePoolAttr('aVel', 4); // vx, vy, vz, drag
const aTiming = makePoolAttr('aTiming', 4); // birthTime, lifetime, gravity, size
const aColor1 = makePoolAttr('aColor1', 4); // r1, g1, b1, trailDur (<0 = soft halo opacity)
const aColor2 = makePoolAttr('aColor2', 4); // r2, g2, b2, effect (0=clean, 1=brocade, 2=strobe, 3=halo, 4=ghost+phase, 5=fish, 6=comet+angle)
const attributes = [aStart, aVel, aTiming, aColor1, aColor2];

for (let i = 0; i < POOL_SIZE; i++) {
  aTiming.array[i * 4 + 1] = -1;
}

const uniforms = {
  uTime: {value: 0},
  uWindStrength: windUniforms.uWindStrength,
  uReflBoost: {value: 1.0},
};

const material = new THREE.ShaderMaterial({
  uniforms,
  transparent: true,
  depthWrite: false,
  depthTest: true,
  side: THREE.DoubleSide,
  forceSinglePass: true,
  // Pure additive RGB; alpha stays untouched in main pass (preserving anime's
  // water/leaf alpha masks) and switches to additive in planar water reflections.
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
  fog: false,
  vertexShader: /* glsl */ `
    attribute vec3 aStart;
    attribute vec4 aVel;
    attribute vec4 aTiming;
    attribute vec4 aColor1;
    attribute vec4 aColor2;
    uniform float uTime;
    uniform float uWindStrength;
    uniform float uReflBoost;
    varying vec3 vAt;
    varying vec3 vColor1;
    varying vec3 vColor2;
    varying float vAlpha;
    varying float vEffect;
    varying float vSampleTime;
    varying float vSeed;
    varying float vTwinkle;
    varying float vHot;

    vec3 evalPos(vec3 startP, vec3 vel, float drag, float grav, vec3 wind, float ts) {
      float expD = exp(-drag * ts);
      float carried = (1.0 - expD) / drag;
      vec3 p = startP + vel * carried;
      p.y -= 0.5 * grav * ts * ts;
      p += wind * (ts - carried) * 0.42;
      return p;
    }

    vec3 evalVel(vec3 vel, float drag, float grav, vec3 wind, float ts) {
      float expD = exp(-drag * ts);
      return vel * expD + vec3(0.0, -grav * ts, 0.0) + wind * (1.0 - expD) * 0.42;
    }

    void main() {
      float t = uTime - aTiming.x;
      float life = aTiming.y;
      float age = t / max(life, 0.001);
      if (life <= 0.0 || age < 0.0 || age > 1.0) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vAlpha = 0.0;
        return;
      }

      float drag = max(aVel.w, 0.08);
      float grav = aTiming.z;
      vec3 wind = ${WIND_DIR_GLSL} * (6.0 * uWindStrength);
      float effect = aColor2.w;
      bool isHalo = effect > 2.5 && effect < 3.5;
      bool isGhost = effect > 3.5 && effect < 4.98;
      bool isFish = effect > 4.98 && effect < 5.5;
      bool isComet = effect > 5.5;
      bool isStrobe = effect > 1.5 && effect < 2.5;
      bool isGold = (effect > 0.5 && effect < 1.5) || isComet;
      float seed = fract(sin(dot(aStart + aVel.xyz * 0.13, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      vSeed = seed;
      // Map all new motion/wave modes onto the existing 4 fragment paths
      // (zero extra fragment shader branches or instructions)
      vEffect = isHalo ? 3.0 : isGold ? 1.0 : isStrobe ? 2.0 : 0.0;
      vAt = position;
      bool head = position.z > 0.5;
      vHot = 0.0;

      // Volumetric burst flash or illuminated drifting smoke bloom
      if (isHalo) {
        if (!head) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vAlpha = 0.0;
          return;
        }
        vec3 p = evalPos(aStart, aVel.xyz, drag, grav, wind, t);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        if (mv.z > -1.0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vAlpha = 0.0;
          return;
        }
        float dist = -mv.z;
        float distFade = 1.0 - smoothstep(13000.0, 17500.0, dist);
        float softMode = aColor1.w;
        float grow = softMode < -0.001
          ? mix(0.45, 1.38, smoothstep(0.0, 0.72, age))
          : mix(0.42, 1.28, smoothstep(0.0, 0.55, age));
        float sz = aTiming.w * grow;
        mv.xy += position.xy * (sz * 0.5);
        gl_Position = projectionMatrix * mv;

        float env = softMode < -0.001
          ? smoothstep(0.0, 0.12, age) * pow(1.0 - age, 1.45) * (-softMode)
          : pow(1.0 - age, 2.3) * 0.95;
        vColor1 = mix(aColor1.rgb, aColor2.rgb, smoothstep(0.08, 0.72, age));
        vColor2 = aColor2.rgb;
        vAlpha = env * distFade;
        vSampleTime = t;
        vTwinkle = softMode < -0.001 ? 0.0 : 1.0;
        return;
      }

      // The ribbon's end is where the star was trailDur seconds ago
      float trailDur = max(aColor1.w, 0.0);
      float back = head ? 0.0 : 1.0 - position.y;
      float ts = t - back * min(t, trailDur) * (1.0 - age * 0.2);

      vec3 p = evalPos(aStart, aVel.xyz, drag, grav, wind, ts);
      vec3 velNow = evalVel(aVel.xyz, drag, grav, wind, ts);

      if (isComet) {
        // Subtle organic lateral climb arc that vanishes at pad (u=0) and break (u=1)
        float cAng = (fract(effect) / 0.94) * 6.2831853;
        float cAmp = clamp(length(aVel.xyz) * 0.042, 6.0, 18.0);
        float cu = clamp(ts / max(life, 0.001), 0.0, 1.0);
        vec3 cDir = vec3(cos(cAng), 0.0, sin(cAng));
        p += cDir * (sin(3.14159265 * cu) * cAmp);
        velNow += cDir * (cos(3.14159265 * cu) * 3.14159265 * cAmp / max(life, 0.001));
      } else if (isFish) {
        // Flying-fish / tourbillon swarm sinuous 3D swimming trajectory
        vec3 vDir = normalize(aVel.xyz + vec3(0.0, 0.001, 0.0));
        vec3 upRef = abs(vDir.y) < 0.85 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 side1 = normalize(cross(vDir, upRef));
        vec3 side2 = cross(vDir, side1);
        float fFreq = 9.5 + seed * 5.5;
        float fPh = seed * 6.2831853;
        float fEnv = smoothstep(0.08, 0.42, ts) * exp(-ts * 0.28) * 15.0;
        float fS1 = sin(ts * fFreq + fPh);
        float fC1 = cos(ts * fFreq + fPh);
        float fC2 = cos(ts * fFreq * 1.37 + fPh * 1.7);
        float fS2 = sin(ts * fFreq * 1.37 + fPh * 1.7);
        p += (side1 * fS1 + side2 * fC2) * fEnv;
        velNow += (side1 * fC1 * fFreq - side2 * fS2 * (fFreq * 1.37)) * fEnv;
      } else {
        // Coherent 1-octave wind-curl eddies on long-lived hanging curtains
        // (willows & brocades drift organically while crisp rings/peonies stay round)
        float curlMask = smoothstep(0.55, 2.2, ts) * smoothstep(2.6, 3.8, life);
        if (curlMask > 0.001) {
          float wt = aTiming.x + ts;
          vec3 q = p * 0.011 + vec3(wt * 0.24, -wt * 0.14, wt * 0.19);
          vec3 eddy = vec3(
            sin(q.y + q.z * 0.7) + 0.5 * cos(q.z * 1.4 - q.x * 0.5),
            0.35 * sin(q.x * 0.9 - q.z * 0.8),
            cos(q.x + q.y * 0.7) - 0.5 * sin(q.y * 1.3 + q.z * 0.5)
          );
          p += eddy * (curlMask * (12.0 + 9.0 * uWindStrength));
        }
      }

      vec4 mv = viewMatrix * vec4(p, 1.0);
      if (mv.z > -0.5) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vAlpha = 0.0;
        return;
      }

      // Never thinner than about a pixel and a half, far away
      float dist = -mv.z;
      if (head) {
        mv.xy += position.xy * max(aTiming.w * 0.78, min(dist * 0.0046, 34.0));
      } else {
        vec3 mvVel = mat3(viewMatrix) * velNow;
        float spd2D = length(mvVel.xy);
        vec2 dir2D = spd2D > 0.05 ? mvVel.xy / spd2D : vec2(0.0, 1.0);
        float halfWidth = max(aTiming.w * 0.3, min(dist * 0.0019, 14.0));
        mv.xy += vec2(dir2D.y, -dir2D.x) * (position.x * halfWidth);
      }
      gl_Position = projectionMatrix * mv;

      // Smooth lifetime color shift and ghost color-wave sweep
      vSampleTime = aTiming.x + ts;
      float ghostEnv = 1.0;
      if (isGhost) {
        float waveU = clamp(fract(effect) / 0.94, 0.0, 1.0);
        float waveFront = (age - 0.22) / 0.54;
        float wd = waveFront - waveU;
        float darkDip = 1.0 - 0.96 * exp(-wd * wd * 52.0);
        float reIgnite = 1.0 + 0.42 * exp(-(wd - 0.19) * (wd - 0.19) * 32.0);
        vColor1 = mix(aColor1.rgb, aColor2.rgb, smoothstep(-0.04, 0.06, wd));
        vColor2 = vColor1 * 0.72;
        ghostEnv = darkDip * reIgnite;
        vTwinkle = 1.0;
      } else {
        float shift = smoothstep(0.38, 0.86, age);
        vColor1 = mix(aColor1.rgb, aColor2.rgb, shift);
        vColor2 = aColor2.rgb;
        if (isStrobe) {
          float freq = 26.0 + seed * 18.0;
          float wave = 0.5 + 0.5 * sin(t * freq + seed * 6.2832);
          float strobe = mix(0.18, 1.62, smoothstep(0.42, 0.88, wave));
          vTwinkle = mix(1.0, strobe, smoothstep(0.2, 0.4, age));
        } else if (isFish) {
          vTwinkle = 0.82 + 0.32 * sin(t * 24.0 + seed * 31.0);
        } else {
          vTwinkle = 1.0;
        }
      }

      // Realistic pyrotechnic burn: crisp break pop, steady vivid burn through
      // full canopy bloom, then graceful ember dissolve
      // (dimmer in the first moments, all of them on top of each other)
      float pop = (1.1 + 0.8 * exp(-age * 9.0)) * mix(0.3, 1.0, smoothstep(0.0, 0.32, t));
      vHot = exp(-age * 4.5);
      float sustain = mix(1.0, 0.7, age) * smoothstep(1.0, 0.68, age);
      float brocadeFade = pow(1.0 - age, 0.72);
      float fade = isGold ? brocadeFade : sustain;
      float distFade = (1.0 - smoothstep(13000.0, 17500.0, dist))
        * mix(1.0, 0.5, smoothstep(1500.0, 8000.0, dist));
      vAlpha = pop * fade * distFade * ghostEnv * uReflBoost;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    varying vec3 vAt;
    varying vec3 vColor1;
    varying vec3 vColor2;
    varying float vAlpha;
    varying float vEffect;
    varying float vSampleTime;
    varying float vSeed;
    varying float vTwinkle;
    varying float vHot;

    float hash(float n) {
      return fract(sin(n * 127.1 + vSeed * 311.7) * 43758.5453);
    }

    void main() {
      if (vAlpha <= 0.002) discard;
      float r2 = dot(vAt.xy, vAt.xy);

      // Volumetric burst flash or soft illuminated smoke cloud
      if (vEffect > 2.5) {
        if (r2 >= 1.0) discard;
        float radial = pow(1.0 - r2, 1.9);
        float wisp = vTwinkle < 0.5
          ? (0.78 + 0.22 * sin(vAt.x * 3.8 + vSeed * 6.28) * cos(vAt.y * 3.8 - vSeed * 9.4))
          : (0.7 + 0.72 * exp(-r2 * 4.8));
        float a = radial * wisp * vAlpha;
        if (a < 0.002) discard;
        vec3 col = mix(vColor1, vec3(1.0, 0.97, 0.9), vTwinkle * exp(-r2 * 4.0) * 0.65);
        gl_FragColor = vec4(col * a, clamp(a * 0.5, 0.0, 1.0));
        return;
      }

      bool gold = vEffect > 0.5 && vEffect < 1.5;
      vec3 col;
      float a;
      if (vAt.z > 0.5) {
        // The star: a pinpoint in a glow of its own color that fades out
        // before the edge of its square. White hot only as it breaks.
        if (r2 >= 1.0) discard;
        float soft = 1.0 - r2;
        float core = exp(-r2 * 22.0);
        a = (core + 0.34 * soft * soft * soft) * vTwinkle * (gold ? 0.62 : 1.0);
        col = mix(vColor1, vec3(1.0, 0.98, 0.92), core * (0.22 + 0.55 * vHot));
      } else {
        // The ribbon: thinner, dimmer and cooler towards its end
        float ty = clamp(vAt.y, 0.0, 1.0);
        float x = vAt.x / mix(0.45, 1.0, ty);
        float side = max(0.0, 1.0 - x * x);
        a = side * side * ty * mix(ty, 1.0, gold ? 0.55 : 0.1) * 0.62;
        if (gold) {
          // Embers shed along the way, each staying where it was shed
          float n = vSampleTime * 24.0 + vSeed * 19.0;
          float f = fract(n);
          float ember = mix(hash(floor(n)), hash(floor(n) + 1.0), f * f * (3.0 - 2.0 * f));
          float flicker = 0.75 + 0.25 * sin(uTime * 23.0 + ember * 40.0);
          a *= 0.55 + 1.1 * smoothstep(0.3, 0.9, ember) * flicker;
        } else if (vEffect > 1.5) {
          a *= 0.5 * vTwinkle;
        }
        col = mix(vColor2, vColor1, pow(ty, 0.6));
      }
      a *= vAlpha;
      if (a < 0.003) discard;
      gl_FragColor = vec4(col * a, clamp(a * 0.85, 0.0, 1.0));
    }
  `,
});

const mesh = new THREE.Mesh(geometry, material);
mesh.name = 'fireworks';
mesh.frustumCulled = false;
mesh.raycast = () => {};
mesh.renderOrder = 4;
mesh.visible = false;
let simTime = 0;
let cursor = 0;
let dirtyFrom = POOL_SIZE; // the slots written since the last draw
let dirtyTo = 0;
let allDeadAt = 0;

// More than any one shell takes (test-fireworks.js)
const SHELL_ROOM = 300;
const deadAt = new Float32Array(POOL_SIZE);

// Before a shell: writes on from the first long enough run of burnt out stars,
// so none still in the sky are cut short, and draws no more than are in use
function makeRoom() {
  let run = 0;
  let found = -1;
  let last = 0;
  for (let i = 0; i < POOL_SIZE; i++) {
    if (deadAt[i] > simTime) {
      run = 0;
      last = i + 1;
    } else if (found < 0 && ++run === SHELL_ROOM) {
      found = i + 1 - SHELL_ROOM;
    }
  }
  if (found >= 0) cursor = found;
  geometry.instanceCount = last;
}

// Switch alpha blending cleanly between main pass (preserve anime alpha mask)
// and planar water reflection pass (write premultiplied spark alpha onto sky).
// Also mark pending GPU attribute uploads as consumed once WebGL draws.
mesh.onBeforeRender = (r, _s, renderCam) => {
  const isWaterRefl =
    r.getRenderTarget() !== null && renderCam !== camera && !r.xr.isPresenting;
  material.blendSrcAlpha = isWaterRefl ? THREE.OneFactor : THREE.ZeroFactor;
  uniforms.uReflBoost.value = isWaterRefl ? 1.45 : 1.0;
  dirtyFrom = POOL_SIZE;
  dirtyTo = 0;
};
scene.add(mesh);

function writeSpark(
  x,
  y,
  z,
  vx,
  vy,
  vz,
  drag,
  birth,
  life,
  gravity,
  size,
  r1,
  g1,
  b1,
  trailDur,
  r2 = r1,
  g2 = g1,
  b2 = b1,
  effect = 0
) {
  const i = cursor;
  cursor = (cursor + 1) % POOL_SIZE;
  dirtyFrom = Math.min(dirtyFrom, i);
  dirtyTo = Math.max(dirtyTo, i + 1);
  geometry.instanceCount = Math.max(geometry.instanceCount, i + 1);
  deadAt[i] = birth + life;

  const s = aStart.array;
  const i3 = i * 3;
  s[i3] = x;
  s[i3 + 1] = y;
  s[i3 + 2] = z;

  const i4 = i * 4;
  const v = aVel.array;
  v[i4] = vx;
  v[i4 + 1] = vy;
  v[i4 + 2] = vz;
  v[i4 + 3] = drag;

  const tm = aTiming.array;
  tm[i4] = birth;
  tm[i4 + 1] = life;
  tm[i4 + 2] = gravity;
  tm[i4 + 3] = size;

  const c1 = aColor1.array;
  c1[i4] = r1;
  c1[i4 + 1] = g1;
  c1[i4 + 2] = b1;
  c1[i4 + 3] = trailDur;

  const c2 = aColor2.array;
  c2[i4] = r2;
  c2[i4 + 1] = g2;
  c2[i4 + 2] = b2;
  c2[i4 + 3] = effect;

  allDeadAt = Math.max(allDeadAt, birth + life);
}

function uploadSpawned() {
  if (dirtyTo === 0) return;
  for (const attr of attributes) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(
      dirtyFrom * attr.itemSize,
      (dirtyTo - dirtyFrom) * attr.itemSize
    );
    attr.needsUpdate = true;
  }
}

const _elevParams = {WATER_LEVEL, MOUNTAIN_LEVEL};
let _cachedVenueKey = '';
let _cachedVenues = [];

export function getFireworkVenues() {
  const seed = ChillFlightLogic.WORLD_SEED | 0;
  const key = `${seed}:${Boolean(ChillFlightLogic.XMAS)}`;
  if (key === _cachedVenueKey) return _cachedVenues;
  _cachedVenueKey = key;
  _cachedVenues = buildFireworkVenues(seed, {
    waterLevel: WATER_LEVEL,
    getElev: getElevation,
    highwayCrossing: ChillFlightLogic.highwayCrossing,
    townExists: (n) =>
      Boolean(ChillFlightLogic.townAt(n, simplex, _elevParams)),
    fallsX: ChillFlightLogic.FALLS_X,
    fallsLipZ: ChillFlightLogic.FALLS_LIP_Z,
    xmasSite: ChillFlightLogic.XMAS
      ? ChillFlightLogic.xmasVillageSite(simplex, _elevParams)
      : null,
  });
  return _cachedVenues;
}

let localCycleClock = 0;
let scheduledKey = '';
let scheduledShows = [];
let manualShow = null;
let manualAge = 0;
let loggedNightKey = '';

// Transient sky, harbor-water, and village-roof glow state
let glowLevel = 0;
const glowPos = new THREE.Vector3();
const glowColor = new THREE.Color(1, 0.8, 0.4);
const _burstColor = new THREE.Color();
let ownedLightLastFrame = false;

const _camPos = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _toBurst = new THREE.Vector3();
const _white = new THREE.Color(1, 1, 1);

function currentMode() {
  return resolveFireworksMode(
    ChillFlightLogic.WORLD_SEED,
    ChillFlightLogic.FIREWORKS_PARAM,
    ChillFlightLogic.TRAFFIC_PARAM
  );
}

function formatLatLon(x, z) {
  const lon = `${(Math.abs(x) / 5000).toFixed(2)} ${x >= 0 ? 'East' : 'West'}`;
  const lat = `${(Math.abs(z) / 5000).toFixed(2)} ${z <= 0 ? 'North' : 'South'}`;
  return `${lon}, ${lat}`;
}

function resetShowFlags(show) {
  show.caughtUp = false;
  for (let i = 0; i < show.shells.length; i++) {
    show.shells[i].launched = false;
    show.shells[i].burst = false;
  }
}

function ensureNightSchedule(nightIndex, mode) {
  const seed = ChillFlightLogic.WORLD_SEED | 0;
  const key = `${seed}:${nightIndex}:${mode}:${Boolean(ChillFlightLogic.XMAS)}`;
  if (key === scheduledKey) return;
  scheduledKey = key;

  const venues = getFireworkVenues();
  const entries = scheduledVenuesForNight(venues, seed, nightIndex, mode);
  scheduledShows = entries.map(({venue, timeOffset}) => {
    const show = planFireworkShow(venue, mode, seed, nightIndex, timeOffset);
    show.caughtUp = false;
    show.lastAge = -1;
    return show;
  });

  // In `?fireworks=1` mode, if the player is far from all 8 major venues, add a
  // local show ahead so testing from remote coordinates still shows fireworks
  if (mode === FIREWORK_MODES.FORCED) {
    getCameraWorldPosition(_camPos);
    const nearAny = venues.some(
      (v) =>
        (v.x - _camPos.x) * (v.x - _camPos.x) +
          (v.z - _camPos.z) * (v.z - _camPos.z) <
        3200 * 3200
    );
    if (!nearAny) {
      camera.getWorldDirection(_fwd);
      const hLen = Math.hypot(_fwd.x, _fwd.z) || 1;
      const lx = Math.round(_camPos.x + (_fwd.x / hLen) * 950);
      const lz = Math.round(_camPos.z + (_fwd.z / hLen) * 950);
      if (ChillFlightLogic.alienAt(lx, lz, simplex) <= 0.3) {
        const localSite = {
          id: 'local_forced',
          idHash: 0x7711aabb,
          name: 'Local bay',
          x: lx,
          y: Math.max(WATER_LEVEL + 1, getElevation(lx, lz)),
          z: lz,
          kind: 'shore',
        };
        const localShow = planFireworkShow(
          localSite,
          mode,
          seed,
          nightIndex,
          0
        );
        localShow.caughtUp = false;
        localShow.lastAge = -1;
        scheduledShows.push(localShow);
      }
    }
  }
}

// Returns tonight's scheduled venue(s) and clock state for inspection/testing.
export function tonightFireworkVenues() {
  const mode = currentMode();
  const nc = nightClockState(state.worldClockNow || Date.now());
  ensureNightSchedule(nc.nightIndex, mode);
  return {
    nightIndex: nc.nightIndex,
    showAge: nc.showAge,
    inWindow: nc.inWindow,
    venues: scheduledShows.map((s) => s.site),
  };
}

// Starts a manual fireworks show at `customSite` (or nearest venue) for testing.
export function startFireworkShow(customSite = null) {
  const seed = ChillFlightLogic.WORLD_SEED | 0;
  let site = customSite;
  if (!site) {
    getCameraWorldPosition(_camPos);
    const venues = getFireworkVenues();
    let bestD2 = Infinity;
    for (let i = 0; i < venues.length; i++) {
      const v = venues[i];
      const d2 =
        (v.x - _camPos.x) * (v.x - _camPos.x) +
        (v.z - _camPos.z) * (v.z - _camPos.z);
      if (d2 < bestD2) {
        bestD2 = d2;
        site = v;
      }
    }
  }
  if (!site) return false;
  const fullSite = {
    id: site.id || 'custom',
    idHash: site.idHash || 0x12345678,
    name: site.name || site.kind || 'Custom site',
    x: site.x,
    y: site.y ?? Math.max(WATER_LEVEL + 1, getElevation(site.x, site.z)),
    z: site.z,
    kind: site.kind || 'town',
  };
  manualShow = planFireworkShow(fullSite, FIREWORK_MODES.FORCED, seed, 0, 0);
  manualShow.caughtUp = true;
  manualAge = 0;
  return true;
}

export function activeFireworkShow() {
  if (manualShow) {
    return {
      site: manualShow.site,
      age: manualAge,
      duration: manualShow.duration,
    };
  }
  if (scheduledShows.length > 0) {
    const s = scheduledShows[0];
    return {
      site: s.site,
      age: s.lastAge >= 0 ? s.lastAge : 0,
      duration: s.duration,
    };
  }
  return null;
}

function clearGlow() {
  glowLevel = 0;
  skyUniforms.uFireworkPos.value.w = 0;
  if (ownedLightLastFrame && lightningLight && !isLightningFlashing()) {
    lightningLight.intensity = 0;
    lightningLight.color.setHex(0xe0e0ff);
  }
  ownedLightLastFrame = false;
}

// Habituated close-range acoustic pressure thump (delayed by speed of sound
// to match playFireworkBurst; read by watch.js on the fireworks bench)
const THUMP_MAX = 8;
const thumpQueue = Array.from({length: THUMP_MAX}, () => ({
  at: -1,
  power: 0,
  pan: 0,
}));
let thumpWrite = 0;
let thumpLoad = 0;
let thumpVal = 0;
let thumpRoll = 0;
const _thumpOut = {strength: 0, roll: 0, load: 0};

function queueBurstThump(dist, scale, type, pan) {
  if (dist >= MAX_THUMP_DIST) return;
  const near = 1 - dist / MAX_THUMP_DIST;
  const weight = type === 'willow' || type === 'brocade' ? 1.15 : 0.9;
  const power = near * near * (scale || 1) * weight;
  if (power < 0.04) return;
  const delay = 0.04 + (dist / MAX_AUDIO_DIST) * 2.4;
  const slot = thumpQueue[thumpWrite];
  slot.at = simTime + delay;
  slot.power = power;
  slot.pan = pan;
  thumpWrite = (thumpWrite + 1) % THUMP_MAX;
}

function stepThump(delta) {
  thumpLoad *= Math.exp(-delta / 1.85);
  thumpVal *= Math.exp(-delta * 11.0);
  thumpRoll *= Math.exp(-delta * 9.5);
  for (let i = 0; i < THUMP_MAX; i++) {
    const slot = thumpQueue[i];
    if (slot.at >= 0 && simTime >= slot.at) {
      const atten = slot.power / (1 + 2.4 * thumpLoad);
      thumpLoad = Math.min(8, thumpLoad + slot.power * 1.15);
      thumpVal = Math.min(1.0, thumpVal + atten * 0.85);
      thumpRoll = THREE.MathUtils.clamp(
        thumpRoll + slot.pan * atten * 0.0028,
        -0.005,
        0.005
      );
      fireworkHaptic(atten);
      slot.at = -1;
    }
  }
}

function clearThump() {
  thumpLoad = 0;
  thumpVal = 0;
  thumpRoll = 0;
  for (let i = 0; i < THUMP_MAX; i++) thumpQueue[i].at = -1;
}

/** Returns current habituated acoustic thump state for watch.js bench feel. */
export function getFireworkThump() {
  _thumpOut.strength = thumpVal;
  _thumpOut.roll = thumpRoll;
  _thumpOut.load = thumpLoad;
  return _thumpOut;
}

function stepSingleShow(show, age, seed) {
  const site = show.site;
  const dxCam = site.x - _camPos.x;
  const dzCam = site.z - _camPos.z;
  const camDistSq = dxCam * dxCam + dzCam * dzCam;
  if (camDistSq > MAX_RENDER_DIST_SQ) {
    show.caughtUp = false;
    return;
  }

  // If the show wrapped around in frozen-clock mode, reset its shell flags
  if (show.lastAge > age + 2.0) {
    resetShowFlags(show);
  }
  show.lastAge = age;

  const shells = show.shells;
  const density = SPARK_DENSITY * showDetail(Math.sqrt(camDistSq));

  // Mid-show arrival / warp catch-up: mark old shells done without audio spam,
  // and back-date any stars from the last 5.5 s that are still hanging in the sky!
  if (!show.caughtUp) {
    show.caughtUp = true;
    if (age > 1.8) {
      for (let i = 0; i < shells.length; i++) {
        const sh = shells[i];
        if (sh.burstAt < age - 5.5) {
          sh.launched = true;
          sh.burst = true;
        } else if (sh.burstAt <= age) {
          sh.launched = true;
          sh.burst = true;
          const shellRng = mulberry32(
            mixHash(seed, show.nightIndex || 0, (site.idHash || 1) + i * 31)
          );
          makeRoom();
          emitBurstSparks(
            sh,
            simTime - (age - sh.burstAt),
            shellRng,
            writeSpark,
            density
          );
        } else if (sh.launchAt <= age) {
          sh.launched = true;
          const shellRng = mulberry32(
            mixHash(seed, show.nightIndex || 0, (site.idHash || 1) + i * 31 + 7)
          );
          makeRoom();
          emitLaunchSparks(
            sh,
            simTime - (age - sh.launchAt),
            shellRng,
            writeSpark,
            density
          );
        }
      }
    }
  }

  for (let i = 0; i < shells.length; i++) {
    const sh = shells[i];
    if (!sh.launched && age >= sh.launchAt) {
      sh.launched = true;
      if (!sh.groundOnly) {
        const launchRng = mulberry32(
          mixHash(seed, show.nightIndex || 0, (site.idHash || 1) + i * 31 + 7)
        );
        makeRoom();
        emitLaunchSparks(sh, simTime, launchRng, writeSpark, density);
        _toBurst.set(sh.padX - _camPos.x, 0, sh.padZ - _camPos.z);
        const dist = _toBurst.length();
        if (dist < MAX_AUDIO_DIST) {
          const pan =
            dist > 1 ? _camRight.dot(_toBurst.multiplyScalar(1 / dist)) : 0;
          playFireworkLaunch(dist / MAX_AUDIO_DIST, false, pan, {
            whistle: sh.whistle,
            scale: sh.scale,
          });
        }
      }
    }
    if (!sh.burst && age >= sh.burstAt) {
      sh.burst = true;
      const burstRng = mulberry32(
        mixHash(seed, show.nightIndex || 0, (site.idHash || 1) + i * 31)
      );
      makeRoom();
      emitBurstSparks(sh, simTime, burstRng, writeSpark, density);

      _toBurst.set(
        sh.burstX - _camPos.x,
        sh.burstY - _camPos.y,
        sh.burstZ - _camPos.z
      );
      const dist = _toBurst.length();

      // Update sky, harbor-water reflection, and ground glow if closer/brighter
      const curGlowDist = _camPos.distanceTo(glowPos);
      if (glowLevel < 0.12 || dist <= curGlowDist + 950) {
        const [r, g, b] = sh.palette.primary;
        _burstColor.setRGB(r, g, b);
        if (glowLevel < 0.12) {
          glowPos.set(sh.burstX, sh.burstY, sh.burstZ);
          glowColor.copy(_burstColor);
        } else {
          glowPos.lerp(_toBurst.set(sh.burstX, sh.burstY, sh.burstZ), 0.65);
          glowColor.lerp(_burstColor, 0.7);
        }
        const glowBoost = sh.groundOnly ? 0.34 : 0.76;
        glowLevel = Math.min(
          1.0,
          glowLevel * 0.48 + glowBoost * (sh.scale || 1)
        );
      }

      if (dist < MAX_AUDIO_DIST) {
        _toBurst.set(
          sh.burstX - _camPos.x,
          sh.burstY - _camPos.y,
          sh.burstZ - _camPos.z
        );
        const pan =
          dist > 1 ? _camRight.dot(_toBurst.multiplyScalar(1 / dist)) : 0;
        playFireworkBurst(dist / MAX_AUDIO_DIST, sh.crackle, false, pan, {
          type: sh.type,
          scale: sh.scale,
          audioStyle: sh.audioStyle,
          splitDelay: sh.splitDelay,
        });
        if (!sh.groundOnly) {
          queueBurstThump(dist, sh.scale, sh.type, pan);
        }
      }
    }
  }

  // Grand finale counts shows flown or driven right through, once a show
  if (!state.isFreeCamera && !state.isCrashed && !show.flownThrough) {
    const p = planeGroup.position;
    if (isInsideFireworkShow(show, age, p.x, p.y, p.z)) {
      show.flownThrough = true;
      Achievements.addProgress('grand_finale');
    }
  }
}

let up = false;
/** Whether a show is on, somewhere. */
export const fireworksUp = () => up;

export function updateFireworks(delta) {
  const mode = currentMode();
  if (mode === FIREWORK_MODES.OFF && !manualShow) {
    up = false;
    if (mesh.visible || glowLevel > 0) {
      mesh.visible = false;
      clearGlow();
      clearThump();
    }
    return;
  }

  if (state.isPaused || delta <= 0) return;

  up = false;
  simTime += delta;
  uniforms.uTime.value = simTime;
  stepThump(delta);

  const allowed = canRunFireworks({
    mode: manualShow ? FIREWORK_MODES.FORCED : mode,
    sunY: state.sunY ?? 1,
    rain: precipitation.rain || 0,
    snow: precipitation.snow || 0,
  });

  getCameraWorldPosition(_camPos);
  _camRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const seed = ChillFlightLogic.WORLD_SEED | 0;

  if (manualShow && allowed) {
    up = true;
    manualAge += delta;
    stepSingleShow(manualShow, manualAge, seed);
    if (manualAge >= manualShow.duration) {
      manualShow = null;
    }
  } else if (allowed) {
    const clockFrozen =
      !state.show &&
      (state.manualTimeOfDay !== undefined || state.daySpeedMultiplier === 0);
    const nc = nightClockState(state.worldClockNow || Date.now());
    ensureNightSchedule(nc.nightIndex, mode);

    let inWindow = nc.inWindow;
    let age = nc.showAge;
    if (clockFrozen) {
      // When the player freezes time at night (`?tod=0.92&timeSpeed=0` or the
      // pause-menu slider), keep tonight's scheduled venue(s) cycling live!
      localCycleClock = (localCycleClock + delta) % SHOW_DURATION_SEC;
      inWindow = true;
      age = localCycleClock;
    }

    if (inWindow && scheduledShows.length > 0) {
      up = true;
      const logKey = `${nc.nightIndex}:${mode}`;
      if (logKey !== loggedNightKey) {
        loggedNightKey = logKey;
        const primary = scheduledShows[0].site;
        log.info(
          `[Fireworks] Night ${nc.nightIndex} show at ${primary.name} (${scheduledShows.length} active): X = ${primary.x}, Z = ${primary.z} (${formatLatLon(primary.x, primary.z)})`
        );
      }
      for (let i = 0; i < scheduledShows.length; i++) {
        stepSingleShow(scheduledShows[i], age, seed);
      }
    }
  }

  uploadSpawned();

  // Update transient colored sky, water, and village/pier illumination
  if (glowLevel > 0.004) {
    glowLevel *= Math.exp(-0.95 * delta);
    const camDist = _camPos.distanceTo(glowPos);
    const skyAtten = Math.exp(-camDist * 0.0001);
    const nearAtten = Math.exp(-camDist * 0.00035);

    skyUniforms.uFireworkPos.value.set(
      glowPos.x,
      glowPos.y,
      glowPos.z,
      glowLevel * skyAtten * 1.08
    );
    skyUniforms.uFireworkColor.value.copy(glowColor);

    if (lightningLight && !isLightningFlashing()) {
      _toBurst.subVectors(glowPos, _camPos);
      _toBurst.y = Math.max(120, Math.abs(_toBurst.y));
      _toBurst.normalize();
      lightningLight.position.copy(_toBurst);
      lightningLight.color.copy(glowColor).lerp(_white, 0.22);
      lightningLight.intensity = glowLevel * nearAtten * 0.54;
      ownedLightLastFrame = true;
    }
  } else if (glowLevel > 0) {
    clearGlow();
  }

  mesh.visible = simTime <= allDeadAt + 0.05 && Boolean(state._enableObjects);
}

hooks.warmUps.push(async () => {
  const wasVisible = mesh.visible;
  mesh.visible = true;
  return () => {
    mesh.visible = wasVisible;
  };
});
