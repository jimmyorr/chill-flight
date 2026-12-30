// --- THE LANTERN FESTIVAL ---
// One evening in three, as the light goes, the people of a town or harbor
// let go hundreds of paper lanterns, which rise and drift off on the wind
// for a couple of hours (lantern-logic.js says when and where, the same for
// everyone). Fly through them and the air you push aside sets them bobbing.
// They're one instanced mesh, and the glow round them another, with a tiny
// shader each. ?lanterns=1 holds it every night, by the nearest place, and
// ?lanterns=0 never does; ?traffic=0 leaves it out too.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {log} from './logger.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {scene} from './scene.js';
import {WATER_LEVEL} from './constants.js';
import {camera, getCameraWorldPosition, skyUniforms} from './sky.js';
import {WIND_DIR_X, WIND_DIR_Z} from './terrain-gen.js';
import {animationUniforms, getElevation} from './terrain-geometry.js';
import {planeGroup} from './airplane.js';
import {precipitation} from './weather-manager.js';
import {nightClockState, resolveFireworksMode} from './fireworks-logic.js';
import {
  fireworksUp,
  getFireworkVenues,
  tonightFireworkVenues,
} from './fireworks.js';
import {
  LANTERNS,
  lanternAt,
  lanternVenue,
  planLanterns,
} from './lantern-logic.js';

const PARAM = ChillFlightLogic.LANTERNS_PARAM;
const enabled = PARAM ?? ChillFlightLogic.TRAFFIC_PARAM !== false;
const FAR = 9000; // Units they're seen from
// Beyond this they're drawn larger, to still be seen as sparks
const SPARKS = 2600;
const MIRROR_NEAR = 2500;
// Of a plane going by: how near it sets one bobbing, and how hard
const WASH = 60;
// Hot air balloons don't set out this near tonight's lanterns or fireworks
const KEEP_OFF = 5000;

const windLength = Math.hypot(WIND_DIR_X, WIND_DIR_Z) || 1;
const windX = WIND_DIR_X / windLength;
const windZ = WIND_DIR_Z / windLength;

// Curated warm paper-lantern silk palettes: honey gold, deep amber, warm
// saffron, soft peach blossom, and persimmon red-gold
const SILK_PALETTES = [
  {body: [1.0, 0.98, 0.9], glow: [1.0, 0.62, 0.22]},
  {body: [1.0, 0.9, 0.76], glow: [1.0, 0.5, 0.16]},
  {body: [1.0, 0.95, 0.74], glow: [1.0, 0.58, 0.18]},
  {body: [1.0, 0.84, 0.78], glow: [1.0, 0.44, 0.22]},
  {body: [1.0, 0.78, 0.66], glow: [1.0, 0.38, 0.15]},
];

// A paper lantern about its middle, painted as it glows: incandescent at the
// candle mouth, warm honey along the belly, and deep amber-orange at the crown
function lanternGeometry() {
  const SIDES = 8;
  const RINGS = [
    // [radius, height, color]
    [1.95, -3.8, 0xfff3c4],
    [2.65, -1.5, 0xffd272],
    [3.0, 1.5, 0xff9f3e],
    [2.45, 3.7, 0xeb6c22],
    [0, 4.65, 0xcc4b16],
  ].map(([r, y, hex]) => [r, y, new THREE.Color(hex)]);
  const position = [];
  const colors = [];
  const corner = ([r, y, color], k) => {
    const a = (k / SIDES) * Math.PI * 2;
    position.push(Math.cos(a) * r, y, Math.sin(a) * r);
    // Subtle paper-rib crease at every other side's fold
    const fold = k % 2 ? 0.88 : 1;
    colors.push(color.r * fold, color.g * fold, color.b * fold);
  };
  for (let i = 0; i < RINGS.length - 1; i++) {
    const lo = RINGS[i];
    const hi = RINGS[i + 1];
    for (let k = 0; k < SIDES; k++) {
      corner(lo, k);
      corner(hi, k + 1);
      corner(hi, k);
      corner(lo, k);
      corner(lo, k + 1);
      corner(hi, k + 1);
    }
  }
  // Glowing mouth and candle flame seen from below
  const flame = [0, -3.0, new THREE.Color(0xfffef2)];
  for (let k = 0; k < SIDES; k++) {
    corner(RINGS[0], k + 1);
    corner(RINGS[0], k);
    corner(flame, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

// The living candle aura round each lantern, never smaller than a spark however
// far, with organic flame flicker and clean planar water reflection support
const GLOW = 13.5; // units from its middle
function glowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: animationUniforms.uTime,
      uReflBoost: {value: 1.0},
    },
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    // Added on cleanly: alpha untouched in main pass (preserving anime's
    // water/leaf masks), toggled to additive in planar water reflections
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      attribute vec4 aGlow;
      uniform float uTime;
      uniform float uReflBoost;
      varying vec2 vAt;
      varying vec3 vColor;
      varying float vBright;
      void main() {
        vAt = position.xy;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float size = length(instanceMatrix[0].xyz) * ${GLOW.toFixed(1)};
        float seen = max(size, -mv.z * 0.0058);
        float ph = aGlow.w;
        float flicker = 0.86
          + 0.10 * sin(uTime * 5.2 + ph)
          + 0.06 * sin(uTime * 11.7 + ph * 2.3);
        vColor = aGlow.rgb;
        vBright = (0.30 + 0.56 * (1.0 - size / seen))
          * (1.0 - smoothstep(6500.0, 9000.0, -mv.z))
          * flicker * uReflBoost;
        mv.xy += position.xy * seen;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying vec3 vColor;
      varying float vBright;
      void main() {
        float r2 = dot(vAt, vAt);
        if (r2 >= 1.0) discard;
        float aura = pow(1.0 - r2, 2.35);
        float core = exp(-r2 * 7.8) * 0.48;
        float shape = aura + core;
        vec3 col = mix(vColor, vec3(1.0, 0.92, 0.68), clamp(core * 1.1, 0.0, 0.65));
        float a = shape * vBright;
        gl_FragColor = vec4(col * a, clamp(a * 0.82, 0.0, 1.0));
      }`,
  });
}

let mesh = null;
let glow = null;
let glowAttr = null;
const _tintColor = new THREE.Color();
if (enabled) {
  const add = (geo, mat) => {
    const m = new THREE.InstancedMesh(geo, mat, LANTERNS.COUNT);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.matrixAutoUpdate = false;
    m.boundingSphere = new THREE.Sphere();
    m.visible = false;
    m.userData.rail = true; // (drawn once while loading: train.js)
    scene.add(m);
    return m;
  };
  mesh = add(
    lanternGeometry(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      // Opaque RGB (One/Zero) while writing zero alpha in the main pass so
      // anime outlines don't ink distant glowing lanterns into dark speckles;
      // planar water reflections restore alpha = 1 in onBeforeRender below.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.ZeroFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.ZeroFactor,
    })
  );
  mesh.name = 'lanterns';
  mesh.onBeforeRender = (r, _s, renderCam) => {
    const isWaterRefl =
      r.getRenderTarget() !== null &&
      renderCam !== camera &&
      !r.xr.isPresenting;
    mesh.material.blendSrcAlpha = isWaterRefl
      ? THREE.OneFactor
      : THREE.ZeroFactor;
  };
  // Seed instanceColor upfront so boot warm-up compiles USE_INSTANCING_COLOR
  mesh.setColorAt(0, _tintColor.setRGB(1, 1, 1));
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);

  const glowGeo = new THREE.PlaneGeometry(2, 2);
  const glowArr = new Float32Array(LANTERNS.COUNT * 4);
  for (let i = 0; i < LANTERNS.COUNT; i++) {
    glowArr[i * 4] = 1.0;
    glowArr[i * 4 + 1] = 0.54;
    glowArr[i * 4 + 2] = 0.18;
    glowArr[i * 4 + 3] = i * 1.7;
  }
  glowAttr = new THREE.InstancedBufferAttribute(glowArr, 4);
  glowAttr.setUsage(THREE.DynamicDrawUsage);
  glowGeo.setAttribute('aGlow', glowAttr);

  glow = add(glowGeo, glowMaterial());
  glow.instanceMatrix = mesh.instanceMatrix;
  glow.boundingSphere = mesh.boundingSphere;
  glow.renderOrder = 4;
  glow.onBeforeRender = (r, _s, renderCam) => {
    const isWaterRefl =
      r.getRenderTarget() !== null &&
      renderCam !== camera &&
      !r.xr.isPresenting;
    glow.material.blendSrcAlpha = isWaterRefl
      ? THREE.OneFactor
      : THREE.ZeroFactor;
    glow.material.uniforms.uReflBoost.value = isWaterRefl ? 1.85 : 1.0;
  };
}

const ground = (x, z) => Math.max(WATER_LEVEL, getElevation(x, z));

let night = null; // {key, venue, lanterns}
let frozenAge = 0;
let ownedSkyGlow = false;

function clearSkyGlow() {
  if (!ownedSkyGlow) return;
  ownedSkyGlow = false;
  if (!fireworksUp()) {
    skyUniforms.uFireworkPos.value.w = 0;
  }
}

function tonight() {
  const seed = ChillFlightLogic.WORLD_SEED | 0;
  const {nightIndex, secFromMidnight} = nightClockState(
    state.worldClockNow || Date.now()
  );
  const key = `${seed}:${nightIndex}`;
  if (night?.key !== key) {
    const venue = lanternVenue(
      getFireworkVenues(),
      seed,
      nightIndex,
      resolveFireworksMode(
        seed,
        ChillFlightLogic.FIREWORKS_PARAM,
        ChillFlightLogic.TRAFFIC_PARAM
      ),
      PARAM === true
    );
    night = {key, nightIndex, venue, lanterns: null};
  }
  night.age = secFromMidnight - LANTERNS.START;
  return night;
}

/** Where the lanterns go up tonight, or null. */
export const lanternSite = () => (enabled ? tonight().venue : null);

// (for hot-air-balloons.js: whether they'd drift over tonight's event)
hooks.nearNightEvent = (x, z) => {
  const near = (v) => v && Math.hypot(v.x - x, v.z - z) < KEEP_OFF;
  return near(lanternSite()) || tonightFireworkVenues().venues.some(near);
};

const _at = {};
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _was = new THREE.Vector3();
const _move = new THREE.Vector3();
const _box = new THREE.Box3();

let up = false;
/** Whether any are up, somewhere. */
export const lanternsUp = () => up;

/** Called once per frame while flying (not while paused). */
export function updateLanterns(delta) {
  if (!mesh || state.isPaused || delta <= 0) return;
  up = false;
  mesh.visible = glow.visible = false;
  const {venue} = tonight();
  if (!venue) {
    clearSkyGlow();
    return;
  }
  let {age} = night;
  if (
    !state.show &&
    (state.manualTimeOfDay !== undefined || state.daySpeedMultiplier === 0)
  ) {
    // (with the time stopped in the evening, they keep rising)
    if (state.sunY > 0.05) {
      clearSkyGlow();
      return;
    }
    frozenAge = (frozenAge + delta) % (LANTERNS.END - LANTERNS.START);
    age = frozenAge;
  }
  if (age < 0 || age > LANTERNS.END - LANTERNS.START) {
    clearSkyGlow();
    return;
  }
  const eye = getCameraWorldPosition();
  const far = Math.hypot(venue.x - eye.x, venue.z - eye.z);
  up = precipitation.rain <= 0.16 || Boolean(night.lanterns);
  if (far > FAR) {
    clearSkyGlow();
    return;
  }
  if (!night.lanterns) {
    // Not in the rain. (Once they're up, they stay up)
    if (precipitation.rain > 0.16) {
      clearSkyGlow();
      return;
    }
    night.lanterns = planLanterns(
      venue,
      ChillFlightLogic.WORLD_SEED | 0,
      night.nightIndex,
      ground
    );
    log.info(`[Lanterns] ${venue.name}: X = ${venue.x}, Z = ${venue.z}`);
  }
  const plane = planeGroup.position;
  _move.subVectors(plane, _was);
  _was.copy(plane);
  const washing = !state.isFreeCamera && _move.length() < 60;
  _box.makeEmpty();
  const glowArr = glowAttr.array;
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let n = 0;
  for (let idx = 0; idx < night.lanterns.length; idx++) {
    const l = night.lanterns[idx];
    lanternAt(l, age, windX, windZ, _at);
    if (_at.size === 0) continue;
    _p.set(_at.x, _at.y, _at.z);
    if (l.push) {
      // Bobbing back to where it was going
      l.push.v.addScaledVector(l.push.at, -1.5 * delta);
      l.push.v.multiplyScalar(Math.exp(-0.9 * delta));
      l.push.at.addScaledVector(l.push.v, delta);
      _p.add(l.push.at);
    }
    if (washing) {
      const d = _p.distanceTo(plane);
      if (d < WASH && d > 0.01) {
        l.push ??= {at: new THREE.Vector3(), v: new THREE.Vector3()};
        const hard = (1 - d / WASH) ** 2;
        l.push.v
          .addScaledVector(_s.subVectors(_p, plane), (hard * 150 * delta) / d)
          .addScaledVector(_move, hard * 0.55);
      }
    }
    const lean = l.push
      ? _s.copy(l.push.v).clampLength(0, 14)
      : _s.set(0, 0, 0);
    // Gentle pendulum sway coupled to the breeze drift
    const t = age - l.at;
    const swayAmt =
      Math.cos(t * 0.23 + l.phase) * Math.min(1, t / 9) * (l.sway * 0.012);
    const swayX = -windZ * swayAmt;
    const swayZ = windX * swayAmt;
    _q.setFromEuler(
      _e.set(lean.z * 0.04 + swayZ, _at.turn, -lean.x * 0.04 - swayX, 'XYZ')
    );
    const size = _at.size * Math.max(1, _p.distanceTo(eye) / SPARKS);
    mesh.setMatrixAt(n, _m.compose(_p, _q, _s.setScalar(size)));

    // Deterministic warm silk palette & candle flicker phase per lantern
    const pal = SILK_PALETTES[idx % SILK_PALETTES.length];
    mesh.setColorAt(
      n,
      _tintColor.setRGB(pal.body[0], pal.body[1], pal.body[2])
    );
    const g4 = n * 4;
    glowArr[g4] = pal.glow[0];
    glowArr[g4 + 1] = pal.glow[1];
    glowArr[g4 + 2] = pal.glow[2];
    glowArr[g4 + 3] = l.phase * 3.7 + idx * 0.618;

    sumX += _p.x;
    sumY += _p.y;
    sumZ += _p.z;
    _box.expandByPoint(_p);
    n++;
  }
  if (n === 0) {
    clearSkyGlow();
    return;
  }
  mesh.count = glow.count = n;
  mesh.visible = glow.visible = true;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  glowAttr.needsUpdate = true;
  _box.getBoundingSphere(mesh.boundingSphere);
  mesh.boundingSphere.radius += 30;
  mesh.userData.skipWaterReflection = far > MIRROR_NEAR;
  glow.userData.skipWaterReflection = far > MIRROR_NEAR;

  // Reuse the night sky & harbor-water glow uniforms when fireworks aren't up
  // so the rising swarm casts a warm amber aura onto clouds and bay water
  if (!fireworksUp()) {
    const inv = 1 / n;
    const cx = sumX * inv;
    const cy = sumY * inv;
    const cz = sumZ * inv;
    const glowStrength = Math.min(1, n / 110) * Math.exp(-far * 0.00018) * 0.44;
    skyUniforms.uFireworkPos.value.set(cx, cy, cz, glowStrength);
    skyUniforms.uFireworkColor.value.setRGB(1.0, 0.56, 0.2);
    ownedSkyGlow = true;
  } else {
    ownedSkyGlow = false;
  }
}
