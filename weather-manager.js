import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {scene} from './scene.js';
import {log} from './logger.js';
import {planeGroup} from './airplane.js';
import {simplex} from './noise.js';
import {WATER_LEVEL, roadSnowUniforms, updateUrlParams} from './constants.js';
import {
  camera,
  dirLight,
  hemiLight,
  getCameraWorldPosition,
  skyUniforms,
} from './sky.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {WIND_DIR_X, WIND_DIR_Z} from './terrain-gen.js';
import {getElevation} from './terrain-geometry.js';
import {playThunder} from './sfx-events.js';
import {thunderHaptic} from './haptics.js';
import {
  BOLT,
  boltRange,
  buildLightningBolt,
  lightningBrightness,
  lightningTimeline,
} from './lightning-logic.js';
import {firstFlightWeatherWeight} from './time-of-day-logic.js';

export let lightningLight;
// The flash in progress: its timeline (lightning-logic.js), age in seconds,
// peak light and where it is (a unit vector from the camera)
let _flash = null;
const _flashDir = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _reduceMotion =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
// A storm far past the horizon on a dry night (after the Nightscape demo):
// it stays in one direction for a minute or two, flickering now and then
// with no thunder, then another may build elsewhere
const _farStorm = {
  on: false,
  angle: 0,
  until: 0,
  next: 0,
  flash: null,
  quietUntil: 0,
};
// Seconds after a distant storm before another can start
const FAR_STORM_REST_S = 240;
let _wasRaining;

export var manualCloudCover =
  ChillFlightLogic.START_CLOUD_COVER !== null &&
  ChillFlightLogic.START_CLOUD_COVER !== undefined
    ? ChillFlightLogic.START_CLOUD_COVER
    : null;
export var manualCloudHeight =
  typeof ChillFlightLogic.START_CLOUD_HEIGHT === 'number'
    ? ChillFlightLogic.START_CLOUD_HEIGHT
    : 3000.0;
export var manualCloudSpeed =
  typeof ChillFlightLogic.START_CLOUD_SPEED === 'number'
    ? ChillFlightLogic.START_CLOUD_SPEED
    : 1.0;
export var showCloudsEnabled = ChillFlightLogic.SHOW_CLOUDS;
// Pooled single-draw-call forked 3D lightning bolt (0 draw calls when idle,
// 1 tiny instanced draw call during ground strikes; reflects cleanly on water)
const MAX_BOLT_SEGS = 192;
const _boltQuad = new THREE.PlaneGeometry(1, 1);
const _boltGeo = new THREE.InstancedBufferGeometry();
_boltGeo.index = _boltQuad.index;
_boltGeo.setAttribute('position', _boltQuad.attributes.position);
_boltGeo.setAttribute('uv', _boltQuad.attributes.uv);
_boltGeo.instanceCount = 0;

function makeBoltAttr(name, itemSize) {
  const attr = new THREE.InstancedBufferAttribute(
    new Float32Array(MAX_BOLT_SEGS * itemSize),
    itemSize
  );
  attr.setUsage(THREE.DynamicDrawUsage);
  _boltGeo.setAttribute(name, attr);
  return attr;
}
const _boltA = makeBoltAttr('aSegA', 3);
const _boltB = makeBoltAttr('aSegB', 3);
const _boltMeta = makeBoltAttr('aMeta', 4); // width, forkOrder, prog0, prog1

const _boltUniforms = {
  uIntensity: {value: 0},
  uReveal: {value: 1},
  uReflBoost: {value: 1},
};

const _boltMat = new THREE.ShaderMaterial({
  uniforms: _boltUniforms,
  transparent: true,
  depthWrite: false,
  depthTest: true,
  side: THREE.DoubleSide,
  forceSinglePass: true,
  // The brightest wins where segments meet, so the joints don't add up to
  // a string of beads
  blending: THREE.CustomBlending,
  blendEquation: THREE.MaxEquation,
  blendEquationAlpha: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
  fog: false,
  vertexShader: /* glsl */ `
    attribute vec3 aSegA;
    attribute vec3 aSegB;
    attribute vec4 aMeta;
    uniform float uReflBoost;
    varying vec2 vAt; // across, and along from A, in glow radii
    varying float vLen;
    varying float vPower;
    varying float vProg;
    varying float vDistFade;

    void main() {
      vec4 mvA = viewMatrix * vec4(aSegA, 1.0);
      vec4 mvB = viewMatrix * vec4(aSegB, 1.0);
      float dist = max(-0.5 * (mvA.z + mvB.z), 1.0);
      vec2 seg = mvB.xy - mvA.xy;
      float len = length(seg);
      vec2 dir = len > 0.001 ? seg / len : vec2(0.0, -1.0);

      // A thin channel (a pixel or two far off) in a soft glow. The finest
      // twigs get fainter rather than thinner, or they'd break into dots.
      float radius = max(26.0, dist * 0.014) * max(aMeta.x, 0.8);
      float along = uv.y * (len + 2.0 * radius) - radius;
      vec4 mv = mix(mvA, mvB, clamp(along / max(len, 0.001), 0.0, 1.0));
      mv.xy = mvA.xy + dir * along + vec2(dir.y, -dir.x) * position.x * 2.0 * radius;
      gl_Position = projectionMatrix * mv;
      // (behind the camera: off the screen)
      if (mvA.z > -1.0 || mvB.z > -1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

      vAt = vec2(position.x * 2.0, along / radius);
      vLen = len / radius;
      vPower = min(1.0, aMeta.x * 1.2);
      vProg = mix(aMeta.z, aMeta.w, uv.y);
      vDistFade = (1.0 - smoothstep(4500.0, 7200.0, dist)) * uReflBoost;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uIntensity;
    uniform float uReveal;
    varying vec2 vAt;
    varying float vLen;
    varying float vPower;
    varying float vProg;
    varying float vDistFade;

    void main() {
      // Distance to the segment itself, so its ends are round and the next
      // one carries straight on
      float past = max(max(-vAt.y, vAt.y - vLen), 0.0);
      float r2 = vAt.x * vAt.x + past * past;
      if (r2 >= 1.0) discard;
      float core = exp(-r2 * 110.0);
      float glow = exp(-r2 * 9.0) * 0.34 * (1.0 - r2);
      float shown = 1.0 - smoothstep(uReveal - 0.04, uReveal + 0.06, vProg);
      // It comes out of the cloud, with no sharp top end
      shown *= smoothstep(0.0, 0.3, vProg);
      float power = min(uIntensity, 1.45) * vPower;
      float a = shown * power * vDistFade;
      vec3 col = vec3(0.92, 0.95, 1.0) * core * 1.5 + vec3(0.5, 0.6, 1.0) * glow;
      gl_FragColor = vec4(col * a, min((core + glow) * a, 1.0));
    }
  `,
});

const _boltMesh = new THREE.Mesh(_boltGeo, _boltMat);
_boltMesh.name = 'lightningBolt';
_boltMesh.frustumCulled = false;
_boltMesh.raycast = () => {};
_boltMesh.renderOrder = 5;
_boltMesh.visible = false;
_boltMesh.onBeforeRender = (r, _s, renderCam) => {
  const isWaterRefl =
    r.getRenderTarget() !== null && renderCam !== camera && !r.xr.isPresenting;
  _boltMat.blendSrcAlpha = isWaterRefl ? THREE.OneFactor : THREE.ZeroFactor;
  _boltUniforms.uReflBoost.value = isWaterRefl ? 1.55 : 1.0;
};
scene.add(_boltMesh);

const _boltCamPos = new THREE.Vector3();

function spawnBoltGeometry(distance, angle, close) {
  const camPos = getCameraWorldPosition(_boltCamPos);
  const horizDist = boltRange(distance, close);
  const dirX = Math.cos(angle);
  const dirZ = Math.sin(angle);
  const rightX = -dirZ;
  const rightZ = dirX;
  const bx = camPos.x + dirX * horizDist;
  const bz = camPos.z + dirZ * horizDist;
  const groundY = Math.max(WATER_LEVEL, getElevation(bx, bz));
  const cloudY =
    typeof manualCloudHeight === 'number' ? manualCloudHeight : 3000.0;
  const topY = Math.min(
    cloudY + 120,
    Math.max(groundY + 1150, camPos.y + 1850)
  );
  const botY = groundY - 35;

  const segs = buildLightningBolt(Math.random, {
    topY,
    botY,
    maxSegs: MAX_BOLT_SEGS,
  });
  const arrA = _boltA.array;
  const arrB = _boltB.array;
  const arrM = _boltMeta.array;
  const count = Math.min(segs.length, MAX_BOLT_SEGS);
  for (let i = 0; i < count; i++) {
    const s = segs[i];
    const i3 = i * 3;
    arrA[i3] = bx + rightX * s.x0 + dirX * s.z0;
    arrA[i3 + 1] = s.y0;
    arrA[i3 + 2] = bz + rightZ * s.x0 + dirZ * s.z0;
    arrB[i3] = bx + rightX * s.x1 + dirX * s.z1;
    arrB[i3 + 1] = s.y1;
    arrB[i3 + 2] = bz + rightZ * s.x1 + dirZ * s.z1;
    const i4 = i * 4;
    arrM[i4] = s.width;
    arrM[i4 + 1] = s.fork;
    arrM[i4 + 2] = s.prog0;
    arrM[i4 + 3] = s.prog1;
  }
  _boltGeo.instanceCount = count;
  _boltA.needsUpdate = true;
  _boltB.needsUpdate = true;
  _boltMeta.needsUpdate = true;
}

// Start a lightning flash: distance 0..1 (overhead to far off), angle its
// compass direction in radians; close draws a ground strike's bolt nearby,
// which is rare. Also handy from the console for testing.
export function flashLightning(
  distance = Math.random(),
  angle = Math.random() * Math.PI * 2,
  close = Math.random() < 1 / BOLT.CLOSE_ONE_IN
) {
  if (!lightningLight) return;
  // Near strikes light the sky from high up, far ones from low down
  _flashDir
    .set(Math.cos(angle), 0.9 - distance * 0.7, Math.sin(angle))
    .normalize();
  const timeline = lightningTimeline(Math.random, !!_reduceMotion?.matches);
  _flash = {
    timeline,
    age: 0,
    peak: (1.5 + Math.random()) * (1 - distance * 0.5),
    sky: 1 - distance * 0.5,
    // (Low has no bolts: their shader isn't warmed up there)
    hasBolt: timeline.ground && state.SEGMENTS > 20,
    leaderDur: timeline.strokes[0]?.t || 0.1,
  };
  if (_flash.hasBolt) {
    spawnBoltGeometry(distance, angle, close);
  } else {
    _boltMesh.visible = false;
  }
  lightningLight.position.copy(_flashDir);
  lightningLight.color.setHSL(0.6, 0.2, 0.8 + Math.random() * 0.2); // Cool white/blue
  skyUniforms.uFlash.value.set(_flashDir.x, _flashDir.y, _flashDir.z, 0);
  // Thunder from the side the flash is on
  _camRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  playThunder(distance, false, _camRight.dot(_flashDir));
  thunderHaptic(distance);
}

export function isLightningFlashing() {
  return _flash !== null;
}

// Start a distant storm toward angle (radians, as flashLightning), flashing
// right away; for testing from the console
export function startFarStorm(angle = Math.random() * Math.PI * 2) {
  const now = performance.now() / 1000;
  Object.assign(_farStorm, {on: true, angle, until: now + 120, next: now});
}

// Distant storms: only at night, with no rain or snow here and the stars
// mostly out. The glow is uFarStorm in sky.frag.glsl.
function updateFarStorm(delta) {
  const fs = _farStorm;
  const u = skyUniforms.uFarStorm.value;
  const now = performance.now() / 1000;
  const allowed =
    state.sunY < -0.15 &&
    _rainLevel < 0.05 &&
    _snowLevel < 0.05 &&
    skyUniforms.uCloudDensity.value < 0.75;
  if (!fs.on) {
    u.w = 0;
    // About one a minute of dry night, so on about half the nights (night
    // lasts about a minute of the 6 minute day)
    // A few minutes' rest after each storm, so a night held from the pause
    // menu (time-of-day-logic.js) gets one now and then, not one after
    // another; the next night of the 6 minute day is that far off anyway
    if (allowed && now >= fs.quietUntil && Math.random() < delta / 60) {
      fs.on = true;
      fs.angle = Math.random() * Math.PI * 2;
      fs.until = now + 60 + Math.random() * 120;
      fs.next = now + 1 + Math.random() * 3;
      fs.flash = null;
    }
    return;
  }
  if (fs.flash) {
    fs.flash.age += delta;
    u.w =
      Math.min(lightningBrightness(fs.flash.tl, fs.flash.age, delta), 1) *
      fs.flash.peak;
    if (fs.flash.age >= fs.flash.tl.dur) fs.flash = null;
  } else {
    u.w = 0;
    if (!allowed || now > fs.until) {
      fs.on = false;
      fs.quietUntil = now + FAR_STORM_REST_S;
    } else if (now >= fs.next) {
      // Each flash lights a slightly different part of the storm
      const a = fs.angle + (Math.random() - 0.5) * 0.25;
      u.set(Math.cos(a), 0.08 + Math.random() * 0.08, Math.sin(a), 0);
      fs.flash = {
        tl: lightningTimeline(Math.random, !!_reduceMotion?.matches, true),
        age: 0,
        peak: 0.5 + Math.random() * 0.7,
      };
      fs.next = now + 3 + Math.random() * 12;
    }
  }
}

// --- WEATHER SYSTEM ---
export var weatherType = ChillFlightLogic.START_WEATHER
  ? ChillFlightLogic.START_WEATHER
  : 'auto'; // 'auto', 'none', 'snow', 'rain'
export var snowParticles = null;
export var rainParticles = null;

// Scale particles based on quality
var _initPresetForWeather =
  ChillFlightLogic.GRAPHICS_PRESET ||
  localStorage.getItem('chill_flight_graphics_preset');
var _savedQualityForWeather = localStorage.getItem('chill_flight_quality');
var _isLowPresetForWeather =
  _initPresetForWeather === 'low' ||
  (!_initPresetForWeather &&
    _savedQualityForWeather &&
    parseInt(_savedQualityForWeather) <= 20);
var WEATHER_PARTICLE_COUNT = _isLowPresetForWeather ? 1500 : 5000;
var WEATHER_RANGE = 500;
// Particle opacity at full rain and full snow (the rain and snow modes)
const RAIN_FULL = 0.5;
const SNOW_FULL = 0.8;
const RAIN_EASE_SECONDS = 6;
const SNOW_EASE_SECONDS = 8;
// Eased precipitation, in particle opacity
let _rainLevel = 0;
let _snowLevel = 0;
if (ChillFlightLogic.START_WEATHER === 'rain' && !_isLowPresetForWeather) {
  roadSnowUniforms.uRoadWet.value = 1;
  roadSnowUniforms.uRoadRain.value = 1;
}
// What is falling around the camera, 0 to 1 of full rain and full snow
// (after fading out above the clouds), for sound, turbulence and the HUD
export const precipitation = {rain: 0, snow: 0};

function showParticles(points, amount, fullOpacity) {
  const k = Math.sqrt(Math.min(1, amount));
  points.material.opacity = fullOpacity * k;
  points.material.uniforms.uOpacity.value =
    fullOpacity * k * points.userData.strength;
  points.geometry.instanceCount = Math.ceil(points.userData.count * k);
  // Hide when completely transparent to save the draw
  points.visible = amount >= 0.002;
}

// Rain and snow are one draw call each: every drop or flake is a small quad
// (an instance) whose fall, wrap around the camera, flutter and motion streak
// are all worked out in the vertex shader, so the CPU only moves a clock.
//
// Each quad is drawn as a capsule from where the drop is to where it was a
// moment ago as the camera saw it (its fall minus the camera's own motion),
// so rain slants toward you in flight and stands straight when parked, and
// snow smears a little at speed. Widths are in world units but never thinner
// than about a pixel (thinner ones fade instead, so far drops don't
// shimmer) and flakes never grow past a few pixels right by the camera.
const weatherUniforms = {
  cameraPos: {value: new THREE.Vector3()},
  cameraVel: {value: new THREE.Vector3()},
  range: {value: WEATHER_RANGE},
  resolution: {value: new THREE.Vector2(1, 1)},
  // Drawing-buffer pixels per CSS pixel
  pxScale: {value: 1},
  light: {value: 1},
  sunDir: skyUniforms.sunDirection,
  sunColor: {value: new THREE.Color(1, 0.96, 0.88)},
  skyColor: {value: new THREE.Color(0.65, 0.78, 0.95)},
  sunDirect: {value: 0.8},
};
const _lastCamPos = new THREE.Vector3();
let _haveLastCamPos = false;
const _camVelRaw = new THREE.Vector3();
const _camWorldPos = new THREE.Vector3();
const _bufferSize = new THREE.Vector2();
const _windDir = new THREE.Vector2(WIND_DIR_X, WIND_DIR_Z).normalize();

const WEATHER_VERTEX = /* glsl */ `
  attribute vec3 aPos;
  attribute vec4 aVel;
  uniform float uTime;
  uniform vec3 uCamPos;
  uniform vec3 uCamVel;
  uniform float uRange;
  uniform vec2 uResolution;
  uniform float uPxScale;
  uniform float uLight;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  uniform float uSunDirect;
  // Seconds of motion a streak shows
  uniform float uExposure;
  // World width, and the narrowest and widest it's drawn, in CSS pixels
  uniform float uWidth;
  uniform float uMinPx;
  uniform float uMaxPx;
  // Longest streak, as a fraction of the screen height
  uniform float uMaxLen;
  // Flutter, in world units
  uniform float uSway;
  // Fade in from the camera between these distances
  uniform vec2 uNear;
  varying vec2 vLocal;
  varying float vLen;
  varying float vR;
  varying float vAlpha;
  varying vec3 vLightTint;
  void main() {
    float seed = aVel.w;
    bool snowFx = uSway > 0.0;
    vec3 p = aPos + aVel.xyz * uTime;
    vec3 swayVel = vec3(0.0);
    if (uSway > 0.0) {
      float a = uTime * (0.9 + seed * 0.8) + seed * 40.0;
      float b = uTime * (0.7 + seed * 0.6) + seed * 17.0;
      p.x += uSway * sin(a);
      p.z += uSway * cos(b);
      swayVel = vec3(
        uSway * cos(a) * (0.9 + seed * 0.8),
        0.0,
        -uSway * sin(b) * (0.7 + seed * 0.6)
      );
    }

    // Nested depth boxes (adapted from wobble-fx snow/flakes.mjs): ~24% of
    // snow flakes wrap in a tighter foreground box for stronger parallax up
    // close (skiing, slow passes) without adding any extra instances.
    float boxSpan = snowFx && seed > 0.76 ? 135.0 : uRange;
    vec3 halfBox = vec3(boxSpan * 0.5);
    vec3 rel = mod(p - uCamPos + halfBox, boxSpan) - halfBox;
    vec3 world = uCamPos + rel;
    if (snowFx) {
      // Coherent wind eddy swirl so neighboring flakes drift together
      vec3 swirl = vec3(
        sin(world.z * 0.031 + uTime * 0.72 + world.y * 0.018),
        0.45 * sin(world.x * 0.027 + uTime * 0.58 + 1.9),
        cos(world.x * 0.031 + uTime * 0.66 + 3.7)
      );
      world += swirl * 2.4;
      rel = world - uCamPos;
    }
    vec3 seen = aVel.xyz + swayVel - uCamVel;

    vec4 head = projectionMatrix * viewMatrix * vec4(world, 1.0);
    vec4 tail = projectionMatrix * viewMatrix * vec4(world - seen * uExposure, 1.0);
    if (head.w < 0.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAlpha = 0.0;
      vLightTint = vec3(uLight);
      return;
    }
    if (tail.w < 0.5) tail = head;

    vec2 halfRes = 0.5 * uResolution;
    vec2 sH = head.xy / head.w * halfRes;
    vec2 sT = tail.xy / tail.w * halfRes;
    vec2 d = sH - sT;
    float len = length(d);
    float maxLen = uMaxLen * uResolution.y;
    if (len > maxLen) {
      sT = sH - d / len * maxLen;
      len = maxLen;
    }
    vec2 n = len > 0.001 ? d / len : vec2(0.0, 1.0);
    vec2 side = vec2(-n.y, n.x);

    // Width on screen, flakes a little varied in size (near-box flakes slightly finer)
    float sizeRand = fract(seed * 7.13);
    float size = uWidth * (snowFx && seed > 0.76 ? (0.45 + 0.55 * sizeRand * sizeRand) : (0.6 + 0.8 * sizeRand));
    float px = size * projectionMatrix[1][1] * halfRes.y / head.w;
    float minPx = max(uMinPx * uPxScale, 1.0);
    float w = clamp(px, minPx, uMaxPx * uPxScale);
    float r = 0.5 * w;

    // position.xy: x across (-0.5..0.5), y along (-0.5 tail .. 0.5 head)
    float along = position.y + 0.5;
    vec2 s = mix(sT - n * r, sH + n * r, along) + side * position.x * 2.0 * r;
    gl_Position = vec4(s / halfRes * head.w, head.z, head.w);

    vLocal = vec2(position.x * 2.0 * r, along * (len + 2.0 * r) - r);
    vLen = len;
    vR = r;
    float dist = length(rel);
    float alpha = min(1.0, px / minPx) *
      smoothstep(uNear.x, uNear.y, head.w) *
      (1.0 - smoothstep(0.38 * boxSpan, 0.5 * boxSpan, dist));

    if (snowFx) {
      // Exposure-conserving smear dimming only for genuinely long speed streaks
      float spread = 1.0 / (1.0 + 0.18 * max(0.0, len / max(w, 1.0) - 1.5));
      // Tumbling flat flake: gentle alpha flutter plus occasional sunlit glint
      float turned = abs(sin(uTime * (1.7 + 3.4 * seed) + seed * 37.0));
      float flash = pow(turned, 24.0) * step(0.66, fract(seed * 13.7)) * 1.25 * uSunDirect;
      alpha *= spread * (0.76 + 0.32 * turned);

      // Henyey-Greenstein forward scattering (wobble-fx airborne.mjs): warm
      // golden backlight toward a low sun, crisp sky-lit white away from it.
      vec3 ray = rel / max(dist, 0.001);
      float toward = dot(ray, uSunDir);
      float g = 0.68;
      float denom = max(0.08, 1.0 + g * g - 2.0 * g * toward);
      float phase = min(1.45, (1.0 - g * g) / (denom * sqrt(denom)) * 0.16 + 0.22);
      float lowSun = smoothstep(-0.04, 0.35, uSunDir.y) * (1.0 - smoothstep(0.28, 0.65, uSunDir.y));
      vec3 backTint = mix(vec3(0.95, 0.97, 1.04), vec3(1.16, 0.93, 0.68), lowSun * smoothstep(0.25, 0.92, toward));
      vec3 direct = uSunColor * backTint * phase * uSunDirect;
      vec3 ambient = mix(vec3(uLight), uSkyColor * (0.90 + 0.28 * uLight), 0.38);
      vLightTint = (ambient * 0.88 + direct * 0.66) * (0.95 + flash);
    } else {
      vLightTint = vec3(uLight);
    }
    vAlpha = alpha;
  }
`;

const WEATHER_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  // 0: a soft dot (snow); 1: brighter toward the falling end (rain)
  uniform float uHeadBias;
  varying vec2 vLocal;
  varying float vLen;
  varying float vR;
  varying float vAlpha;
  varying vec3 vLightTint;
  void main() {
    float beyond = max(0.0, max(-vLocal.y, vLocal.y - vLen));
    float d = length(vec2(beyond, vLocal.x)) / max(vR, 0.001);
    if (d >= 1.0) discard;
    float soft = 1.0 - d * d;
    float t = clamp(vLocal.y / max(vLen, 0.001), 0.0, 1.0);
    float body = mix(1.0, 0.25 + 0.75 * t, uHeadBias);
    gl_FragColor = vec4(uColor * vLightTint, uOpacity * vAlpha * soft * body);
  }
`;

function buildPrecipitation(count, makeVelocity, look) {
  const geometry = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.attributes.position);
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count * 4);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * WEATHER_RANGE;
    pos[i * 3 + 1] = (Math.random() - 0.5) * WEATHER_RANGE;
    pos[i * 3 + 2] = (Math.random() - 0.5) * WEATHER_RANGE;
    makeVelocity(v);
    // Blown along the same wind the trees lean in
    v.x += _windDir.x * look.wind;
    v.z += _windDir.y * look.wind;
    vel[i * 4] = v.x;
    vel[i * 4 + 1] = v.y;
    vel[i * 4 + 2] = v.z;
    vel[i * 4 + 3] = Math.random();
  }
  geometry.setAttribute('aPos', new THREE.InstancedBufferAttribute(pos, 3));
  geometry.setAttribute('aVel', new THREE.InstancedBufferAttribute(vel, 4));
  geometry.instanceCount = count;

  const uniforms = {
    uTime: {value: 0},
    uCamPos: weatherUniforms.cameraPos,
    uCamVel: weatherUniforms.cameraVel,
    uRange: weatherUniforms.range,
    uResolution: weatherUniforms.resolution,
    uPxScale: weatherUniforms.pxScale,
    uLight: weatherUniforms.light,
    uSunDir: weatherUniforms.sunDir,
    uSunColor: weatherUniforms.sunColor,
    uSkyColor: weatherUniforms.skyColor,
    uSunDirect: weatherUniforms.sunDirect,
    uOpacity: {value: 0},
    uColor: {value: new THREE.Color(look.color)},
    uExposure: {value: look.exposure},
    uWidth: {value: look.width},
    uMinPx: {value: look.minPx},
    uMaxPx: {value: look.maxPx},
    uMaxLen: {value: look.maxLen},
    uSway: {value: look.sway},
    uNear: {value: new THREE.Vector2(look.near[0], look.near[1])},
    uHeadBias: {value: look.headBias},
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WEATHER_VERTEX,
    fragmentShader: WEATHER_FRAGMENT,
    transparent: true,
    depthWrite: false,
    // The quad's winding follows the streak's direction on screen
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  material.opacity = 0;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 3;
  mesh.userData.count = count;
  mesh.userData.skipWaterReflection = true;
  // Opacity at full rain or snow is RAIN_FULL or SNOW_FULL times this
  mesh.userData.strength = look.strength;
  mesh.onBeforeRender = (renderer) => {
    renderer.getDrawingBufferSize(_bufferSize);
    weatherUniforms.resolution.value.copy(_bufferSize);
    weatherUniforms.pxScale.value = renderer.getPixelRatio();
  };
  scene.add(mesh);
  return mesh;
}

function initWeather() {
  // Snow: gentle drift and slow fall, small soft flakes that flutter
  snowParticles = buildPrecipitation(
    WEATHER_PARTICLE_COUNT,
    (v) =>
      v.set(
        (Math.random() - 0.5) * 15,
        -(Math.random() * 25 + 30),
        (Math.random() - 0.5) * 15
      ),
    {
      color: 0xf4f7ff,
      strength: 1.2,
      wind: 10,
      exposure: 0.003,
      width: 1.4,
      minPx: 1.4,
      maxPx: 7,
      maxLen: 0.01,
      sway: 1.6,
      near: [1.5, 6],
      headBias: 0,
    }
  );
  // Rain: fast fall, minimal horizontal drift, thin streaks
  rainParticles = buildPrecipitation(
    WEATHER_PARTICLE_COUNT,
    (v) =>
      v.set(
        (Math.random() - 0.5) * 5,
        -(Math.random() * 200 + 250),
        (Math.random() - 0.5) * 5
      ),
    {
      color: 0xdde6f0,
      strength: 1.3,
      wind: 55,
      exposure: 0.04,
      width: 0.3,
      minPx: 1,
      maxPx: 1.8,
      maxLen: 0.12,
      sway: 0,
      near: [6, 20],
      headBias: 1,
    }
  );
  if (!lightningLight) {
    lightningLight = new THREE.DirectionalLight(0xe0e0ff, 0);
    scene.add(lightningLight);
  }

  // Bind UI
  const weatherSelect = document.getElementById('weather-select');
  if (weatherSelect) {
    weatherSelect.value = weatherType;
    weatherSelect.addEventListener('change', (e) => {
      weatherType = e.target.value;
      if (weatherType !== 'auto') {
        updateUrlParams({weather: weatherType});
      } else {
        updateUrlParams({}, ['weather']);
      }
      log.info(`Weather changed to: ${weatherType}`);
    });
  }

  // Bind Clouds UI
  const debugCloudsToggle = document.getElementById('debug-clouds-toggle');
  if (debugCloudsToggle) {
    debugCloudsToggle.checked = showCloudsEnabled;
    debugCloudsToggle.addEventListener('change', (e) => {
      showCloudsEnabled = e.target.checked;
      if (skyUniforms) {
        skyUniforms.uShowClouds.value = showCloudsEnabled;
      }
    });
  }

  const debugCloudCoverSlider = document.getElementById(
    'debug-cloud-cover-slider'
  );
  const debugCloudAutoToggle = document.getElementById(
    'debug-cloud-auto-toggle'
  );
  const debugCloudCoverVal = document.getElementById('debug-cloud-cover-val');

  if (debugCloudCoverSlider) {
    if (manualCloudCover !== null) {
      debugCloudCoverSlider.value = manualCloudCover;
      if (debugCloudAutoToggle) debugCloudAutoToggle.checked = false;
      if (debugCloudCoverVal)
        debugCloudCoverVal.textContent = manualCloudCover.toFixed(2);
    } else {
      if (debugCloudAutoToggle) debugCloudAutoToggle.checked = true;
      if (debugCloudCoverVal) debugCloudCoverVal.textContent = 'Auto';
    }

    debugCloudCoverSlider.addEventListener('input', (e) => {
      manualCloudCover = parseFloat(e.target.value);
      state.snapEnvironment = true;
      if (debugCloudAutoToggle) debugCloudAutoToggle.checked = false;
      if (debugCloudCoverVal)
        debugCloudCoverVal.textContent = manualCloudCover.toFixed(2);
    });
  }

  if (debugCloudAutoToggle) {
    debugCloudAutoToggle.addEventListener('change', (e) => {
      state.snapEnvironment = true;
      if (e.target.checked) {
        manualCloudCover = null;
        if (debugCloudCoverVal) debugCloudCoverVal.textContent = 'Auto';
      } else {
        manualCloudCover = parseFloat(
          debugCloudCoverSlider ? debugCloudCoverSlider.value : 0.5
        );
        if (debugCloudCoverVal)
          debugCloudCoverVal.textContent = manualCloudCover.toFixed(2);
      }
    });
  }

  // Cloud mood: force one of the moods, or step the cloud day to preview
  // other days' moods (and, in the anime style, their horizon towers)
  const debugCloudMoodSelect = document.getElementById(
    'debug-cloud-mood-select'
  );
  if (debugCloudMoodSelect) {
    for (const name of ChillFlightLogic.CLOUD_MOOD_NAMES) {
      const option = document.createElement('option');
      option.value = name;
      option.textContent = name[0].toUpperCase() + name.slice(1);
      debugCloudMoodSelect.append(option);
    }
    debugCloudMoodSelect.value = state.cloudMoodOverride ?? 'auto';
    debugCloudMoodSelect.addEventListener('change', (e) => {
      const mood = e.target.value === 'auto' ? null : e.target.value;
      state.cloudMoodOverride = mood;
      state.snapEnvironment = true;
      updateUrlParams({cloudMood: mood});
    });
  }
  for (const [id, step] of [
    ['debug-cloud-day-prev', -1],
    ['debug-cloud-day-next', 1],
  ]) {
    document.getElementById(id)?.addEventListener('click', () => {
      state.cloudDayOffset += step;
      state.snapEnvironment = true;
      updateUrlParams({
        cloudDay: state.cloudDayOffset !== 0 ? state.cloudDayOffset : null,
      });
    });
  }

  const debugCloudHeightSlider = document.getElementById(
    'debug-cloud-height-slider'
  );
  const debugCloudHeightVal = document.getElementById('debug-cloud-height-val');
  if (debugCloudHeightSlider) {
    debugCloudHeightSlider.value = manualCloudHeight;
    if (debugCloudHeightVal)
      debugCloudHeightVal.textContent = `${Math.round(manualCloudHeight)}m`;
    debugCloudHeightSlider.addEventListener('input', (e) => {
      manualCloudHeight = parseFloat(e.target.value);
      if (debugCloudHeightVal)
        debugCloudHeightVal.textContent = `${Math.round(manualCloudHeight)}m`;
      if (skyUniforms && skyUniforms.uCloudHeight) {
        skyUniforms.uCloudHeight.value = manualCloudHeight;
      }
    });
  }

  const debugCloudSpeedSlider = document.getElementById(
    'debug-cloud-speed-slider'
  );
  const debugCloudSpeedVal = document.getElementById('debug-cloud-speed-val');
  if (debugCloudSpeedSlider) {
    debugCloudSpeedSlider.value = manualCloudSpeed;
    if (debugCloudSpeedVal)
      debugCloudSpeedVal.textContent = `${manualCloudSpeed.toFixed(1)}x`;
    debugCloudSpeedSlider.addEventListener('input', (e) => {
      manualCloudSpeed = parseFloat(e.target.value);
      if (debugCloudSpeedVal)
        debugCloudSpeedVal.textContent = `${manualCloudSpeed.toFixed(1)}x`;
    });
  }
}

export function cycleWeather() {
  const modes = ['auto', 'none', 'rain', 'snow'];
  const nextIndex = (modes.indexOf(weatherType) + 1) % modes.length;
  weatherType = modes[nextIndex];
  const weatherSelect = document.getElementById('weather-select');
  if (weatherSelect) {
    weatherSelect.value = weatherType;
  }
  if (weatherType !== 'auto') {
    updateUrlParams({weather: weatherType});
  } else {
    updateUrlParams({}, ['weather']);
  }
  log.info(`Weather cycled to: ${weatherType}`);
}

export function applyScriptedWeather({
  clouds,
  weather,
  cloudHeight,
  cloudSpeed,
} = {}) {
  if (clouds !== undefined) {
    if (clouds === null) {
      showCloudsEnabled = true;
      manualCloudCover = null;
    } else if (typeof clouds === 'number') {
      showCloudsEnabled = true;
      manualCloudCover = Math.max(0, Math.min(1, clouds));
    } else {
      const s = String(clouds).trim().toLowerCase();
      if (['none', 'false', 'off'].includes(s)) {
        showCloudsEnabled = false;
        manualCloudCover = 0.0;
      } else if (s === 'auto') {
        showCloudsEnabled = true;
        manualCloudCover = null;
      } else if (s === 'clear') {
        showCloudsEnabled = true;
        manualCloudCover = 0.0;
      } else if (s === 'scattered') {
        showCloudsEnabled = true;
        manualCloudCover = 0.3;
      } else if (s === 'broken') {
        showCloudsEnabled = true;
        manualCloudCover = 0.6;
      } else if (s === 'overcast') {
        showCloudsEnabled = true;
        manualCloudCover = 1.0;
      } else {
        const n = parseFloat(s);
        if (!isNaN(n)) {
          showCloudsEnabled = true;
          manualCloudCover = Math.max(0, Math.min(1, n));
        }
      }
    }
    if (skyUniforms?.uShowClouds) {
      skyUniforms.uShowClouds.value = showCloudsEnabled;
    }
  }
  if (weather !== undefined && weather !== null && weather !== '') {
    const w = String(weather).trim().toLowerCase();
    weatherType = w === 'clear' ? 'none' : w;
    if (weatherType === 'none') {
      _rainLevel = 0;
      _snowLevel = 0;
      precipitation.rain = 0;
      precipitation.snow = 0;
      roadSnowUniforms.uRoadWet.value = 0;
      roadSnowUniforms.uRoadRain.value = 0;
    } else if (weatherType === 'rain') {
      _rainLevel = RAIN_FULL;
      _snowLevel = 0;
      roadSnowUniforms.uRoadWet.value = 1;
      roadSnowUniforms.uRoadRain.value = 1;
    } else if (weatherType === 'snow') {
      _snowLevel = SNOW_FULL;
      _rainLevel = 0;
      roadSnowUniforms.uRoadRain.value = 0;
    }
  }
  if (typeof cloudHeight === 'number' && !isNaN(cloudHeight)) {
    manualCloudHeight = Math.max(500, Math.min(10000, cloudHeight));
    if (skyUniforms?.uCloudHeight) {
      skyUniforms.uCloudHeight.value = manualCloudHeight;
    }
  }
  if (typeof cloudSpeed === 'number' && !isNaN(cloudSpeed)) {
    manualCloudSpeed = Math.max(0, Math.min(20, cloudSpeed));
  }
}

export function updateWeather(delta) {
  if (!snowParticles || !rainParticles) return;

  // Optimization: Skip entire weather simulation and hide particles on Low graphics
  if (state.SEGMENTS <= 20) {
    snowParticles.visible = false;
    rainParticles.visible = false;
    _boltMesh.visible = false;
    snowParticles.material.opacity = 0;
    rainParticles.material.opacity = 0;
    precipitation.rain = 0;
    precipitation.snow = 0;
    roadSnowUniforms.uRoadSnow.value = 0;
    roadSnowUniforms.uRoadWet.value = 0;
    roadSnowUniforms.uRoadRain.value = 0;
    return;
  }

  let targetSnowOpacity = 0;
  let targetRainOpacity = 0;

  // Determine target opacities based on active mode
  if (weatherType === 'snow') {
    targetSnowOpacity = SNOW_FULL;
  } else if (weatherType === 'rain') {
    targetRainOpacity = RAIN_FULL;
  } else if (weatherType === 'auto') {
    const weather = ChillFlightLogic.weatherAt(
      planeGroup.position.x,
      planeGroup.position.z,
      state.worldClockNow || performance.now(),
      simplex
    );
    const ffWeight = state.firstFlightActive
      ? firstFlightWeatherWeight(state.firstFlightElapsed)
      : 0;
    targetSnowOpacity = weather.snow * (1 - ffWeight);
    targetRainOpacity = weather.rain * (1 - ffWeight);

    // Expose debug data
    state._weatherDebug = {
      stormNoise: weather.stormNoise,
      latVal: weather.lat,
      zone: weather.zone,
      skeleton: weather.skeleton,
    };
  }

  // Ease toward the targets: rain builds and clears over about
  // RAIN_EASE_SECONDS, snow a little more gently
  _rainLevel = THREE.MathUtils.lerp(
    _rainLevel,
    targetRainOpacity,
    1 - Math.exp(-delta / RAIN_EASE_SECONDS)
  );
  _snowLevel = THREE.MathUtils.lerp(
    _snowLevel,
    targetSnowOpacity,
    1 - Math.exp(-delta / SNOW_EASE_SECONDS)
  );
  // (the night you chose to watch a show is a dry one: watch.js)
  if (state.show) _rainLevel = _snowLevel = 0;
  // Clamp very small values to 0 to enable clean reset detection next time
  if (_rainLevel < 0.001) _rainLevel = 0;
  if (_snowLevel < 0.001) _snowLevel = 0;

  // Initialize lightning light if it doesn't exist
  if (!lightningLight) {
    lightningLight = new THREE.DirectionalLight(0xe0e0ff, 0);
    scene.add(lightningLight);
  }

  // Lightning: each flash plays a timeline of strokes (lightning-logic.js),
  // the same at any frame rate. Ground strikes also draw a jagged forked 3D
  // bolt descending from the storm cloud deck to the sea/terrain below.
  if (_flash) {
    _flash.age += delta;
    const b = lightningBrightness(_flash.timeline, _flash.age, delta);
    lightningLight.intensity = b * _flash.peak;
    skyUniforms.uFlash.value.w = Math.min(b, 1.2) * _flash.sky;
    if (_flash.hasBolt) {
      const leaderFrac = Math.min(
        1,
        _flash.age / Math.max(_flash.leaderDur, 0.04)
      );
      // Subtle stepped leader zips down before exploding on return strokes
      const boltGlow =
        b > 0.01 ? b * 1.15 : leaderFrac < 1 ? 0.22 * leaderFrac : 0;
      _boltUniforms.uReveal.value = b > 0.01 ? 1.0 : leaderFrac;
      _boltUniforms.uIntensity.value = boltGlow;
      _boltMesh.visible = boltGlow > 0.015;
    } else {
      _boltMesh.visible = false;
    }
    if (_flash.age >= _flash.timeline.dur) {
      _flash = null;
      lightningLight.intensity = 0;
      skyUniforms.uFlash.value.w = 0;
      _boltUniforms.uIntensity.value = 0;
      _boltMesh.visible = false;
    }
  } else if (_rainLevel > 0.2 && Math.random() < _rainLevel * 0.15 * delta) {
    // A new strike during heavy rain (about one every 13 s in a downpour,
    // at any frame rate), somewhere around the camera
    flashLightning();
  }

  updateFarStorm(delta);

  // Store unfaded opacities to drive cloud density even when above clouds
  state._unfadedSnowOpacity = _snowLevel;
  state._unfadedRainOpacity = _rainLevel;
  // Snow and rain still settle on the roads below while you fly above the clouds
  const rainFrac = _rainLevel / RAIN_FULL;
  roadSnowUniforms.uRoadSnow.value = ChillFlightLogic.settleRoadSnow(
    roadSnowUniforms.uRoadSnow.value,
    _snowLevel / SNOW_FULL,
    delta
  );
  roadSnowUniforms.uRoadWet.value = ChillFlightLogic.settleRoadWet(
    roadSnowUniforms.uRoadWet.value,
    rainFrac,
    delta
  );
  roadSnowUniforms.uRoadRain.value = rainFrac;
  if (roadSnowUniforms.uRoadWet.value > 0.001 && rainFrac > 0.01) {
    roadSnowUniforms.uRoadTime.value =
      (roadSnowUniforms.uRoadTime.value + delta) % 1000;
  }

  // Fade out precipitation when flying above the cloud layer
  let rainShown = _rainLevel / RAIN_FULL;
  let snowShown = _snowLevel / SNOW_FULL;
  const camPos = getCameraWorldPosition(_camWorldPos);
  const cloudCeiling =
    typeof manualCloudHeight === 'number' ? manualCloudHeight : 3000.0;
  const fadeStart = cloudCeiling - 100.0; // Start fading 100 units below the clouds
  if (camPos.y > fadeStart) {
    const fadeFactor = Math.max(0, 1.0 - (camPos.y - fadeStart) / 100.0);
    rainShown *= fadeFactor;
    snowShown *= fadeFactor;
  }
  precipitation.rain = rainShown;
  precipitation.snow = snowShown;

  // Light precipitation is fewer drops, not just fainter ones: the drop
  // count and the opacity each follow the square root of the amount, so a
  // drizzle or the first flakes are sparse but visible
  showParticles(rainParticles, rainShown, RAIN_FULL);
  showParticles(snowParticles, snowShown, SNOW_FULL);

  // Natural rainbow trigger
  // Trigger when the target opacity hits 0 (weather is clearing), but only if it was recently raining heavily
  const isRainClearing = targetRainOpacity === 0;

  if (isRainClearing && !state.wasRainClearing) {
    if (_wasRaining) {
      state.forceRainbow = true;
      _wasRaining = false;
    }
  }
  state.wasRainClearing = isRainClearing;

  // Track if we are currently in a rainstorm (even a light one)
  // Anything above a tenth of full rain counts as rain for a rainbow.
  if (precipitation.rain > 0.1) {
    _wasRaining = true;
  }

  if (!snowParticles.visible && !rainParticles.visible) return;

  // The camera's own motion, smoothed, so the streaks slant with it
  weatherUniforms.cameraPos.value.copy(camPos);
  if (_haveLastCamPos && delta > 0) {
    _camVelRaw.subVectors(camPos, _lastCamPos).divideScalar(delta);
    // A jump (respawn, teleport) isn't motion
    if (_camVelRaw.lengthSq() > 1500 * 1500) _camVelRaw.set(0, 0, 0);
    weatherUniforms.cameraVel.value.lerp(
      _camVelRaw,
      1 - Math.exp(-delta / 0.15)
    );
  }
  _lastCamPos.copy(camPos);
  _haveLastCamPos = true;
  // Dimmer at night, but still catching what light there is
  const dayFac = THREE.MathUtils.clamp(state.dayFactor, 0, 1);
  weatherUniforms.light.value = 0.6 + 0.4 * dayFac;
  weatherUniforms.sunColor.value.copy(dirLight.color);
  weatherUniforms.skyColor.value
    .copy(hemiLight.color)
    .multiplyScalar(0.35 + 0.65 * dayFac);
  const clearSky =
    1 - THREE.MathUtils.smoothstep(skyUniforms.uCloudDensity.value, 0.4, 0.92);
  weatherUniforms.sunDirect.value =
    THREE.MathUtils.smoothstep(state.sunY, -0.02, 0.14) *
    (0.3 + 0.7 * clearSky);

  if (snowParticles.visible) {
    // Snow speed varies subtly: base speed is 0.8x, speeding up to 1.0x in heavy snow
    const snowSpeed = 0.8 + Math.min(1, snowShown / 0.5) * 0.2;
    snowParticles.material.uniforms.uTime.value += delta * snowSpeed;
  }

  if (rainParticles.visible) {
    rainParticles.material.uniforms.uTime.value += delta;
  }
}

// Initialize immediately
initWeather();

hooks.warmUps.push(async () => {
  if (!snowParticles || !rainParticles || state.SEGMENTS <= 20) return null;
  const snowWasVisible = snowParticles.visible;
  const rainWasVisible = rainParticles.visible;
  const boltWasVisible = _boltMesh.visible;
  const boltWasCount = _boltGeo.instanceCount;
  const snowOpacity = snowParticles.material.uniforms.uOpacity.value;
  const rainOpacity = rainParticles.material.uniforms.uOpacity.value;
  if (!snowWasVisible) snowParticles.material.uniforms.uOpacity.value = 0;
  if (!rainWasVisible) rainParticles.material.uniforms.uOpacity.value = 0;
  snowParticles.visible = true;
  rainParticles.visible = true;
  _boltGeo.instanceCount = Math.max(1, boltWasCount);
  _boltMesh.visible = true;
  return () => {
    snowParticles.material.uniforms.uOpacity.value = snowOpacity;
    rainParticles.material.uniforms.uOpacity.value = rainOpacity;
    snowParticles.visible = snowWasVisible;
    rainParticles.visible = rainWasVisible;
    _boltGeo.instanceCount = boltWasCount;
    _boltMesh.visible = boltWasVisible;
  };
});
