// --- DOLPHINS ---
// Now and then, low over the sea (or sitting on it in the seaplane), a pod
// of dolphins appears ahead: they swim along just under the surface, heading
// the way you are, and take turns leaping clear of the water with a splash.
// The model is Polyfork's Dolphin (terrain-geometry.js createDolphinModel), a
// skinned mesh whose spine bones beat the tail as it swims. A few meshes, one
// draw call each, only while the pod is up. Hidden when ?traffic=0 is set.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {scene} from './scene.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {WATER_LEVEL} from './constants.js';
import {createDolphinModel, getElevation} from './terrain-geometry.js';
import {planeGroup} from './airplane.js';
import {whaleSplash} from './particles.js';
import {whaleAge} from './whales.js';

import {
  DOLPHIN_SCALE,
  DOLPHIN_SPINE,
  POD_DURATION,
  POD_MAX,
  POD_SPEED,
  stepDolphinPose,
} from './wildlife-logic.js';

// Seconds between sightings (a random wait in this range), and the first
// wait after the game starts
const POD_WAIT_MIN = 40;
const POD_WAIT_MAX = 90;
const POD_FIRST_WAIT = 15;
// Only when the plane is this low over the water (units)
const POD_MAX_HEIGHT = 600;
// How far ahead of the plane the pod appears, and how far to the side
const POD_AHEAD_MIN = 250;
const POD_AHEAD_MAX = 600;
const POD_SIDE = 200;
// The water must be at least this deep along the pod's swim (units)
const POD_MIN_DEPTH = 4;
// Not in the frozen north's pack ice
const POD_MAX_NORTH = -18000;
// The model's body centre above its belly
const BODY_Y = 0.47;

const dolphins = [];
for (let i = 0; i < POD_MAX; i++) {
  const {group, bones} = createDolphinModel(i / (POD_MAX - 1));
  group.position.y = -BODY_Y;
  const holder = new THREE.Group();
  holder.add(group);
  holder.rotation.order = 'YXZ';
  holder.scale.setScalar(DOLPHIN_SCALE);
  holder.visible = false;
  scene.add(holder);
  dolphins.push({
    holder,
    bones,
    // Place in the pod (along, across), set per sighting
    along: 0,
    across: 0,
    // Seconds until its next leap, and seconds into the current one (-1
    // while swimming)
    nextLeap: 0,
    leap: -1,
    pitch: 0,
    beat: Math.random() * Math.PI * 2,
  });
}

let wait = POD_FIRST_WAIT;
let age = -1;
let podSize = 0;
const pod = {startX: 0, startZ: 0, dirX: 0, dirZ: 1};
const lastPlane = new THREE.Vector3();
let hasLast = false;
const _fwd = new THREE.Vector3();
const _pose = {};

const rand = (a, b) => a + Math.random() * (b - a);

function deepAt(x, z) {
  return getElevation(x, z) < WATER_LEVEL - POD_MIN_DEPTH;
}

// Starts a sighting at (x, z), swimming along (dx, dz), if the sea there is
// deep enough along the pod's whole swim. Returns whether it started.
export function spawnDolphins(x, z, dx, dz, size = 0) {
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  const swim = POD_SPEED * POD_DURATION;
  for (const s of [-40, 0, swim * 0.5, swim + 30]) {
    if (!deepAt(x + dx * s, z + dz * s)) return false;
  }
  if (!deepAt(x - dz * 40, z + dx * 40) || !deepAt(x + dz * 40, z - dx * 40))
    return false;
  pod.startX = x;
  pod.startZ = z;
  pod.dirX = dx;
  pod.dirZ = dz;
  podSize = size || 3 + Math.floor(Math.random() * (POD_MAX - 2));
  dolphins.forEach((d, i) => {
    d.holder.visible = i < podSize;
    d.holder.rotation.set(0, Math.atan2(dx, dz), 0);
    // A loose cluster, a few body lengths apart
    d.along = (i % 2 ? -1 : 1) * Math.ceil(i / 2) * rand(5, 9) + rand(-2, 2);
    d.across = (i % 2 ? 1 : -1) * rand(3, 10);
    d.nextLeap = 1.5 + i * 0.45 + rand(0, 1);
    d.leap = -1;
    d.pitch = 0;
    d._prevY = undefined;
  });
  age = 0;
  return true;
}

function trySpawn() {
  const p = planeGroup.position;
  if (p.y - WATER_LEVEL > POD_MAX_HEIGHT || p.z < POD_MAX_NORTH) return;
  // The way the plane is heading, from its movement
  _fwd.set(p.x - lastPlane.x, 0, p.z - lastPlane.z);
  if (_fwd.lengthSq() < 1e-6) {
    const a = Math.random() * Math.PI * 2;
    _fwd.set(Math.sin(a), 0, Math.cos(a));
  }
  _fwd.normalize();
  const ahead = rand(POD_AHEAD_MIN, POD_AHEAD_MAX);
  const side = rand(-1, 1) * POD_SIDE;
  const x = p.x + _fwd.x * ahead - _fwd.z * side;
  const z = p.z + _fwd.z * ahead + _fwd.x * side;
  // Heading roughly the plane's way, so they race along with it
  const turn = rand(-0.4, 0.4);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  spawnDolphins(x, z, _fwd.x * c - _fwd.z * s, _fwd.x * s + _fwd.z * c);
}

// Seconds into the current sighting, or -1 between sightings
export function dolphinAge() {
  return age;
}

function hidePod() {
  age = -1;
  dolphins.forEach((d) => (d.holder.visible = false));
}

function applySpinePose(d, beat) {
  for (let k = 0; k < DOLPHIN_SPINE.length; k++) {
    const [name, amp] = DOLPHIN_SPINE[k];
    const b = d.bones[name];
    if (b) b.rotation.x = Math.sin(beat - k * 0.6) * amp;
  }
}

export function updateDolphins(delta) {
  if (ChillFlightLogic.TRAFFIC_PARAM === false) {
    if (age >= 0) {
      hidePod();
      wait = POD_FIRST_WAIT;
    }
    return;
  }
  if (state.isPaused || delta <= 0) return;
  const p = planeGroup.position;
  if (age < 0) {
    wait -= delta;
    if (wait <= 0 && hasLast && whaleAge() < 0) {
      trySpawn();
      // Look again in a few seconds if there was no open sea ahead
      wait = age >= 0 ? rand(POD_WAIT_MIN, POD_WAIT_MAX) : 4;
    }
    lastPlane.copy(p);
    hasLast = true;
    return;
  }
  lastPlane.copy(p);
  age += delta;
  const t = age;
  for (let i = 0; i < podSize; i++) {
    const d = dolphins[i];
    stepDolphinPose(d, i, pod, t, delta, WATER_LEVEL, Math.random, _pose);
    d.holder.position.set(_pose.x, _pose.y, _pose.z);
    d.holder.rotation.set(_pose.pitch, _pose.yaw, _pose.roll);
    if (_pose.splashScale > 0) {
      whaleSplash(_pose.x, _pose.z, _pose.splashScale);
    }
    applySpinePose(d, _pose.beat);
  }
  if (t >= POD_DURATION) {
    hidePod();
    wait = rand(POD_WAIT_MIN, POD_WAIT_MAX);
  }
}

if (ChillFlightLogic.TRAFFIC_PARAM !== false && dolphins.length > 0) {
  hooks.warmUps.push(async (at) => {
    const holder = dolphins[0].holder;
    const wasVisible = holder.visible;
    const prevPos = holder.position.clone();
    holder.position.copy(at);
    holder.scale.setScalar(1e-4);
    holder.visible = true;
    return () => {
      holder.position.copy(prevPos);
      holder.scale.setScalar(DOLPHIN_SCALE);
      holder.visible = wasVisible;
    };
  });
}
