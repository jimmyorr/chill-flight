// --- THE FERRY ---
// A paddle steamer crossing the bay between the shore by Meadow Field and
// the lighthouse island and on to the golf island, on the course
// ferry-logic.js finds in each world, calling at a wooden landing at each
// (ferry-models.js has the models).
// After dark its windows and strings of bulbs are lit, and shine on the
// water round it. It's scenery, so each screen has its own ferry. ?ferry=0
// leaves the ship out, ?ferryAt=0.25 stands it that far round its course (0
// at the mainland landing).
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {WATER_LEVEL, createMaterial, terrainUniforms} from './constants.js';
import {getCameraWorldPosition} from './sky.js';
import {WIND_DIR_X, WIND_DIR_Z} from './terrain-gen.js';
import {
  houseWindowGlow,
  houseWindowMat,
  lighthouseBeamMat,
  useInstancedDepthMaterial,
} from './terrain-geometry.js';
import {globalInstancer} from './terrain-chunks.js';
import {planeGroup} from './airplane.js';
import {boatMat} from './boat-models.js';
import {boatWake} from './particles.js';
import {alphaTexture, headMat} from './road-traffic.js';
import {playFerryHorn} from './sfx-events.js';
import {puffGeometry} from './rail-models.js';
import {FERRY, ferryAt, makeFerry, stepFerry} from './ferry-logic.js';
import {
  FERRY_BOXES,
  FERRY_PARTS,
  ferryModel,
  landingModel,
} from './ferry-models.js';

const params = new URLSearchParams(window.location.search);
// Units from the camera: its shadow, its mirror image, and its wake
const SHADOWS_NEAR = 900;
const MIRROR_NEAR = 1500;
const WAKE_NEAR = 2500;
// Its horn is heard this far off
const HEAR = 1500;
const PUFFS = 52;
const PUFF_LIFE = 7;
const PUFF_EVERY = 6; // units

const course =
  ChillFlightLogic.SHOW_OBJECTS !== false
    ? ChillFlightLogic.ferryCourse()
    : null;
const running = course && params.get('ferry') !== '0';
const standAt = params.has('ferryAt') ? Number(params.get('ferryAt')) : null;

/** The ferry as it is, null with none: {s, speed, wait, x, z, yaw, matrix}. */
export let ferry = null;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

// (userData.rail: drawn once while loading, with the train: train.js)
const instances = (geo, mat, count = 1, parent = scene) => {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.boundingSphere = new THREE.Sphere();
  mesh.userData.rail = true;
  parent.add(mesh);
  return mesh;
};
// Glass whose instance color says which of the houses' windows it's lit with
const glassMesh = (geo) => {
  const mesh = instances(geo, houseWindowMat);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(3),
    3
  );
  return mesh;
};

/** The sun's shadows on the ship: off while you're aboard, where they're too
 *  coarse to look at (ferryDeck). */
export function shadeFerry(on) {
  for (const mesh of [body, glass, wheels]) mesh.receiveShadow = on;
}

// --- THE LANDINGS ---
const landings = (course?.landings ?? []).map((l) => {
  const {body, glass} = landingModel(l.length);
  _m.makeRotationY(Math.atan2(l.dx, l.dz)).setPosition(l.x, WATER_LEVEL, l.z);
  const meshes = [instances(body, boatMat), glassMesh(glass)];
  for (const mesh of meshes) {
    mesh.setMatrixAt(0, _m);
    mesh.boundingSphere.center.set(
      (l.x + l.berth.x) / 2,
      WATER_LEVEL,
      (l.z + l.berth.z) / 2
    );
    mesh.boundingSphere.radius = l.length / 2 + 50;
  }
  meshes[0].name = 'ferry-landing';
  return {...l, meshes};
});

// --- THE SHIP ---
let body;
let glass;
let wheels;
let shadows;
let smoke;
let glow;
let lamp;
if (running) {
  ferry = makeFerry((standAt ?? 0.1) * course.total);
  Object.assign(ferry, {x: 0, z: 0, yaw: 0, matrix: new THREE.Matrix4()});
  const model = ferryModel();
  body = instances(model.body, boatMat);
  body.name = 'ferry';
  glass = glassMesh(model.glass);
  wheels = instances(model.wheel, boatMat, 2);
  shadows = instances(
    new THREE.BoxGeometry(1, 1, 1),
    boatMat,
    FERRY_BOXES.length,
    globalInstancer.shadowGroup
  );
  shadows.castShadow = true;
  useInstancedDepthMaterial(shadows);
  smoke = instances(
    puffGeometry(),
    createMaterial({
      color: 0xe6e2da,
      roughness: 1,
      emissive: 0xc8d2e0,
      emissiveIntensity: 0.3,
      flatShading: false,
    }),
    PUFFS
  );
  smoke.receiveShadow = false;
  lamp = new THREE.Sprite(headMat.clone());
  lamp.scale.set(0.014, 0.014, 1);
  lamp.visible = false;
  scene.add(lamp);
  // Its light on the water round it (blended as the lighthouses' beams)
  const glowMat = lighthouseBeamMat.clone();
  glowMat.vertexColors = false;
  glowMat.side = THREE.FrontSide;
  glowMat.color.set(0xffb45a);
  glowMat.map = alphaTexture(64, 64, (x, y) => {
    const d = Math.max(0, 1 - Math.hypot(x - 32, y - 32) / 32);
    return d * d;
  });
  glow = new THREE.Mesh(
    new THREE.PlaneGeometry(130, 250).rotateX(-Math.PI / 2),
    glowMat
  );
  glow.renderOrder = 2; // (over the sea)
  glow.matrixAutoUpdate = false;
  glow.visible = false;
  glow.userData.rail = true;
  glow.userData.skipWaterReflection = true;
  scene.add(glow);
}

// --- ITS SMOKE ---
const puffs = []; // {x, y, z, age, id}, the newest last
let puffId = 0;
let sincePuff = 0;
const windLength = Math.hypot(WIND_DIR_X, WIND_DIR_Z) || 1;
const hash = (n) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};
const funnel = (m) =>
  _p.set(0, FERRY_PARTS.FUNNEL.y, FERRY_PARTS.FUNNEL.z).applyMatrix4(m);
// The trail it would have left by now, as it comes into view
const _was = {};
function trailBehind() {
  puffs.length = 0;
  if (!ferry.speed) return;
  for (let k = PUFFS - 1; k >= 0; k--) {
    const back = k * PUFF_EVERY;
    if (back / ferry.speed > PUFF_LIFE) continue;
    ferryAt(course, ferry.s - back, _was);
    puffs.push({
      x: _was.x,
      y: WATER_LEVEL + FERRY_PARTS.FUNNEL.y,
      z: _was.z,
      age: back / ferry.speed,
      id: puffId++,
    });
  }
}
function updateSmoke(delta) {
  // (at a landing it breathes a little now and then)
  sincePuff += Math.max(ferry.speed, 7) * delta;
  if (sincePuff > PUFF_EVERY) {
    sincePuff %= PUFF_EVERY;
    funnel(ferry.matrix);
    puffs.push({x: _p.x, y: _p.y, z: _p.z, age: 0, id: puffId++});
    if (puffs.length > PUFFS) puffs.shift();
  }
  while (puffs.length && puffs[0].age > PUFF_LIFE) puffs.shift();
  const ball = smoke.boundingSphere;
  ball.center.copy(funnel(ferry.matrix));
  ball.radius = 30;
  let n = 0;
  for (const puff of puffs) {
    puff.age += delta;
    const t = puff.age / PUFF_LIFE;
    if (t >= 1) continue;
    const grow = 1.7 + 6.5 * Math.pow(t, 0.6) * (0.4 + 1.1 * hash(puff.id));
    const r = grow * (t > 0.45 ? Math.pow((1 - t) / 0.55, 0.7) : 1);
    _p.set(
      puff.x +
        (WIND_DIR_X / windLength) * puff.age * 7 +
        (hash(puff.id + 0.3) - 0.5) * grow * 1.5,
      puff.y +
        8 * (1 - Math.exp(-puff.age)) +
        puff.age * 2.4 +
        (hash(puff.id + 0.6) - 0.5) * grow * 1.2,
      puff.z +
        (WIND_DIR_Z / windLength) * puff.age * 7 +
        (hash(puff.id + 0.9) - 0.5) * grow * 1.5
    );
    ball.radius = Math.max(ball.radius, _p.distanceTo(ball.center) + 10);
    _e.set(hash(puff.id) * 6, hash(puff.id + 0.2) * 6, 0, 'XYZ');
    smoke.setMatrixAt(
      n++,
      _m.compose(_p, _q.setFromEuler(_e), _s.set(r, r * 0.86, r))
    );
  }
  smoke.count = n;
  smoke.visible = n > 0;
  smoke.instanceMatrix.needsUpdate = true;
}

// --- FRAME BY FRAME ---
/** Calls fn(key, x, y, z, radius) for each part of the ship in reach of
 *  (x, z), for bumps (bumps.js). */
export function forEachFerryPart(x, z, fn) {
  if (!ferry) return;
  if (Math.abs(ferry.x - x) > 200 || Math.abs(ferry.z - z) > 200) return;
  FERRY_PARTS.BALLS.forEach(([bx, by, bz, r], k) => {
    _p.set(bx, by, bz).applyMatrix4(ferry.matrix);
    fn(`ferry~${k}`, _p.x, _p.y, _p.z, r);
  });
}

function placeShip() {
  const {WHEEL, LAMP} = FERRY_PARTS;
  body.setMatrixAt(0, ferry.matrix);
  glass.setMatrixAt(0, ferry.matrix);
  [-1, 1].forEach((side, i) => {
    _m.makeRotationX(turn).setPosition(side * WHEEL.x, WHEEL.y, WHEEL.z);
    wheels.setMatrixAt(i, _m.premultiply(ferry.matrix));
  });
  FERRY_BOXES.forEach(([w, h, l, y, z], i) => {
    _m.makeScale(w, h, l).setPosition(0, y, z);
    shadows.setMatrixAt(i, _m.premultiply(ferry.matrix));
  });
  for (const mesh of [body, glass, wheels, shadows]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingSphere.center.set(ferry.x, WATER_LEVEL + 15, ferry.z);
    mesh.boundingSphere.radius = 92;
  }
  lamp.position.set(0, LAMP.y, LAMP.z).applyMatrix4(ferry.matrix);
  glow.matrix.makeRotationY(ferry.yaw);
  glow.matrix.setPosition(ferry.x, WATER_LEVEL + 0.6, ferry.z);
}

/** Whether it's lying at the golf island's landing, to get off and play. */
export function ferryAtGolf() {
  const golf = landings[2];
  return Boolean(
    golf &&
    ferry?.wait > 0 &&
    Math.hypot(ferry.x - golf.berth.x, ferry.z - golf.berth.z) < 60
  );
}

let turn = 0; // The paddle wheels
let rocking = 0; // s
let inView = false;
const wakes = [];
/** Called once per frame while flying (not while paused). */
export function updateFerry(delta) {
  if (!course || state.isPaused) return;
  const eye = getCameraWorldPosition();
  const reach = terrainUniforms.uRenderRadius.value + 200;
  // Lit with whichever of the houses' windows are the brightest
  const lit = houseWindowGlow.value;
  const most = Math.max(...lit);
  const pool = lit.indexOf(most) / (lit.length - 1);
  const light = (mesh) => {
    if (mesh.instanceColor.getX(0) === pool) return;
    mesh.instanceColor.setX(0, pool);
    mesh.instanceColor.needsUpdate = true;
  };
  for (const l of landings) {
    const near = Math.hypot(l.x - eye.x, l.z - eye.z) < reach;
    for (const mesh of l.meshes) mesh.visible = near;
    if (near) light(l.meshes[1]);
  }
  if (!ferry) return;
  let event = null;
  if (standAt === null) event = stepFerry(ferry, course, delta);
  ferryAt(course, ferry.s, ferry);
  const far = Math.hypot(ferry.x - eye.x, ferry.z - eye.z);
  rocking += delta;
  _e.set(
    Math.sin(rocking * 0.7) * 0.006,
    ferry.yaw,
    Math.sin(rocking * 0.5) * 0.014,
    'YXZ'
  );
  ferry.matrix.compose(
    _p.set(ferry.x, WATER_LEVEL + Math.sin(rocking * 0.6) * 0.2, ferry.z),
    _q.setFromEuler(_e),
    _one
  );
  if (event) {
    const at = state.isFreeCamera ? eye : planeGroup.position;
    playFerryHorn(1 - Math.hypot(ferry.x - at.x, ferry.z - at.z) / HEAR);
  }
  const see = far < reach;
  if (see !== inView) {
    inView = see;
    for (const mesh of [body, glass, wheels, shadows]) mesh.visible = see;
    smoke.visible = glow.visible = lamp.visible = false;
    if (see) trailBehind();
  }
  if (!see) return;
  turn += (ferry.speed * delta) / FERRY_PARTS.WHEEL.r;
  placeShip();
  shadows.visible = far < SHADOWS_NEAR + FERRY.RADIUS;
  for (const mesh of [body, glass, wheels, smoke]) {
    mesh.userData.skipWaterReflection = far > MIRROR_NEAR;
  }
  updateSmoke(delta);
  if (far < WAKE_NEAR) {
    ferry.worldX = ferry.x;
    ferry.worldZ = ferry.z;
    wakes[0] = ferry;
    boatWake(wakes, 2.4);
  }
  light(glass);
  const bright = Math.min(1, most / 2);
  glow.visible = bright > 0.01;
  glow.material.opacity = bright * 0.5;
  const night = 1 - THREE.MathUtils.smoothstep(state.dayFactor, 0.3, 0.8);
  lamp.material.opacity = night;
  lamp.visible = night > 0.001;
}
