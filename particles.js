// --- PARTICLES ---
// One shared pool of soft puffs, drawn in a single call: each particle's
// motion (drift slowing under drag, gravity, growing, fading) is worked out
// in the vertex shader from where and when it was spawned, so the CPU only
// writes a particle once. Flat particles lie on the water and ride its swell
// (foam); the rest face the camera (spray, dust, smoke).
//
// The plane's effects below use it: spray and a foam wake on the water, and a
// puff of tire smoke or dust when the wheels touch down.
import * as THREE from 'three';
import {scene} from './scene.js';
import {skyUniforms} from './sky-uniforms.js';
import {dirLight} from './sky.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {
  BASE_FLIGHT_SPEED,
  CONTRAILS_BELOW_CEILING,
  WATER_LEVEL,
  waterSwell,
} from './constants.js';
import {
  VOLCANO_X,
  VOLCANO_Z,
  WATER_SWELL_GLSL,
  getElevation,
  WIND_DIR_GLSL,
  waterUniforms,
  watercraftChunks,
  windUniforms,
} from './terrain-geometry.js';
import {
  sampleGroundColor,
  sampleRoad,
  volcanoCrater,
  waterfallFeet,
} from './terrain-chunks.js';
import {activePlaneType, planeGroup} from './airplane.js';
import {isOnWheels} from './flight-physics.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {manualCloudHeight, precipitation} from './weather-manager.js';
import {underCloudsCeiling} from './flight-physics-logic.js';
import {rushTrail} from './crystal-rush.js';
import {tripTrail} from './mushroom-trip.js';

// Room for four or more planes' smoke trails (~1,000 each), water spray, and
// environment effects
const POOL_SIZE = 8192;
// How quickly a particle's own speed dies away (per second)
const DRAG = 1.6;

const geometry = new THREE.InstancedBufferGeometry();
const quad = new THREE.PlaneGeometry(1, 1);
geometry.index = quad.index;
geometry.setAttribute('position', quad.attributes.position);
geometry.setAttribute('uv', quad.attributes.uv);
geometry.instanceCount = POOL_SIZE;

function poolAttribute(name, size) {
  const attr = new THREE.InstancedBufferAttribute(
    new Float32Array(POOL_SIZE * size),
    size
  );
  attr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute(name, attr);
  return attr;
}
// Spawn point; velocity (xyz) and gravity (w); birth time, lifetime, start
// size (negative for flat) and end size; colour and opacity
const aStart = poolAttribute('aStart', 3);
const aVel = poolAttribute('aVel', 4);
const aLife = poolAttribute('aLife', 4);
const aColor = poolAttribute('aColor', 4);
const attributes = [aStart, aVel, aLife, aColor];
// Nothing is alive until spawned
for (let i = 0; i < POOL_SIZE; i++) aLife.array[i * 4 + 1] = -1;

const uniforms = {
  uTime: {value: 0},
  uDrag: {value: DRAG},
  uLight: {value: new THREE.Color(1, 1, 1)},
  // Spray, mist and foam off the water: at night they take the moonlit
  // water's blue rather than going dark grey, which read as dust
  uWaterLight: {value: new THREE.Color(1, 1, 1)},
  uWaterTime: waterUniforms.uTime,
  // How hard the wind blows (stronger when overcast), shared with the trees
  uWindStrength: windUniforms.uWindStrength,
  uSunDir: skyUniforms.sunDirection,
  uSunColor: {value: new THREE.Color(1, 0.96, 0.88)},
  uSunDirect: {value: 0.8},
};
// The wind's speed (units/s) at strength 1: puffs drift downwind at it
const WIND_SPEED = 9;

const material = new THREE.ShaderMaterial({
  uniforms,
  transparent: true,
  depthWrite: false,
  // Flat particles face down as built
  side: THREE.DoubleSide,
  forceSinglePass: true,
  vertexShader: /* glsl */ `
    attribute vec3 aStart;
    attribute vec4 aVel;
    attribute vec4 aLife;
    attribute vec4 aColor;
    uniform float uTime;
    uniform float uDrag;
    uniform float uWaterTime;
    uniform float uWindStrength;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform float uSunDirect;
    varying vec2 vUv;
    varying vec4 vColor;
    varying float vGlow;
    varying float vWet;
    varying vec3 vPhaseTint;
    // 0 a soft puff, 1 a leaf, 2 a petal, 3 a pine needle (crisp, lit)
    varying float vShape;
    // A leaf's back shows as it tumbles over (0 front, 1 back)
    varying float vBack;
    ${WATER_SWELL_GLSL}
    void main() {
      float t = uTime - aLife.x;
      float age = t / aLife.y;
      if (age < 0.0 || age > 1.0) {
        // Dead or not born: off screen
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vColor = vec4(0.0);
        vGlow = 0.0;
        vWet = 0.0;
        vPhaseTint = vec3(1.0);
        vShape = 0.0;
        vBack = 0.0;
        return;
      }
      float carried = (1.0 - exp(-uDrag * t)) / uDrag;
      vec3 p = aStart + aVel.xyz * carried;
      // A negative end size marks a leaf, petal or needle: it doesn't grow,
      // and aVel.w is the speed it settles to falling at, as air catches it,
      // rather than a gravity it keeps speeding up under
      bool leaf = aLife.w < 0.0;
      vShape = leaf ? -aLife.w : 0.0;
      float phase = 0.0;
      if (leaf) {
        phase = fract(sin(dot(aStart, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 6.2832;
        p.y += aVel.w * (t - carried);
        // Swinging side to side as it falls, more once it's slowed
        float sway = sin(t * (2.2 + phase * 0.25) + phase) * smoothstep(0.0, 0.8, t);
        p.xz += vec2(cos(phase), sin(phase)) * sway * 1.4;
      } else {
        p.y += 0.5 * aVel.w * t * t;
      }
      if (aLife.z >= 0.0) {
        // Drag pulls each puff's own speed toward the wind's, so it
        // drifts downwind along with the trees, grass, clouds and rain
        // (foam stays on the water's swell)
        vec3 wind = ${WIND_DIR_GLSL} * (${WIND_SPEED.toFixed(1)} * uWindStrength);
        p += wind * (t - carried);
      }
      float grow = 1.0 - (1.0 - age) * (1.0 - age);
      float size = leaf ? aLife.z : mix(abs(aLife.z), aLife.w, grow);
      vBack = 0.0;
      if (leaf) {
        // Spinning in the view and tumbling over (narrowing as it turns
        // edge on)
        float spin = phase + t * (1.5 + phase * 0.35) * (phase > 3.1416 ? 1.0 : -1.0);
        float tumble = cos(t * (3.0 + phase * 0.4) + phase * 2.0);
        vBack = tumble < 0.0 ? 1.0 : 0.0;
        vec2 q = position.xy * size;
        q.x *= 0.25 + 0.75 * abs(tumble);
        float c = cos(spin);
        float s = sin(spin);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        mv.xy += vec2(c * q.x - s * q.y, s * q.x + c * q.y);
        gl_Position = projectionMatrix * mv;
      } else if (aLife.z < 0.0) {
        // Flat on the water, riding the swell
        p.y += swell(p.xz, uWaterTime).x + 0.25;
        p.xz += position.xy * size;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      } else {
        vec4 mv = viewMatrix * vec4(p, 1.0);
        mv.xy += position.xy * size;
        gl_Position = projectionMatrix * mv;
      }
      vUv = uv;
      // Negative alpha: glows, unaffected by the light
      vGlow = aColor.a < 0.0 ? 1.0 : 0.0;
      // Alpha over 1 (2 added): water/snow spray, lit like the water + forward scatter
      vWet = aColor.a > 1.5 ? 1.0 : 0.0;
      float alpha = abs(aColor.a) - 2.0 * vWet;
      // Per-vertex backlit Henyey-Greenstein phase on snow/water spray
      vPhaseTint = vec3(1.0);
      if (vWet > 0.5 && aLife.z >= 0.0) {
        vec3 ray = normalize(p - cameraPosition);
        float toward = dot(ray, uSunDir);
        float g = 0.64;
        float denom = max(0.1, 1.0 + g * g - 2.0 * g * toward);
        float hg = min(1.35, (1.0 - g * g) / (denom * sqrt(denom)) * 0.14 + 0.22);
        float lowSun = smoothstep(-0.04, 0.35, uSunDir.y) * (1.0 - smoothstep(0.28, 0.68, uSunDir.y));
        vec3 warmGold = mix(vec3(0.95, 0.97, 1.04), vec3(1.16, 0.95, 0.72), lowSun * smoothstep(0.1, 0.88, toward));
        vec3 coolShade = vec3(0.84, 0.91, 1.06);
        vPhaseTint = mix(coolShade, uSunColor * warmGold * (0.9 + 0.55 * hg), uSunDirect * smoothstep(-0.35, 0.75, toward));
      }
      // Leaves stay solid until they're nearly down, then fade
      float fade = leaf ? 1.0 - smoothstep(0.75, 1.0, age) : pow(1.0 - age, 1.5);
      vColor = vec4(
        aColor.rgb,
        alpha * smoothstep(0.0, 0.06 * min(aLife.y, 4.0), t) * fade
      );
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uLight;
    uniform vec3 uWaterLight;
    varying vec2 vUv;
    varying vec4 vColor;
    varying float vGlow;
    varying float vWet;
    varying vec3 vPhaseTint;
    varying float vShape;
    varying float vBack;
    void main() {
      if (vShape > 0.5) {
        // A crisp leaf (pointed oval with a darker middle vein), a petal
        // (rounder, notched at the tip) or a needle (thin)
        vec2 q = (vUv - 0.5) * 2.0;
        float halfWidth = vShape < 1.5
          ? 0.55 * (1.0 - q.y * q.y)
          : vShape < 2.5
            ? 0.7 * sqrt(max(0.0, 1.0 - q.y * q.y))
            : 0.16 * (1.0 - q.y * q.y);
        if (abs(q.x) > halfWidth) discard;
        if (vShape > 1.5 && vShape < 2.5 && q.y > 0.72 && abs(q.x) < 0.12) discard;
        float vein = vShape < 1.5 ? 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.07, abs(q.x))) : 1.0;
        vec3 c = vColor.rgb * vein * (vBack > 0.5 ? 0.78 : 1.0);
        gl_FragColor = vec4(c * uLight, vColor.a);
        return;
      }
      float d = length(vUv - 0.5) * 2.0;
      float soft = 1.0 - d * d;
      if (soft <= 0.0) discard;
      vec3 light = mix(mix(uLight, uWaterLight * vPhaseTint, vWet), vec3(1.0), vGlow);
      gl_FragColor = vec4(vColor.rgb * light, vColor.a * soft * soft);
    }
  `,
});

const mesh = new THREE.Mesh(geometry, material);
mesh.frustumCulled = false;
// After water, waterfalls, and cloud-deck domes, so puffs above clouds draw cleanly
mesh.renderOrder = 3;
mesh.userData.skipWaterReflection = true;
mesh.visible = false;
scene.add(mesh);

let cursor = 0;
let spawnedFrom = -1;
let spawnedCount = 0;
// When the last particle spawned so far dies
let allDeadAt = 0;

/**
 * Spawns one particle. p: {x, y, z}, v: {x, y, z}; gravity in units/s²
 * (negative falls); sizes in units; flat lays it on the water; glow keeps
 * it bright at night.
 */
// Set while spawnWet() spawns
let wet = false;
function spawn(
  p,
  v,
  gravity,
  life,
  size0,
  size1,
  color,
  alpha,
  flat = false,
  glow = false
) {
  const i = cursor;
  cursor = (cursor + 1) % POOL_SIZE;
  if (spawnedCount === 0) spawnedFrom = i;
  spawnedCount = Math.min(POOL_SIZE, spawnedCount + 1);

  const s = aStart.array;
  s[i * 3] = p.x;
  s[i * 3 + 1] = p.y;
  s[i * 3 + 2] = p.z;
  const j = i * 4;
  const vel = aVel.array;
  vel[j] = v.x;
  vel[j + 1] = v.y;
  vel[j + 2] = v.z;
  vel[j + 3] = gravity;
  const l = aLife.array;
  l[j] = uniforms.uTime.value;
  l[j + 1] = life;
  l[j + 2] = flat ? -size0 : size0;
  l[j + 3] = size1;
  const c = aColor.array;
  c[j] = color.r;
  c[j + 1] = color.g;
  c[j + 2] = color.b;
  c[j + 3] = glow ? -alpha : wet ? alpha + 2 : alpha;
  allDeadAt = Math.max(allDeadAt, uniforms.uTime.value + life);
}

// spawn() for spray, mist and foam off the water (lit by uWaterLight)
function spawnWet(...args) {
  wet = true;
  spawn(...args);
  wet = false;
}

// Uploads only the slots written this frame. Three.js merges and clears
// updateRanges once it uploads them during render(), so we avoid clearing
// pending ranges unless wrapping covers the full buffer.
function uploadSpawned() {
  if (spawnedCount === 0) return;
  const wraps = spawnedFrom + spawnedCount > POOL_SIZE;
  for (const attr of attributes) {
    if (wraps) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, POOL_SIZE * attr.itemSize);
    } else {
      attr.addUpdateRange(
        spawnedFrom * attr.itemSize,
        spawnedCount * attr.itemSize
      );
    }
    attr.needsUpdate = true;
  }
  spawnedCount = 0;
}

// --- THE PLANE'S EFFECTS ---

// How far apart the left and right wheels or pontoons are (half, units)
const GEAR_HALF_TRACK = {
  seaplane: 5,
  twin: 4.65,
  jet: 1.85,
  biplane: 3.8,
  buggy: 2.6,
};
// Where the pontoons end behind the plane's centre (units); the hovering
// buggy's folded back wheels are nearer
const PONTOON_STERN = {buggy: 5.5};
const DEFAULT_STERN = 7.5;
const sternOf = (type) => PONTOON_STERN[type] ?? DEFAULT_STERN;
// Below this speed on the water there's no spray or wake (speed multiplier)
const WAKE_MIN_SPEED = 0.08;
// How far apart the wake's foam is laid (units)
const WAKE_SPACING = 1.5;
// How far apart the rolling dust is laid (units)
const DUST_SPACING = 1.5;
// Skimming spray starts this far above the water (units, from the bottom of
// the plane)
const SKIM_HEIGHT = 39; // ~39 m on the altimeter
// Where the airshow smoke comes out, behind the plane's centre (units), and
// how long it hangs in the sky (seconds)
const SMOKE_TAIL = 7;
const SMOKE_LIFE = 18;
// Each plane's right wingtip (units, from its centre), for the vapour
const WINGTIPS = {
  biplane: [14.5, 2.9, -3],
  seaplane: [16, 2.8, -2.5],
  twin: [15.8, 0.48, -0.35],
  jet: [10.4, 0.18, 5.8],
};
const VAPOUR_SPACING = 1.5;
// Where the engines' exhausts are (units, from the plane's centre)
const EXHAUSTS = {
  biplane: [
    [-1.6, -0.6, -8.5],
    [1.6, -0.6, -8.5],
  ],
  seaplane: [
    [-1.6, -0.8, -9.5],
    [1.6, -0.8, -9.5],
  ],
  twin: [
    [-4.65, -0.56, -4.55],
    [4.65, -0.56, -4.55],
  ],
  jet: [[0, 0.02, 12.6]],
  buggy: [[-1.6, 1.15, 7.0]],
};

// Contrails: thin white streaks from the engines high up (in the band
// CONTRAILS_BELOW_CEILING in constants.js sets, under the top of the sky).
// Jets and the twin leave long crisp trails; the piston planes' are short
// wisps. Each puff fades in over its first moments, which leaves the gap
// behind the engine of a real one.
const CONTRAILS = {
  jet: {life: 9, size0: 1.4, size1: 8, alpha: 0.45},
  twin: {life: 7, size0: 1.4, size1: 7, alpha: 0.4},
  wisp: {life: 2.2, size0: 1.2, size1: 4, alpha: 0.35},
};
// Puffs this far apart, but no more than CONTRAIL_RATE a second per engine
// (so ~1,600 of the pool at most, for the jet's two)
const CONTRAIL_SPACING = 1.5;
const CONTRAIL_RATE = 90;

// --- THE WORLD'S EFFECTS ---
// Boats, waterfalls and the volcano only spawn this near the plane (units)
const WORLD_RANGE = 3000;
const VOLCANO_RANGE = 7000;
// How far a boat moves between bits of its wake (units, sailboat size)
const BOAT_WAKE_SPACING = 3;
// Mist puffs a second at each waterfall
const MIST_RATE = 10;
// Embers and ash puffs a second from the volcano
const EMBER_RATE = 14;
const ASH_RATE = 2;
// How far the lava is below the crater's rim (units)
const CRATER_DEPTH = 450;

const WHITE = new THREE.Color(1, 1, 1);
// Rain splashing on the vehicle, a touch blue so it shows on white wings
const RAIN_SPLASH = new THREE.Color(0.82, 0.88, 0.96);
// Spray and foam at night: a little brighter than the moonlit water, and as
// blue, so it reads as white water rather than a dark cloud
const WATER_NIGHT_LIGHT = new THREE.Color(0.5, 0.64, 0.76);
const FOAM = new THREE.Color(0.93, 0.97, 1.0);
const EXHAUST = new THREE.Color(0.45, 0.45, 0.45);
const EMBER = new THREE.Color(1.0, 0.45, 0.12);
const ASH = new THREE.Color(0.55, 0.53, 0.52);
const TIRE_SMOKE = new THREE.Color(0.86, 0.86, 0.84);
const SMOKE = new THREE.Color(0.97, 0.97, 0.97);
const DUST_LIGHTEN = new THREE.Color(0.85, 0.8, 0.7);
const _dust = new THREE.Color();
const _road = {height: 0, slopeX: 0, slopeZ: 0};
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Vector3();

let lastWater = null;
let lastWheels = null;
let lastVehicle = null;
let lastY = null;
let fallRate = 0;
// Where each wake line was last laid down to
const lastStern = [new THREE.Vector3(), new THREE.Vector3()];
let settleTime = 0;
let dustTravel = 0;
let dustCheckTimer = 0;
let groundDust = null;
const _rollDust = new THREE.Color();
const skimLast = new THREE.Vector3();
const smokeLast = new THREE.Vector3();
let smokeOn =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('smoke') === '1';
let vapour = 0;
const vapourLast = [new THREE.Vector3(), new THREE.Vector3()];
let lastTarget = null;
let contrail = 0;
const contrailLast = [new THREE.Vector3(), new THREE.Vector3()];

const rand = (a, b) => a + Math.random() * (b - a);

// A point beside the plane: `side` units to its right, `back` behind it
function planePoint(side, back, y, out) {
  const h = planeGroup.rotation.y;
  const c = Math.cos(h);
  const s = Math.sin(h);
  out.set(
    planeGroup.position.x + c * side + s * back,
    y,
    planeGroup.position.z - s * side + c * back
  );
  return out;
}

// The plane's ground velocity (units/s) from its heading and speed
function planeVelocity(out) {
  const speed = (state.flightSpeedMultiplier || 0) * BASE_FLIGHT_SPEED * 60;
  const h = planeGroup.rotation.y;
  return out.set(-Math.sin(h) * speed, 0, -Math.cos(h) * speed);
}

// Whether (x, z) is paved: a runway, an apron or a road (also for the tyre
// marks, tire-tracks.js)
export function isPaved(x, z) {
  // Highways worn to dirt out in the desert throw up dust like the ground
  if (sampleRoad(x, z, _road)) return !_road.dirt;
  const L = ChillFlightLogic;
  return L.AIRPORTS.some((a) => {
    const {u, v} = L.airportLocal(a, x, z);
    const half = L.RUNWAY_WIDTH / 2;
    // The runway, and the apron beside it (airports.js createRunway)
    return (
      (Math.abs(u) <= L.RUNWAY_LENGTH / 2 && Math.abs(v) <= half) ||
      (Math.abs(u) <= 85 && v >= half && v <= half + 51)
    );
  });
}

// --- RAIN ON THE VEHICLE ---
// Splashes a second on the vehicle at full rain
const RAIN_SPLASH_RATE = 60;
// Spots on the vehicle's upper surfaces (model space), found once per vehicle
// type by casting rays straight down onto it
let rainSpotsModel = null;
let rainSpots = [];
let rainSpotsRetry = 0;
const rainSpotsCache = new Map();
const _ray = new THREE.Raycaster();
const _down = new THREE.Vector3();
const _box = new THREE.Box3();
const _localMat = new THREE.Matrix4();

function findRainSpots(model) {
  const cacheKey = `${activePlaneType}:${Boolean(model.isPolice)}`;
  const cached = rainSpotsCache.get(cacheKey);
  if (cached) {
    rainSpots = cached;
    rainSpotsModel = model;
    return;
  }
  const spots = [];
  model.updateMatrixWorld(true);
  const props = state.propGroups || [];
  const isProp = (o) => {
    for (let p = o; p; p = p.parent) if (props.includes(p)) return true;
    return false;
  };
  // The model's own box, in its space
  _box.makeEmpty();
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  model.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.visible) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox.clone();
    b.applyMatrix4(_localMat.multiplyMatrices(inv, o.matrixWorld));
    _box.union(b);
  });
  if (_box.isEmpty()) return;
  const N = 16;
  const up = _box.max.y + 1;
  _down.set(0, -1, 0).transformDirection(model.matrixWorld);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = THREE.MathUtils.lerp(_box.min.x, _box.max.x, (i + 0.5) / N);
      const z = THREE.MathUtils.lerp(_box.min.z, _box.max.z, (j + 0.5) / N);
      _p.set(x, up, z).applyMatrix4(model.matrixWorld);
      _ray.set(_p, _down);
      const hit = _ray
        .intersectObject(model, true)
        .find((h) => h.object.isMesh && h.object.visible && !isProp(h.object));
      if (!hit) continue;
      spots.push(hit.point.clone().applyMatrix4(inv));
    }
  }
  // A model still being set up can come up empty: try again later
  if (spots.length > 0) {
    rainSpotsCache.set(cacheKey, spots);
    rainSpots = spots;
    rainSpotsModel = model;
  }
}

hooks.earlyWarmUps.push(async () => {
  if (state.airplaneModel) findRainSpots(state.airplaneModel);
});
hooks.warmUps.push(async () => {
  const wasVisible = mesh.visible;
  mesh.visible = true;
  return () => {
    mesh.visible = wasVisible;
  };
});

// Raindrops landing on the wings, body and buggy: brief tiny specks
function rainOnVehicle(delta) {
  const rain = precipitation.rain;
  const model = state.airplaneModel;
  if (rain <= 0.02 || !model) return;
  if (model !== rainSpotsModel) {
    rainSpotsRetry -= delta;
    if (rainSpotsRetry > 0) return;
    rainSpotsRetry = 1;
    findRainSpots(model);
    if (model !== rainSpotsModel) return;
  }
  const count = Math.floor(delta * RAIN_SPLASH_RATE * rain + Math.random());
  if (count === 0) return;
  planeVelocity(_v);
  for (let i = 0; i < count; i++) {
    const spot = rainSpots[(Math.random() * rainSpots.length) | 0];
    _p.copy(spot).applyMatrix4(model.matrixWorld);
    _p.y += 0.1;
    // A brief glint of a drop breaking on the surface, carried along with
    // the vehicle (bigger, longer puffs read as smoke)
    spawn(
      _p,
      {x: _v.x + rand(-1, 1), y: rand(1, 2), z: _v.z + rand(-1, 1)},
      -20,
      rand(0.1, 0.16),
      rand(0.2, 0.3),
      rand(0.4, 0.6),
      RAIN_SPLASH,
      rand(0.45, 0.6)
    );
  }
}

function waterSurfaceYAt(x, z) {
  const elev = getElevation(x, z);
  return (
    WATER_LEVEL +
    waterSwell(x, z, waterUniforms.uTime.value, WATER_LEVEL - elev).height
  );
}

// A sheet of spray thrown up and out from both pontoons (or the hull), and a low mist
function splash(strength) {
  const half = GEAR_HALF_TRACK[activePlaneType] ?? 3;
  const sides = half > 0 ? [-1, 1] : [0];
  const fwd = planeVelocity(_v).clone().multiplyScalar(0.35);
  const surfaceY = waterSurfaceYAt(
    planeGroup.position.x,
    planeGroup.position.z
  );
  const count = Math.round(14 + strength * 26);
  for (const side of sides) {
    for (let i = 0; i < count; i++) {
      const stern = sternOf(activePlaneType);
      const along = rand(-stern, stern);
      planePoint(side * half, along, surfaceY + 0.5, _p);
      const out = rand(4, 14) * (0.5 + strength);
      const h = planeGroup.rotation.y;
      spawnWet(
        _p,
        {
          x: Math.cos(h) * side * out + fwd.x,
          y: rand(10, 26) * (0.4 + strength),
          z: -Math.sin(h) * side * out + fwd.z,
        },
        -45,
        rand(1.0, 1.6),
        rand(1.5, 2.5),
        rand(4, 7),
        WHITE,
        rand(0.7, 0.9)
      );
    }
  }
  for (let i = 0; i < 6 + strength * 6; i++) {
    planePoint(rand(-half - 2, half + 2), rand(-6, 8), surfaceY + 1.5, _p);
    spawnWet(
      _p,
      {x: fwd.x * 0.5, y: rand(1, 3), z: fwd.z * 0.5},
      0,
      rand(2.5, 3.5),
      rand(5, 8),
      rand(14, 20),
      WHITE,
      0.4
    );
  }
}

// Spray off the pontoons and two lines of foam spreading out behind them,
// which the moving plane leaves as a V. The foam is laid every
// WAKE_SPACING units along the path, so the lines stay unbroken at any
// frame rate.
function wake(delta, speed) {
  const half = GEAR_HALF_TRACK[activePlaneType] ?? 3;
  const sides = half > 0 ? [-1, 1] : [0];
  const fast = THREE.MathUtils.clamp(speed / 1.2, 0, 1);
  const h = planeGroup.rotation.y;
  const surfaceY = waterSurfaceYAt(
    planeGroup.position.x,
    planeGroup.position.z
  );
  sides.forEach((side, i) => {
    const stern = planePoint(
      side * half,
      sternOf(activePlaneType),
      WATER_LEVEL,
      _p
    );
    const last = lastStern[i];
    if (!last.valid || last.distanceTo(stern) > WAKE_SPACING * 20) {
      last.copy(stern);
      last.valid = true;
    }
    const steps = Math.floor(last.distanceTo(stern) / WAKE_SPACING);
    for (let k = 1; k <= steps; k++) {
      _q.lerpVectors(last, stern, k / steps);
      const spread = rand(7, 11);
      spawnWet(
        _q,
        {x: Math.cos(h) * side * spread, y: 0, z: -Math.sin(h) * side * spread},
        0,
        rand(3, 4.5),
        rand(4, 5),
        rand(12, 16),
        FOAM,
        0.8 * (0.5 + 0.5 * fast),
        true
      );
    }
    if (steps > 0) last.copy(stern);

    // Spray thrown off the bow, more of it the faster
    if (Math.random() < fast * delta * 20) {
      const bow = sternOf(activePlaneType);
      planePoint(side * half, rand(-0.8, -0.27) * bow, surfaceY + 0.5, _q);
      const out = rand(3, 8);
      spawnWet(
        _q,
        {
          x: Math.cos(h) * side * out,
          y: rand(4, 9) * fast,
          z: -Math.sin(h) * side * out,
        },
        -40,
        rand(0.5, 0.9),
        rand(1.2, 2),
        rand(3, 5),
        WHITE,
        0.5
      );
    }
  });
}

// A puff where each wheel touches down: grey tire smoke on a runway or the
// highway, dust the colour of the ground elsewhere
function touchdownPuff(strength) {
  const half = GEAR_HALF_TRACK[activePlaneType] ?? 2;
  const sides = half > 0 ? [-1, 1] : [0];
  const groundY =
    planeGroup.position.y - (state.airplaneModel?.wheelDepth ?? 3);
  const {x, z} = planeGroup.position;
  let color = TIRE_SMOKE;
  if (!isPaved(x, z)) {
    color = sampleGroundColor(x, z, _dust)
      ? _dust.lerp(DUST_LIGHTEN, 0.55)
      : DUST_LIGHTEN;
  }
  const fwd = planeVelocity(_v).clone().multiplyScalar(0.25);
  const count = Math.round(6 + strength * 14);
  for (const side of sides) {
    for (let i = 0; i < count; i++) {
      planePoint(
        side * half + rand(-0.6, 0.6),
        rand(-0.5, 1.5),
        groundY + 0.6,
        _p
      );
      spawn(
        _p,
        {x: fwd.x + rand(-3, 3), y: rand(1, 4), z: fwd.z + rand(-3, 3)},
        1.5,
        rand(1.8, 3),
        rand(1, 2),
        rand(5, 8) * (0.7 + strength * 0.6),
        color,
        rand(0.35, 0.6)
      );
    }
  }
}

// The colour of the dust under the plane (null when paved), looked up a
// few times a second while rolling
function groundDustColor() {
  dustCheckTimer -= 1;
  if (dustCheckTimer > 0) return groundDust;
  dustCheckTimer = 10;
  const {x, z} = planeGroup.position;
  if (isPaved(x, z)) {
    groundDust = null;
  } else {
    groundDust = sampleGroundColor(x, z, _rollDust)
      ? _rollDust.lerp(DUST_LIGHTEN, 0.65)
      : DUST_LIGHTEN;
  }
  return groundDust;
}

// Rolling on dirt or grass: a low trail of dust off the wheels, laid every
// DUST_SPACING units travelled, and the propeller's wash blowing dust back
// along the ground while the throttle is open at low speed
function rollingDust(delta, speed) {
  const color = groundDustColor();
  if (!color) return;
  const half = GEAR_HALF_TRACK[activePlaneType] ?? 2;
  const sides = half > 0 ? [-1, 1] : [0];
  const groundY =
    planeGroup.position.y - (state.airplaneModel?.wheelDepth ?? 3);
  const fast = THREE.MathUtils.clamp(speed / 0.6, 0, 1);
  const h = planeGroup.rotation.y;

  // Laid back along the path covered this frame, so the trail stays
  // unbroken at any frame rate
  dustTravel += speed * BASE_FLIGHT_SPEED * 60 * delta;
  const count = Math.min(12, Math.floor(dustTravel / DUST_SPACING));
  dustTravel -= count * DUST_SPACING;
  for (let k = 0; k < count; k++) {
    for (const side of sides) {
      planePoint(
        side * half + rand(-0.5, 0.5),
        k * DUST_SPACING + rand(0, 1.5),
        groundY + 0.5,
        _p
      );
      spawn(
        _p,
        {x: rand(-1.5, 1.5), y: rand(0.5, 2), z: rand(-1.5, 1.5)},
        1,
        rand(1.5, 2.5),
        rand(2, 3),
        rand(4, 6) * (0.7 + 0.6 * fast),
        color,
        0.25 + 0.25 * fast
      );
    }
  }

  // Prop wash: strongest with the throttle open and the plane still slow
  if (activePlaneType === 'buggy' || activePlaneType === 'jet') return;
  const throttle = THREE.MathUtils.clamp(state.targetFlightSpeed || 0, 0, 1);
  const wash = throttle * (1 - fast);
  if (Math.random() > wash * delta * 30) return;
  const props = activePlaneType === 'twin' ? [-1, 1] : [0];
  for (const side of props) {
    planePoint(side * half + rand(-1.5, 1.5), rand(1, 4), groundY + 0.4, _p);
    const back = rand(12, 22) * throttle;
    spawn(
      _p,
      {
        x: Math.sin(h) * back + rand(-3, 3),
        y: rand(0.5, 2),
        z: Math.cos(h) * back + rand(-3, 3),
      },
      0.5,
      rand(1, 1.6),
      rand(0.8, 1.4),
      rand(3.5, 6),
      color,
      0.35 * wash + 0.1
    );
  }
}

// The buggy sliding (state.buggySlide, from buggy.js): smoke off the rear
// tyres on paving, or a thick plume of dust on dirt
function slideSmoke(delta) {
  const slide = state.buggySlide || 0;
  if (slide < 0.15) return;
  const groundY =
    planeGroup.position.y - (state.airplaneModel?.wheelDepth ?? 0);
  const fwd = planeVelocity(_v);
  const color = groundDustColor() || TIRE_SMOKE;
  const count = Math.floor(slide * delta * 70 + Math.random());
  for (let i = 0; i < count; i++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    planePoint(side * 2.6 + rand(-0.4, 0.4), rand(4.0, 5.0), groundY + 0.6, _p);
    spawn(
      _p,
      {
        x: fwd.x * 0.15 + rand(-2, 2),
        y: rand(1, 3),
        z: fwd.z * 0.15 + rand(-2, 2),
      },
      1,
      rand(1.4, 2.4),
      rand(1.5, 2.5),
      rand(6, 10) * (0.6 + 0.4 * slide),
      color,
      rand(0.3, 0.5) * slide
    );
  }
}

// Skimming: flying just over the water (not on it), the propeller's wash
// and the wingtip vortices kick up a rooster tail of spray behind the
// plane and leave a faint line of foam, both fading out by SKIM_HEIGHT
function skim(delta, speed) {
  const {x, y, z} = planeGroup.position;
  const elev = getElevation(x, z);
  if (elev > WATER_LEVEL + 0.1) {
    skimLast.valid = false;
    return;
  }
  const surfaceY =
    WATER_LEVEL +
    waterSwell(x, z, waterUniforms.uTime.value, WATER_LEVEL - elev).height;
  const height =
    y -
    surfaceY -
    (state.airplaneModel?.waterDepth ?? state.airplaneModel?.wheelDepth ?? 4);
  if (height > SKIM_HEIGHT) {
    skimLast.valid = false;
    return;
  }
  const fast = THREE.MathUtils.clamp(speed / 1.2, 0, 1);
  const close = 1 - THREE.MathUtils.clamp(height / SKIM_HEIGHT, 0, 1);
  // Square root so the spray is still clear well up toward SKIM_HEIGHT
  const strength = Math.sqrt(close) * (0.3 + 0.7 * fast);
  const h = planeGroup.rotation.y;
  const fwd = planeVelocity(_v);

  // Foam laid along the path, like the wake
  const here = planePoint(0, 2, WATER_LEVEL, _p);
  if (!skimLast.valid || skimLast.distanceTo(here) > WAKE_SPACING * 20) {
    skimLast.copy(here);
    skimLast.valid = true;
  }
  const steps = Math.floor(skimLast.distanceTo(here) / WAKE_SPACING);
  for (let k = 1; k <= steps; k++) {
    _q.lerpVectors(skimLast, here, k / steps);
    spawnWet(
      _q,
      {x: rand(-2, 2), y: 0, z: rand(-2, 2)},
      0,
      rand(2.5, 3.5),
      rand(3, 4),
      rand(9, 13),
      FOAM,
      // The foam line only shows down low
      0.6 * close * close * strength,
      true
    );
  }
  if (steps > 0) skimLast.copy(here);

  // The rooster tail: spray thrown up and back, carried along a little
  // with the plane
  const count = Math.floor(strength * delta * 90 + Math.random());
  for (let i = 0; i < count; i++) {
    planePoint(rand(-3, 3), rand(2, 8), surfaceY + 0.3, _p);
    const out = rand(-6, 6);
    spawnWet(
      _p,
      {
        x: fwd.x * 0.3 + Math.cos(h) * out,
        y: rand(10, 22) * (0.5 + 0.5 * strength),
        z: fwd.z * 0.3 - Math.sin(h) * out,
      },
      -45,
      rand(0.9, 1.5),
      rand(1.5, 2.5),
      rand(4, 7),
      WHITE,
      rand(0.5, 0.8) * (0.4 + 0.6 * strength)
    );
  }
}

// Airshow smoke from the tail of `plane` (the player's, or a friend's when
// flying together), laid along the flight path from `last` so it stays
// unbroken at any speed and frame rate; it hangs in the sky, spreading and
// drifting up a little, and fades over SMOKE_LIFE seconds. `spread` lays
// the puffs further apart.
function smokeTrail(plane, last, speed, color, spread = 1) {
  const tail = _p.set(0, 0, SMOKE_TAIL);
  plane.localToWorld(tail);
  if (!last.valid || last.distanceTo(tail) > 200) {
    last.copy(tail);
    last.valid = true;
    return;
  }
  // Close enough that young puffs overlap; ~60 a second at cruise, so a
  // full trail is ~1,000 of the pool
  const spacing = Math.max(2.5, (speed * BASE_FLIGHT_SPEED * 60) / 60) * spread;
  const steps = Math.floor(last.distanceTo(tail) / spacing);
  for (let k = 1; k <= steps; k++) {
    _q.lerpVectors(last, tail, k / steps);
    spawn(
      _q,
      {x: rand(-2, 2), y: rand(-1, 1), z: rand(-2, 2)},
      0.4,
      rand(SMOKE_LIFE * 0.8, SMOKE_LIFE),
      rand(6, 7),
      rand(22, 30),
      color,
      0.8
    );
  }
  if (steps > 0) last.copy(tail);
}

// Flying together tints everyone's smoke with their livery, half and half
// with white so it stays soft (setSmokeTint)
const smokeTint = new THREE.Color();
let tinted = false;

/** The smoke colour for a livery (hex), or white when `livery` is null. */
export function smokeColor(livery, out = new THREE.Color()) {
  if (livery === null) return out.copy(SMOKE);
  return out.set(livery).lerp(WHITE, 0.5);
}

/** Tints the player's smoke with a livery (hex), or back to white (null). */
export function setSmokeTint(livery) {
  tinted = livery !== null;
  smokeColor(livery, smokeTint);
}

/** Whether the player's airshow smoke is on. */
export function isSmokeOn() {
  return smokeOn || !!state.mpForceSmoke;
}

/**
 * A friend's smoke for this frame, from their plane (an Object3D) since
 * `last` (a Vector3 kept per plane; set last.valid = false to start afresh).
 */
export function trailSmoke(plane, last, speed, color) {
  if (state.isPaused) return;
  smokeTrail(plane, last, speed, color, 1.5);
}

// Wingtip vapour: thin white streaks off the wingtips while pulling hard
// (loops, Immelmanns and sharp turns), fading in and out with the pull
function wingtipVapour(delta, speed) {
  const pull =
    state.isLooping || state.isDoingImmelmann ? 1 : state.sharpTurnAmount;
  const target = pull * THREE.MathUtils.clamp(speed / 0.8, 0, 1);
  vapour += (target - vapour) * Math.min(1, delta * 3);
  if (vapour < 0.05) {
    for (const last of vapourLast) last.valid = false;
    return;
  }
  const [x, y, z] = WINGTIPS[activePlaneType] ?? WINGTIPS.seaplane;
  [-1, 1].forEach((side, i) => {
    const tip = planeGroup.localToWorld(_p.set(side * x, y, z));
    const last = vapourLast[i];
    if (!last.valid || last.distanceTo(tip) > 200) {
      last.copy(tip);
      last.valid = true;
      return;
    }
    const steps = Math.floor(last.distanceTo(tip) / VAPOUR_SPACING);
    for (let k = 1; k <= steps; k++) {
      _q.lerpVectors(last, tip, k / steps);
      spawn(
        _q,
        {x: rand(-0.5, 0.5), y: rand(-0.5, 0.5), z: rand(-0.5, 0.5)},
        0,
        rand(0.6, 0.9),
        1.6,
        rand(2.5, 3.5),
        WHITE,
        0.4 * vapour
      );
    }
    if (steps > 0) last.copy(tip);
  });
}

// How much of a contrail the air gives here, 0 to 1
function contrailAir() {
  const top = underCloudsCeiling(manualCloudHeight);
  return THREE.MathUtils.smoothstep(
    planeGroup.position.y,
    top - CONTRAILS_BELOW_CEILING.START,
    top - CONTRAILS_BELOW_CEILING.FULL
  );
}

// Contrails from each exhaust, laid along the flight path like the smoke,
// fading in and out with the air and the throttle
function contrails(delta) {
  const exhausts =
    activePlaneType === 'buggy' ? null : EXHAUSTS[activePlaneType];
  const engineOn = (state.targetFlightSpeed || 0) > 0;
  const target = exhausts && engineOn ? contrailAir() : 0;
  contrail += (target - contrail) * Math.min(1, delta * 1.5);
  if (!exhausts || contrail < 0.03) {
    for (const last of contrailLast) last.valid = false;
    return;
  }
  for (let i = exhausts.length; i < contrailLast.length; i++) {
    contrailLast[i].valid = false;
  }
  const look = CONTRAILS[activePlaneType] ?? CONTRAILS.wisp;
  exhausts.forEach(([x, y, z], i) => {
    const pipe = planeGroup.localToWorld(_p.set(x, y, z));
    const last = contrailLast[i];
    if (!last.valid || last.distanceTo(pipe) > 300) {
      last.copy(pipe);
      last.valid = true;
      return;
    }
    const dist = last.distanceTo(pipe);
    const spacing = Math.max(CONTRAIL_SPACING, dist / (CONTRAIL_RATE * delta));
    const steps = Math.floor(dist / spacing);
    // Wider puffs when they're further apart, so the line stays unbroken
    const size0 = Math.max(look.size0, spacing * 1.3);
    for (let k = 1; k <= steps; k++) {
      _q.lerpVectors(last, pipe, k / steps);
      spawn(
        _q,
        {x: rand(-0.3, 0.3), y: rand(-0.3, 0.3), z: rand(-0.3, 0.3)},
        0,
        look.life * (0.5 + 0.5 * contrail) * rand(0.9, 1),
        size0,
        Math.max(look.size1, size0 * 1.5),
        WHITE,
        look.alpha * contrail
      );
    }
    if (steps > 0) last.copy(pipe);
  });
}

// A cough of grey smoke from the exhausts as the engine starts
function engineStartPuff() {
  for (const [x, y, z] of EXHAUSTS[activePlaneType] ?? []) {
    for (let i = 0; i < 10; i++) {
      planeGroup.localToWorld(_p.set(x, y, z));
      _v.set(Math.sign(x) * rand(2, 6), rand(0, 3), rand(4, 12));
      _v.transformDirection(planeGroup.matrixWorld).multiplyScalar(rand(4, 9));
      spawn(
        _p,
        _v,
        1.5,
        rand(1.6, 2.6),
        rand(2, 3),
        rand(6, 9),
        EXHAUST,
        rand(0.35, 0.55)
      );
    }
  }
}

function nearPlane(x, z, range) {
  const dx = x - planeGroup.position.x;
  const dz = z - planeGroup.position.z;
  return dx * dx + dz * dz < range * range;
}

// Foam spreading in a V behind the boats as they drift and patrol, laid as
// they move (flight-camera.js works out where they are)
export function boatWake(boats, scale) {
  if (!boats) return;
  for (const b of boats) {
    if (b.worldX === undefined || b.sunk || b.hidden) continue;
    if (b.wakeX === undefined) {
      b.wakeX = b.worldX;
      b.wakeZ = b.worldZ;
      continue;
    }
    const dx = b.worldX - b.wakeX;
    const dz = b.worldZ - b.wakeZ;
    const d = Math.hypot(dx, dz);
    if (d < BOAT_WAKE_SPACING * scale) continue;
    b.wakeX = b.worldX;
    b.wakeZ = b.worldZ;
    // A jump (far boats only move every few frames)
    if (d > 50 * scale) continue;
    const fx = dx / d;
    const fz = dz / d;
    for (const side of [-1, 1]) {
      // From the corners of the stern, spreading out
      _p.set(
        b.worldX - (fx * 7 + fz * side * 2.5) * scale,
        WATER_LEVEL,
        b.worldZ - (fz * 7 - fx * side * 2.5) * scale
      );
      const out = rand(4, 7) * scale;
      spawnWet(
        _p,
        {x: -fz * side * out, y: 0, z: fx * side * out},
        0,
        rand(7, 10),
        rand(2.5, 3.5) * scale,
        rand(9, 13) * scale,
        FOAM,
        0.5,
        true
      );
    }
  }
}

// Every boat near the plane
function boatWakes() {
  for (const chunk of watercraftChunks) {
    const wp = chunk.userData.worldPosition;
    if (!wp || !nearPlane(wp.x, wp.z, WORLD_RANGE)) continue;
    boatWake(chunk.userData.sailboatPositions, 1);
    boatWake(chunk.userData.pirateShipPositions, 1.4);
  }
}

// Mist rolling out and up from where each waterfall lands
function waterfallMist(delta) {
  for (const foot of waterfallFeet.values()) {
    if (!nearPlane(foot.x, foot.z, WORLD_RANGE)) continue;
    const count = Math.floor(delta * MIST_RATE + Math.random());
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * foot.half;
      _p.set(
        foot.x + Math.cos(a) * r,
        WATER_LEVEL + 2,
        foot.z + Math.sin(a) * r
      );
      const out = rand(15, 30);
      spawnWet(
        _p,
        {x: Math.cos(a) * out, y: rand(15, 30), z: Math.sin(a) * out},
        3,
        rand(5, 7),
        foot.size * 0.2,
        foot.size * rand(0.7, 0.9),
        WHITE,
        0.5
      );
    }
  }
}

// Glowing embers rising out of the volcano's crater, and puffs of ash
// drifting off the top
function volcanoEffects(delta) {
  if (volcanoCrater.y === null) return;
  if (!nearPlane(VOLCANO_X, VOLCANO_Z, VOLCANO_RANGE)) return;
  const lava = volcanoCrater.y;
  let count = Math.floor(delta * EMBER_RATE + Math.random());
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = rand(0, 100);
    _p.set(
      VOLCANO_X + Math.cos(a) * r,
      lava + rand(CRATER_DEPTH * 0.4, CRATER_DEPTH),
      VOLCANO_Z + Math.sin(a) * r
    );
    const out = rand(5, 20);
    spawn(
      _p,
      {x: Math.cos(a) * out, y: rand(30, 60), z: Math.sin(a) * out},
      25,
      rand(5, 8),
      rand(16, 24),
      rand(5, 8),
      EMBER,
      0.95,
      false,
      true
    );
  }
  count = Math.floor(delta * ASH_RATE + Math.random());
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = rand(0, 100);
    _p.set(
      VOLCANO_X + Math.cos(a) * r,
      lava + CRATER_DEPTH,
      VOLCANO_Z + Math.sin(a) * r
    );
    spawn(
      _p,
      {x: rand(10, 20), y: rand(15, 25), z: rand(-5, 5)},
      2,
      rand(14, 20),
      rand(60, 90),
      rand(250, 350),
      ASH,
      0.4
    );
  }
}

// Sparks off a wingtip or nose scraping rock (wall-scrape.js): `count` of
// them at (x, y, z), flung out along (nx, nz) off the wall and back along
// (bx, bz) at up to `speed` units/s, glowing and falling as they fade
const SPARK_HOT = new THREE.Color(1, 0.85, 0.45);
const SPARK_COOL = new THREE.Color(1, 0.45, 0.12);
const _sparkColor = new THREE.Color();
const _sparkVel = {x: 0, y: 0, z: 0};
export function scrapeSparks(x, y, z, nx, nz, bx, bz, speed, count) {
  for (let i = 0; i < count; i++) {
    _p.set(x + rand(-1, 1), y + rand(-0.5, 0.5), z + rand(-1, 1));
    const out = rand(8, 30);
    const back = speed * rand(0.2, 0.6);
    _sparkVel.x = nx * out + bx * back + rand(-6, 6);
    _sparkVel.y = rand(2, 18);
    _sparkVel.z = nz * out + bz * back + rand(-6, 6);
    _sparkColor.lerpColors(SPARK_HOT, SPARK_COOL, Math.random());
    spawn(
      _p,
      _sparkVel,
      -60,
      rand(0.25, 0.55),
      rand(0.9, 1.6),
      0.2,
      _sparkColor,
      1,
      false,
      true
    );
  }
}

/** Turns the airshow smoke on or off; returns whether it's now on. */
// Puffs off a prop knocked over (breakables.js): `count` of them, `color`,
// scattered within `spread` of (x, z) and from y up to y + height, drifting
// up to `rise` units/s
export function propPuffs(
  x,
  y,
  z,
  spread,
  height,
  color,
  count,
  size = 4,
  rise = 3
) {
  for (let i = 0; i < count; i++) {
    _p.set(
      x + rand(-spread, spread),
      y + rand(0, height),
      z + rand(-spread, spread)
    );
    spawn(
      _p,
      {x: rand(-4, 4), y: rand(0.5, rise), z: rand(-4, 4)},
      0.5,
      rand(2, 3.5),
      size * rand(0.4, 0.7),
      size * rand(1.2, 1.8),
      color,
      rand(0.35, 0.6)
    );
  }
}

// Snow thrown up by skis (ski.js): one soft puff leaving (x, y, z) at v,
// `size` units across as it settles (uses moonlit water light at night so it
// reads as bright snow rather than dark brown dust against blue moonlit snow)
const SNOW = new THREE.Color(0.97, 0.985, 1);
export function snowPuff(x, y, z, v, size, life) {
  spawnWet(
    _p.set(x, y, z),
    v,
    -20,
    life,
    size * 0.35,
    size,
    SNOW,
    rand(0.55, 0.85)
  );
}

// Crisp, fast-arcing snow grains/clumps paired with soft ski powder puffs
export function snowFleck(x, y, z, v, size, life) {
  spawnWet(
    _p.set(x, y, z),
    v,
    -38,
    life,
    size,
    size * 0.65,
    SNOW,
    rand(0.82, 0.98)
  );
}

// What a golf ball or a club throws up (golf.js): `count` bits of `color`,
// `size` units across, up at `speed` units/s and along (dx, dz), falling
// back. Loose stuff (sand, snow) spreads out as it goes; turf doesn't.
const _bit = new THREE.Color();
export function throwUp(x, y, z, color, count, size, speed, dx, dz, loose) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const out = speed * rand(0.05, 0.4);
    const along = speed * rand(0.1, 0.7);
    _bit.copy(color).multiplyScalar(rand(0.82, 1.08));
    const wide = size * rand(0.6, 1.2);
    spawn(
      _p.set(x + rand(-0.5, 0.5), y + 0.3, z + rand(-0.5, 0.5)),
      {
        x: Math.cos(a) * out + dx * along,
        y: speed * rand(0.4, 1),
        z: Math.sin(a) * out + dz * along,
      },
      -40,
      rand(0.5, 0.9),
      wide,
      wide * (loose ? 2.6 : 0.8),
      _bit,
      loose ? rand(0.5, 0.85) : 1
    );
  }
}

// Leaves, petals or needles shaken off a tree (breakables.js): `count` of
// them in `color` (give or take a shade), from within `spread` of (x, z) and
// y up to y + height, popped out from the trunk at up to `pop` units/s and
// carried along (dx, dz) at `push` units/s, then fluttering down to `ground`.
// shape: 1 leaf, 2 petal, 3 pine needle.
export const LEAF = 1;
export const PETAL = 2;
export const NEEDLE = 3;
// How fast they settle to falling (units/s)
const LEAF_FALL = 3.2;
const _leafColor = new THREE.Color();
const _leafVel = {x: 0, y: 0, z: 0};
const LEAF_DARK = new THREE.Color(0, 0, 0);
export function leafBurst(
  x,
  y,
  z,
  spread,
  height,
  ground,
  color,
  count,
  shape = LEAF,
  size = 1.1,
  pop = 10,
  dx = 0,
  dz = 0,
  push = 0
) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * spread;
    _p.set(x + Math.cos(a) * r, y + rand(0, height), z + Math.sin(a) * r);
    const out = pop * rand(0.3, 1);
    const along = push * rand(0.2, 1);
    _leafVel.x = Math.cos(a) * out + dx * along;
    _leafVel.y = rand(0.2, 0.8) * pop;
    _leafVel.z = Math.sin(a) * out + dz * along;
    // Some a little darker, some a little sunnier
    const shade = rand(-0.15, 0.2);
    if (shade < 0) _leafColor.copy(color).lerp(LEAF_DARK, -shade);
    else _leafColor.copy(color).lerp(WHITE, shade);
    const fall = LEAF_FALL * rand(0.7, 1.3) * (shape === NEEDLE ? 1.6 : 1);
    // Gone about as it reaches the ground
    const life = Math.min(9, Math.max(1.5, (_p.y - ground) / fall + 1.2));
    spawn(
      _p,
      _leafVel,
      -fall,
      life * rand(0.85, 1.1),
      size * rand(0.7, 1.2),
      -shape,
      _leafColor,
      1
    );
  }
}

// Spores off a knocked-over mushroom (breakables.js): `count` glowing motes
// of `color` and paler, from around the cap (within `spread` of (x, z), y up
// to y + height), that drift slowly up and away and twinkle out over
// several seconds
const _spore = new THREE.Color();
export function sporeBurst(x, y, z, spread, height, color, count, size = 1.5) {
  for (let i = 0; i < count; i++) {
    _p.set(
      x + rand(-spread, spread),
      y + rand(0, height),
      z + rand(-spread, spread)
    );
    _spore.copy(color).lerp(WHITE, rand(0, 0.6));
    spawn(
      _p,
      {
        x: rand(-1, 1) * spread * 0.25,
        y: rand(0.5, 2.5) + height * 0.05,
        z: rand(-1, 1) * spread * 0.25,
      },
      rand(0.2, 0.6),
      rand(5, 9),
      size * rand(0.6, 1),
      size * rand(1.4, 2.2),
      _spore,
      rand(0.7, 0.95),
      false,
      true
    );
  }
}

// A whale's blow (whales.js): a tall column of mist that rises, spreads and
// drifts away
export function whaleBlow(x, z) {
  for (let i = 0; i < 28; i++) {
    _p.set(x + rand(-1, 1), WATER_LEVEL + 2, z + rand(-1, 1));
    _v.set(rand(-2, 2), rand(16, 34), rand(-2, 2));
    spawn(
      _p,
      _v,
      -6,
      rand(1.6, 2.8),
      rand(1.5, 2.5),
      rand(7, 12),
      WHITE,
      rand(0.5, 0.75)
    );
  }
}

// White water where a whale's back or tail breaks the surface, and a patch
// of foam left on it
export function whaleSplash(x, z, size) {
  for (let i = 0; i < Math.round(12 * size); i++) {
    _p.set(x + rand(-4, 4) * size, WATER_LEVEL + 0.5, z + rand(-4, 4) * size);
    _v.set(rand(-5, 5), rand(6, 16) * size, rand(-5, 5));
    spawnWet(
      _p,
      _v,
      -40,
      rand(0.9, 1.5),
      rand(2, 3.5),
      rand(5, 8),
      WHITE,
      rand(0.6, 0.85)
    );
  }
  for (let i = 0; i < 8; i++) {
    _p.set(x + rand(-5, 5) * size, WATER_LEVEL + 0.3, z + rand(-5, 5) * size);
    _v.set(0, 0, 0);
    spawnWet(
      _p,
      _v,
      0,
      rand(3, 4.5),
      rand(6, 9) * size,
      rand(12, 18) * size,
      FOAM,
      0.5,
      true
    );
  }
}

// A package's flare (package-flare.js): a puff of pale smoke rising from
// (x, y, z) to drift off on the wind, and `sparks` hot pink-red sparks
// spitting from it
// A soft red, the colour of signal smoke, so it shows on a pale sky
const FLARE_SMOKE = new THREE.Color(0.96, 0.58, 0.52);
const FLARE_HOT = new THREE.Color(1, 0.55, 0.5);
const FLARE_RED = new THREE.Color(1, 0.12, 0.1);
const _flareColor = new THREE.Color();
const _flareVel = {x: 0, y: 0, z: 0};
export function flareSmoke(x, y, z) {
  _p.set(x + rand(-0.4, 0.4), y, z + rand(-0.4, 0.4));
  _flareVel.x = rand(-1, 1);
  _flareVel.y = rand(10, 14);
  _flareVel.z = rand(-1, 1);
  // Warm smoke keeps rising (a small upward pull) as the wind bends it over
  spawn(
    _p,
    _flareVel,
    2.2,
    rand(11, 15),
    rand(2.5, 3.5),
    rand(26, 36),
    FLARE_SMOKE,
    rand(0.38, 0.5)
  );
}
export function flareSparks(x, y, z, sparks) {
  for (let i = 0; i < sparks; i++) {
    _p.set(x + rand(-0.3, 0.3), y + rand(0, 0.4), z + rand(-0.3, 0.3));
    _flareVel.x = rand(-4, 4);
    _flareVel.y = rand(2, 9);
    _flareVel.z = rand(-4, 4);
    _flareColor.lerpColors(FLARE_HOT, FLARE_RED, Math.random());
    spawn(
      _p,
      _flareVel,
      -20,
      rand(0.25, 0.5),
      rand(0.8, 1.3),
      0.2,
      _flareColor,
      1,
      false,
      true
    );
  }
}

const WATER_JET_COLOR = new THREE.Color(0.42, 0.8, 1.0);
const WATER_DROP_COLOR = new THREE.Color(0.2, 0.65, 0.96);
const _jetVel = {x: 0, y: 0, z: 0};

// Pressurized water jet, standpipe geyser, or tumbling tank cascade
// (breakables.js): spawns `count` wet droplets around (x, y, z) launched near
// (vx, vy, vz) with lateral spread. Reuses the shared instanced particle pool.
export function waterJet(
  x,
  y,
  z,
  vx,
  vy,
  vz,
  spread = 2.5,
  count = 6,
  size0 = 1.6,
  size1 = 5.5,
  life = 1.1,
  gravity = -38
) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * spread;
    _p.set(x + Math.cos(a) * r, y + rand(-0.4, 0.8), z + Math.sin(a) * r);
    const s = rand(0.78, 1.22);
    const isDrop = i % 3 === 1;
    const fan = isDrop ? spread * 4.5 : spread * 1.4;
    _jetVel.x = vx * s + Math.cos(a) * rand(0.4, 1.1) * fan;
    _jetVel.y = vy * s + (isDrop ? rand(-6, 2) : rand(-2, 4));
    _jetVel.z = vz * s + Math.sin(a) * rand(0.4, 1.1) * fan;
    spawnWet(
      _p,
      _jetVel,
      isDrop ? gravity * 1.35 : gravity,
      life * rand(0.75, 1.2),
      size0 * (isDrop ? rand(0.55, 0.85) : rand(0.7, 1.2)),
      size1 * (isDrop ? rand(0.5, 0.8) : rand(0.8, 1.3)),
      i % 3 === 0 ? WHITE : isDrop ? WATER_DROP_COLOR : WATER_JET_COLOR,
      isDrop ? rand(0.75, 0.95) : rand(0.62, 0.88)
    );
  }
}

// Massive ground-slam water deluge (waterTower tank landing): tall radial
// curtains of arcing cyan-white water tuned for DRAG = 1.6 plus lingering mist.
export function waterDeluge(x, y, z, radius = 16, count = 64) {
  const half = Math.max(12, Math.round(count * 0.65));
  for (let i = 0; i < half; i++) {
    const a = (i / half) * Math.PI * 2 + rand(-0.18, 0.18);
    const r = rand(1, radius * 0.65);
    _p.set(x + Math.cos(a) * r, y + rand(0.5, 3.5), z + Math.sin(a) * r);
    const out = rand(22, 46) * (radius / 16);
    _jetVel.x = Math.cos(a) * out;
    _jetVel.y = rand(48, 82);
    _jetVel.z = Math.sin(a) * out;
    spawnWet(
      _p,
      _jetVel,
      -26,
      rand(1.8, 2.8),
      rand(3.8, 6.2),
      rand(13, 22),
      i % 3 === 0 ? WHITE : i % 3 === 1 ? WATER_DROP_COLOR : WATER_JET_COLOR,
      rand(0.76, 0.96)
    );
  }
  const mist = Math.max(10, count - half);
  for (let i = 0; i < mist; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = rand(0, radius * 1.1);
    _p.set(x + Math.cos(a) * r, y + rand(1.5, 6), z + Math.sin(a) * r);
    _jetVel.x = Math.cos(a) * rand(8, 22);
    _jetVel.y = rand(6, 16);
    _jetVel.z = Math.sin(a) * rand(8, 22);
    spawnWet(
      _p,
      _jetVel,
      -1.5,
      rand(3.0, 4.6),
      rand(7, 11),
      rand(20, 32),
      i % 2 === 0 ? WATER_JET_COLOR : WHITE,
      rand(0.62, 0.84)
    );
  }
}

// Dense billowing cloud burst (flour bombs, golden straw/chaff clouds, heavy
// impact dust, snow flurries) on the shared instanced particle pool.
export function cloudBurst(
  x,
  y,
  z,
  spread,
  height,
  color,
  count = 40,
  size0 = 6,
  size1 = 20,
  rise = 10,
  alpha = 0.78,
  life = 3.2
) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * spread;
    _p.set(x + Math.cos(a) * r, y + rand(0, height), z + Math.sin(a) * r);
    const out = rand(6, 18);
    _jetVel.x = Math.cos(a) * out;
    _jetVel.y = rand(rise * 0.4, rise * 1.25);
    _jetVel.z = Math.sin(a) * out;
    spawn(
      _p,
      _jetVel,
      1.2,
      life * rand(0.78, 1.22),
      size0 * rand(0.75, 1.25),
      size1 * rand(0.8, 1.25),
      color,
      alpha * rand(0.82, 1.0)
    );
  }
}

// Glowing sparks, glitter, or electrical arc shower (breakables.js): bursts
// `count` emissive motes blending between `colorA` and `colorB`.
const _burstColor = new THREE.Color();
export function sparkBurst(
  x,
  y,
  z,
  count = 16,
  colorA = SPARK_HOT,
  colorB = SPARK_COOL,
  speed = 22,
  gravity = -45,
  size0 = 1.1
) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const elev = rand(-0.2, 1.0);
    const spd = speed * rand(0.35, 1.15);
    _p.set(x + rand(-0.8, 0.8), y + rand(-0.5, 0.8), z + rand(-0.8, 0.8));
    _jetVel.x = Math.cos(a) * spd;
    _jetVel.y = Math.max(2, elev * spd + rand(2, 8));
    _jetVel.z = Math.sin(a) * spd;
    _burstColor.lerpColors(colorA, colorB, Math.random());
    spawn(
      _p,
      _jetVel,
      gravity,
      rand(0.35, 0.85),
      size0 * rand(0.7, 1.3),
      0.18,
      _burstColor,
      1,
      false,
      true
    );
  }
}

// Expanding flat foam/bubble ring on the water surface for capsizing boats and
// belly-flopping penguins (breakables.js).
export function bubbleRing(x, y, z, radius = 6, count = 16) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand(-0.12, 0.12);
    const r = radius * rand(0.45, 0.85);
    _p.set(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
    const out = rand(4, 9);
    _jetVel.x = Math.cos(a) * out;
    _jetVel.y = 0;
    _jetVel.z = Math.sin(a) * out;
    spawnWet(
      _p,
      _jetVel,
      0,
      rand(1.8, 3.0),
      rand(1.6, 2.8),
      rand(5, 9),
      FOAM,
      rand(0.55, 0.8),
      true
    );
  }
}

export function toggleSmoke() {
  smokeOn = !smokeOn;
  smokeLast.valid = false;
  return smokeOn;
}

/** Per frame: spawns the plane's effects and moves the pool's clock. */
export function updateParticles(delta) {
  if (state.isPaused || delta <= 0) return;
  uniforms.uTime.value += delta;
  const now = uniforms.uTime.value;

  // Darker at night, like the chimney smoke
  const dayFac = THREE.MathUtils.clamp(state.dayFactor, 0, 1);
  const light = 0.3 + 0.7 * dayFac;
  uniforms.uLight.value.setRGB(light, light, light * 1.04);
  uniforms.uWaterLight.value.copy(WATER_NIGHT_LIGHT).lerp(WHITE, dayFac);
  uniforms.uSunColor.value.copy(dirLight.color);
  const clearSky =
    1 - THREE.MathUtils.smoothstep(skyUniforms.uCloudDensity.value, 0.45, 0.92);
  uniforms.uSunDirect.value =
    THREE.MathUtils.smoothstep(state.sunY, 0.0, 0.16) *
    (0.25 + 0.75 * clearSky);

  // Vertical speed (units/s, positive falling), smoothed
  const y = planeGroup.position.y;
  if (lastY !== null) {
    const rate = (lastY - y) / delta;
    fallRate += (rate - fallRate) * Math.min(1, delta * 4);
  }
  lastY = y;

  const onWater = state.isOnWater;
  const wheels = isOnWheels();
  const speed = Math.max(0, state.flightSpeedMultiplier || 0);
  if (activePlaneType !== lastVehicle) {
    lastVehicle = activePlaneType;
    smokeLast.valid = false;
    skimLast.valid = false;
    for (const last of lastStern) last.valid = false;
    for (const last of vapourLast) last.valid = false;
    for (const last of contrailLast) last.valid = false;
  }
  // Ignore the spawn and teleports settling
  settleTime += delta;
  if (!state.isFreeCamera && !state.isCrashed) {
    const specialSmoke =
      activePlaneType === 'buggy' ? null : rushTrail() || tripTrail();
    const trail = isSmokeOn() || specialSmoke;
    if (specialSmoke) {
      // (a shattered crystal's rush or knocked mushroom's trip)
      smokeTrail(planeGroup, smokeLast, speed, specialSmoke);
    } else if (isSmokeOn()) {
      smokeTrail(planeGroup, smokeLast, speed, tinted ? smokeTint : SMOKE);
    } else {
      smokeLast.valid = false;
    }
    // Contrails only when no smoke trail is laying (keeps the pool bounded)
    if (!trail && !wheels && !onWater) {
      contrails(delta);
    } else {
      contrail = 0;
      for (const last of contrailLast) last.valid = false;
    }
    if (!wheels && !onWater) wingtipVapour(delta, speed);
    else vapour = 0;
  }
  if (!state.isFreeCamera && !state.isCrashed && settleTime > 2) {
    const impact = THREE.MathUtils.clamp(
      0.3 + fallRate / 60 + speed * 0.3,
      0,
      1
    );
    if (onWater && lastWater === false) splash(impact);
    if (wheels && lastWheels === false && !onWater) touchdownPuff(impact);
    if (onWater && speed > WAKE_MIN_SPEED) wake(delta, speed);
    if (wheels && !onWater) rollingDust(delta, speed);
    if (activePlaneType === 'buggy' && !onWater) slideSmoke(delta);
    if (!wheels && !onWater) skim(delta, speed);
    else skimLast.valid = false;
    rainOnVehicle(delta);
    const target = state.targetFlightSpeed || 0;
    if (lastTarget === 0 && target > 0 && speed < 0.05) engineStartPuff();
    lastTarget = target;
  } else if (state.isCrashed) {
    smokeLast.valid = false;
    contrail = 0;
    for (const last of contrailLast) last.valid = false;
    skimLast.valid = false;
    vapour = 0;
  }
  boatWakes();
  waterfallMist(delta);
  volcanoEffects(delta);
  if (!onWater) for (const last of lastStern) last.valid = false;
  lastWater = onWater;
  lastWheels = wheels;

  uploadSpawned();
  mesh.visible = now < allDeadAt;
}
