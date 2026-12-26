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
import {getCameraWorldPosition} from './sky.js';
import {WIND_DIR_X, WIND_DIR_Z} from './terrain-gen.js';
import {getElevation} from './terrain-geometry.js';
import {planeGroup} from './airplane.js';
import {precipitation} from './weather-manager.js';
import {nightClockState, resolveFireworksMode} from './fireworks-logic.js';
import {getFireworkVenues, tonightFireworkVenues} from './fireworks.js';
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

// A paper lantern about its middle, painted as it glows: palest at the mouth,
// by the flame, and deep orange at the crown
function lanternGeometry() {
  const SIDES = 8;
  const RINGS = [
    // [radius, height, color]
    [2.0, -3.8, 0xffe9a8],
    [2.6, -1.4, 0xffc862],
    [2.95, 1.6, 0xff9a3a],
    [2.4, 3.7, 0xee6d24],
    [0, 4.6, 0xd4551c],
  ].map(([r, y, hex]) => [r, y, new THREE.Color(hex)]);
  const position = [];
  const colors = [];
  const corner = ([r, y, color], k) => {
    const a = (k / SIDES) * Math.PI * 2;
    position.push(Math.cos(a) * r, y, Math.sin(a) * r);
    // (a little darker at every other side's fold)
    const fold = k % 2 ? 0.9 : 1;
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
  // The mouth, seen from below
  const flame = [0, -3.2, new THREE.Color(0xfffbe6)];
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

// The glow in the air round each, never smaller than a spark however far
const GLOW = 11; // units from its middle
function glowMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    // (added on, leaving the art style's alpha as it is)
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      varying float vBright;
      void main() {
        vAt = position.xy;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float size = length(instanceMatrix[0].xyz) * ${GLOW.toFixed(1)};
        float seen = max(size, -mv.z * 0.0055);
        vBright = (0.34 + 0.6 * (1.0 - size / seen))
          * (1.0 - smoothstep(6500.0, 9000.0, -mv.z));
        mv.xy += position.xy * seen;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying float vBright;
      void main() {
        float d = max(0.0, 1.0 - dot(vAt, vAt));
        gl_FragColor = vec4(vec3(1.0, 0.5, 0.17) * d * d * d * vBright, 1.0);
      }`,
  });
}

let mesh = null;
let glow = null;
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
    new THREE.MeshBasicMaterial({vertexColors: true})
  );
  mesh.name = 'lanterns';
  glow = add(new THREE.PlaneGeometry(2, 2), glowMaterial());
  glow.instanceMatrix = mesh.instanceMatrix;
  glow.boundingSphere = mesh.boundingSphere;
  glow.renderOrder = 4;
}

const ground = (x, z) => Math.max(WATER_LEVEL, getElevation(x, z));

let night = null; // {key, venue, lanterns}
let frozenAge = 0;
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
  if (!venue) return;
  let {age} = night;
  if (
    !state.show &&
    (state.manualTimeOfDay !== undefined || state.daySpeedMultiplier === 0)
  ) {
    // (with the time stopped in the evening, they keep rising)
    if (state.sunY > 0.05) return;
    frozenAge = (frozenAge + delta) % (LANTERNS.END - LANTERNS.START);
    age = frozenAge;
  }
  if (age < 0 || age > LANTERNS.END - LANTERNS.START) return;
  const eye = getCameraWorldPosition();
  const far = Math.hypot(venue.x - eye.x, venue.z - eye.z);
  up = precipitation.rain <= 0.16 || Boolean(night.lanterns);
  if (far > FAR) return;
  if (!night.lanterns) {
    // Not in the rain. (Once they're up, they stay up)
    if (precipitation.rain > 0.16) return;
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
  let n = 0;
  for (const l of night.lanterns) {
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
    _q.setFromEuler(_e.set(lean.z * 0.04, _at.turn, -lean.x * 0.04, 'XYZ'));
    const size = _at.size * Math.max(1, _p.distanceTo(eye) / SPARKS);
    mesh.setMatrixAt(n, _m.compose(_p, _q, _s.setScalar(size)));
    _box.expandByPoint(_p);
    n++;
  }
  if (n === 0) return;
  mesh.count = glow.count = n;
  mesh.visible = glow.visible = true;
  mesh.instanceMatrix.needsUpdate = true;
  _box.getBoundingSphere(mesh.boundingSphere);
  mesh.boundingSphere.radius += 30;
  mesh.userData.skipWaterReflection = far > MIRROR_NEAR;
  glow.userData.skipWaterReflection = far > MIRROR_NEAR;
}
