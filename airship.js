// --- THE AIRSHIP ---
// One silver airship on a slow round of the sights: the lighthouse, the
// falls, the great peak, the volcano, the canyon and Lagoon Bay
// (airship-logic.js lays its course, airship-models.js has the model). Slow
// enough to fly alongside, solid enough to bump into, and lit up after
// dark. It goes by the world clock, so everyone meets it in the same place.
// ?airship=0 leaves it out, ?airshipAt=0.25 stands it that far round.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {WATER_LEVEL, terrainUniforms} from './constants.js';
import {getCameraWorldPosition} from './sky.js';
import {
  getElevation,
  houseWindowGlow,
  houseWindowMat,
  useInstancedDepthMaterial,
} from './terrain-geometry.js';
import {globalInstancer} from './terrain-chunks.js';
import {boatMat} from './boat-models.js';
import {
  AIRSHIP,
  climbTour,
  layTour,
  tourAt,
  tourClock,
  tourStops,
} from './airship-logic.js';
import {SHIP, airshipModel} from './airship-models.js';

const params = new URLSearchParams(window.location.search);
const enabled =
  ChillFlightLogic.SHOW_OBJECTS !== false &&
  !ChillFlightLogic.customMap &&
  params.get('airship') !== '0';
const standAt = params.has('airshipAt')
  ? Number(params.get('airshipAt'))
  : null;
const SHADOW_NEAR = 1500;
const MIRROR_NEAR = 1800;
// Heights looked up a frame, until its course is known
const LOOKUPS = 16;

/** Whether there is one this time. */
export const AIRSHIP_ON = enabled;

/** Where it is, null until its course is known: {s, x, y, z, yaw, climb,
 *  matrix}. */
export let airship = null;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

// (userData.rail: drawn once while loading, with the train: train.js)
const instances = (geo, mat, count = 1, parent = scene) => {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 180);
  mesh.userData.rail = true;
  parent.add(mesh);
  return mesh;
};

let body;
let glass;
let props;
let shadow;
let open;
let climbing = null;
let tour = null;
if (enabled) {
  const model = airshipModel();
  open = model.open;
  body = instances(model.body, boatMat);
  body.name = 'airship';
  glass = instances(model.glass, houseWindowMat);
  glass.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(3),
    3
  );
  props = instances(model.prop, boatMat, SHIP.PROPS.length);
  shadow = instances(model.body, boatMat, 1, globalInstancer.shadowGroup);
  shadow.castShadow = true;
  useInstancedDepthMaterial(shadow);
  const path = ChillFlightLogic.CANYON_PATH[2];
  climbing = climbTour(
    layTour(
      tourStops(
        {x: ChillFlightLogic.FALLS_X, z: ChillFlightLogic.FALLS_Z},
        {x: path[0] * 5000, z: -path[1] * 5000}
      )
    ),
    (x, z) => Math.max(WATER_LEVEL, getElevation(x, z))
  );
}

/** Calls fn(key, x, y, z, radius) for each part of the ship in reach of
 *  (x, z), for bumps (bumps.js). */
export function forEachAirshipPart(x, z, fn) {
  if (!airship) return;
  if (Math.abs(airship.x - x) > 260 || Math.abs(airship.z - z) > 260) return;
  SHIP.BALLS.forEach(([bx, by, bz, r], k) => {
    _p.set(bx, by, bz).applyMatrix4(airship.matrix);
    fn(`airship~${k}`, _p.x, _p.y, _p.z, r);
  });
}

/** Leaves out the gondola, for its room to be drawn instead (airship-ride.js),
 *  or puts it back. */
export function openGondola(aboard) {
  body.geometry.setDrawRange(0, aboard ? open.body : Infinity);
  glass.geometry.setDrawRange(0, aboard ? open.glass : Infinity);
}

let seconds = 0;
let inView = false;
let pace = 1; // It hurries a little with you aboard (airship-ride.js)
/** Called once per frame while flying (not while paused). */
export function updateAirship(delta) {
  if (!enabled || state.isPaused) return;
  if (climbing) {
    const budget = params.get('ride') === 'airship' ? Infinity : LOOKUPS;
    for (let i = 0; i < budget && climbing; i++) {
      const {done, value} = climbing.next();
      if (done) {
        tour = value;
        climbing = null;
      }
    }
    if (climbing) return;
  }
  const byClock = () => tourClock(tour, state.worldClockNow || Date.now());
  airship ??= {
    s: standAt === null ? byClock() : standAt * tour.total,
    matrix: new THREE.Matrix4(),
  };
  if (standAt === null) {
    const aboard = state.riding === 'airship';
    pace += ((aboard ? AIRSHIP.RIDE : 1) - pace) * (1 - Math.exp(-delta / 4));
    airship.s = (airship.s + AIRSHIP.SPEED * pace * delta) % tour.total;
    // (back in step with everyone else's after that or a pause, once it's out
    // of sight)
    if (!inView && !aboard) airship.s = byClock();
  }
  tourAt(tour, airship.s, airship);
  const eye = getCameraWorldPosition();
  const far = Math.hypot(airship.x - eye.x, airship.z - eye.z);
  inView = far < terrainUniforms.uRenderRadius.value + 200;
  for (const mesh of [body, glass, props]) {
    mesh.visible = inView;
    mesh.userData.skipWaterReflection = far > MIRROR_NEAR;
  }
  shadow.visible = far < SHADOW_NEAR;
  seconds += delta;
  // It noses up and down with the climb, and rides the air a little
  _e.set(
    -airship.climb * 0.8 + Math.sin(seconds * 0.21) * 0.012,
    airship.yaw,
    Math.sin(seconds * 0.17 + 2) * 0.014,
    'YXZ'
  );
  airship.y += Math.sin(seconds * 0.13) * 5;
  airship.matrix.compose(
    _p.set(airship.x, airship.y, airship.z),
    _q.setFromEuler(_e),
    _one
  );
  if (!inView) return;
  for (const mesh of [body, glass, shadow]) {
    mesh.setMatrixAt(0, airship.matrix);
  }
  SHIP.PROPS.forEach(([x, y, z], i) => {
    _m.makeRotationZ(seconds * (x > 0 ? 7 : -7) + i).setPosition(x, y, z);
    props.setMatrixAt(i, _m.premultiply(airship.matrix));
  });
  for (const mesh of [body, glass, props, shadow]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingSphere.center.copy(_p.setFromMatrixPosition(airship.matrix));
  }
  const lit = houseWindowGlow.value;
  const pool = lit.indexOf(Math.max(...lit)) / (lit.length - 1);
  if (glass.instanceColor.getX(0) !== pool) {
    glass.instanceColor.setX(0, pool);
    glass.instanceColor.needsUpdate = true;
  }
}
