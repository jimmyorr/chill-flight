// --- AIR TRAFFIC ---
// A few other planes flying around, so the player occasionally spots someone
// else up there (issue #86). Each appears far off in the haze, wanders across
// the player's part of the sky and is removed once it's well past
// (traffic-logic.js has the flight math). They fly the game's own models in
// random liveries, and show navigation lights at night. Zen mode hides them
// (zen.js calls setTrafficEnabled), and ?traffic=0/1 sets them for one visit,
// overriding zen. The buggies on the highways (road-traffic.js) follow the
// same switch; ?traffic=0 also hides moving wildlife (whales, dolphins, birds
// and fireflies) for repeatable renders and benchmarks, while zen keeps them.
import * as THREE from 'three';
import {Achievements} from './achievements.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {getCameraWorldPosition} from './sky.js';
import {planeGroup} from './airplane.js';
import {
  buildPlaneModel,
  isLiveryMaterial,
  wingtipPoints,
} from './plane-models.js';
import {getElevation} from './terrain-geometry.js';
import {hooks} from './hooks.js';
import {fadePush} from './bumps-logic.js';
import {
  TRAFFIC_TYPES,
  isTrafficPlaneGone,
  spawnTrafficPlane,
  stepTrafficPlane,
} from './traffic-logic.js';

const MAX_PLANES = 3;
// Seconds before the next plane appears, so they come and go rather than
// arriving in a crowd
const SPAWN_DELAY_MIN = 15;
const SPAWN_DELAY_MAX = 45;
const FIRST_SPAWN_DELAY = 5;
// Wingman's best: the longest stretch within this of a plane (its goal is
// in achievements.js)
const WINGMAN_DISTANCE = 150;

let enabled = ChillFlightLogic.TRAFFIC_PARAM ?? true;
const planes = [];
let spawnTimer = FIRST_SPAWN_DELAY;
// The player's velocity, so new planes aim for where they'll be
const lastCenter = new THREE.Vector3();
const velocity = new THREE.Vector3();
let hasLastCenter = false;
const MAX_TRACKED_SPEED = 400; // units/s; faster is a teleport, not flight

// Navigation lights: red on the left wingtip, green on the right and a white
// strobe on the tail. Sprites of a fixed size on screen, so a plane far off
// at night is still a few points of light.
function glowTexture() {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  );
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}
const glow = glowTexture();
const lightMat = (color) =>
  new THREE.SpriteMaterial({
    map: glow,
    color,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: false,
    opacity: 0,
  });
const navMats = {
  red: lightMat(0xff3030),
  green: lightMat(0x30ff60),
  strobe: lightMat(0xffffff),
};
const NAV_LIGHT_SIZE = 0.012;

function addNavLight(group, mat, x, y, z) {
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(NAV_LIGHT_SIZE, NAV_LIGHT_SIZE, 1);
  sprite.position.set(x, y, z);
  sprite.renderOrder = 3;
  group.add(sprite);
  return sprite;
}

const _box = new THREE.Box3();
const _planePos = new THREE.Vector3();

function buildPlane(p) {
  const group = new THREE.Group();
  group.rotation.order = 'YXZ'; // as the player's plane
  const model = buildPlaneModel(p.type, p.livery);
  group.add(model);

  const [left, right] = wingtipPoints(model);
  addNavLight(group, navMats.red, left.x, left.y, left.z);
  addNavLight(group, navMats.green, right.x, right.y, right.z);
  _box.setFromObject(model);
  // Each plane's strobe flashes on its own rhythm, not in step with the
  // others
  group.userData.strobe = addNavLight(
    group,
    navMats.strobe,
    0,
    _box.max.y,
    _box.max.z
  );
  group.userData.strobePeriod = 1 + Math.random() * 0.4;
  group.userData.strobePhase = Math.random() * 2;

  group.userData.props = model.propGroups || [model.propGroup];
  scene.add(group);
  return group;
}

// Planes that flew off, kept by type for the next one: building a plane
// took 20-30 ms (a visible hitch every 15-45 s), so a new arrival reuses one
// that left, in its old livery. At most one of each type is kept.
const spare = new Map();

function retirePlane(p) {
  scene.remove(p.group);
  if (spare.has(p.type)) disposePlane(p.group);
  else spare.set(p.type, {group: p.group, livery: p.livery});
}

function takeSpare(p) {
  const s = spare.get(p.type);
  if (!s) return null;
  spare.delete(p.type);
  p.livery = s.livery;
  scene.add(s.group);
  return s.group;
}

function disposePlane(group) {
  scene.remove(group);
  const shared = new Set(Object.values(navMats));
  group.traverse((child) => {
    if (!child.isSprite && child.geometry) child.geometry.dispose();
    if (
      child.material &&
      !shared.has(child.material) &&
      !isLiveryMaterial(child.material)
    ) {
      child.material.dispose();
    }
  });
}

// For the loading screen's warm-up (hooks.warmUps): one plane of each type
// by the player's plane, nav lights showing, so their shaders (and shadows')
// compile then rather than when the first plane flies into view. They're kept
// as the first spares
let setOut = false;
hooks.warmUps.push(async () => {
  if (!enabled || setOut) return null;
  setOut = true;
  const ready = TRAFFIC_TYPES.map((type) => {
    const livery = Math.floor(
      Math.random() * ChillFlightLogic.PLANE_COLORS.length
    );
    const group = buildPlane({type, livery});
    group.position.copy(planeGroup.position);
    return {type, livery, group};
  });
  const opacities = Object.values(navMats).map((m) => m.opacity);
  for (const m of Object.values(navMats)) m.opacity = 1;
  return () => {
    for (const p of ready) retirePlane(p);
    Object.values(navMats).forEach((m, i) => (m.opacity = opacities[i]));
  };
});

function removeAll() {
  for (const p of planes) disposePlane(p.group);
  planes.length = 0;
  for (const s of spare.values()) disposePlane(s.group);
  spare.clear();
}

export function setTrafficEnabled(on) {
  if (ChillFlightLogic.TRAFFIC_PARAM !== null || on === enabled) return;
  enabled = on;
  if (!on) removeAll();
  spawnTimer = FIRST_SPAWN_DELAY;
}

// Whether the traffic is on (the cars on the roads, road-traffic.js,
// follow it)
export function trafficEnabled() {
  return enabled;
}

// Each plane flying now, for bumps (bumps.js): fn(plane), a traffic-logic
// plane {x, y, z, heading, bank, speed, ...} to read and push
export function forEachTrafficPlane(fn) {
  for (const p of planes) fn(p);
}

// How many other planes are flying now (for the debug panel)
export function trafficCount() {
  return planes.length;
}

// Called once per frame while flying (not while paused)
export function updateTraffic(delta) {
  if (!enabled) return;
  const center = state.isFreeCamera
    ? getCameraWorldPosition()
    : planeGroup.position;
  if (hasLastCenter && delta > 0) {
    velocity.subVectors(center, lastCenter).divideScalar(delta);
    if (velocity.length() > MAX_TRACKED_SPEED) velocity.set(0, 0, 0);
  }
  lastCenter.copy(center);
  hasLastCenter = true;

  spawnTimer -= delta;
  if (spawnTimer <= 0 && planes.length < MAX_PLANES) {
    const p = spawnTrafficPlane(
      Math.random,
      center.x,
      center.z,
      getElevation,
      ChillFlightLogic.PLANE_COLORS.length,
      velocity.x,
      velocity.z
    );
    p.group = takeSpare(p) || buildPlane(p);
    planes.push(p);
    spawnTimer =
      SPAWN_DELAY_MIN + Math.random() * (SPAWN_DELAY_MAX - SPAWN_DELAY_MIN);
  }

  // Lights show as the day fades; strobes flash briefly every 1-1.4 s
  const night = 1 - THREE.MathUtils.smoothstep(state.dayFactor, 0.3, 0.8);
  navMats.red.opacity = navMats.green.opacity = navMats.strobe.opacity = night;
  navMats.red.visible = navMats.green.visible = night > 0.001;
  const now = performance.now() / 1000;

  // Planes pace the player's plane (not the free camera)
  const player = state.isFreeCamera
    ? null
    : {
        x: center.x,
        y: center.y,
        z: center.z,
        speed: Math.hypot(velocity.x, velocity.z),
      };
  for (let i = planes.length - 1; i >= 0; i--) {
    const p = planes[i];
    stepTrafficPlane(p, delta, getElevation, player);
    // A bump's push (bumps.js), fading
    if (p.push) {
      p.x += p.push.x * delta;
      p.y += p.push.y * delta;
      p.z += p.push.z * delta;
      for (const k of ['x', 'y', 'z']) p.push[k] = fadePush(p.push[k], delta);
      if (Math.hypot(p.push.x, p.push.y, p.push.z) < 1) p.push = null;
    }
    if (isTrafficPlaneGone(p, center.x, center.z)) {
      retirePlane(p);
      planes.splice(i, 1);
      continue;
    }
    if (!state.isFreeCamera) {
      const near =
        planeGroup.position.distanceToSquared(_planePos.set(p.x, p.y, p.z)) <
        WINGMAN_DISTANCE * WINGMAN_DISTANCE;
      p.nearTime = near ? (p.nearTime || 0) + delta : 0;
      if (p.nearTime > 0) Achievements.recordBest('wingman', p.nearTime);
    }
    const g = p.group;
    g.userData.strobe.visible =
      (now + g.userData.strobePhase) % g.userData.strobePeriod < 0.08;
    g.position.set(p.x, p.y, p.z);
    g.rotation.set(p.pitch, p.heading, p.bank);
    const spin = p.speed * delta * 0.15;
    for (const prop of g.userData.props) if (prop) prop.rotation.z += spin;
  }
}
