// --- WHAT A SKIER RUNS INTO ---
// Ski into a signpost and it snaps: its boards and post fly off ahead of you
// in splinters and lie in the snow until you start again from the top. The
// slalom gates tear in two and the jumps' pennants are knocked out of the snow,
// and other skiers get a shove. ski-wreck-logic.js has the maths, ski.js calls it.
import * as THREE from 'three';
import {scene} from './scene.js';
import {boatMat} from './boat-models.js';
import {forkSignPieces, gateHalf} from './cable-models.js';
import {pennant} from './ski-snow.js';
import {snowFleck, snowPuff} from './particles.js';
import {playSmash, playSnowBrush, playSnowThump} from './sfx-events.js';
import {uiImpactHaptic} from './haptics.js';
import {tumble} from './ski-logic.js';
import {
  WRECK,
  hitsPole,
  hitsSign,
  shove,
  stepPiece,
} from './ski-wreck-logic.js';

const SPLINTERS = 26;
const FLYING = 64; // splinters drawn at once, the oldest first to go

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _id = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);
const _vel = {x: 0, y: 0, z: 0};
const spread = (by) => (Math.random() - 0.5) * by;

const around = new THREE.Sphere(new THREE.Vector3(), 400);
function add(mesh) {
  mesh.matrixAutoUpdate = false;
  // (a piece has its model's own, which moves with it)
  if (mesh.isInstancedMesh) mesh.boundingSphere = around;
  mesh.receiveShadow = true;
  mesh.userData.skipWaterReflection = true;
  scene.add(mesh);
  return mesh;
}

// Each broken sign's pieces: {mesh (one of its own), flat, half, q, axis, ...}
const pieces = [];
const models = new Map(); // (painted, and plain wood)
const modelsOf = (wild) => {
  if (!models.has(wild)) models.set(wild, forkSignPieces(wild));
  return models.get(wild);
};

let splinters = null; // InstancedMesh, all the small bits
const bits = [];
function makeSplinters() {
  const geo = new THREE.BoxGeometry(0.16, 0.13, 1).toNonIndexed();
  const color = new Float32Array(geo.attributes.position.count * 3);
  const wood = new THREE.Color(0xb98a55);
  for (let i = 0; i < color.length; i += 3) wood.toArray(color, i);
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.deleteAttribute('uv');
  splinters = add(new THREE.InstancedMesh(geo, boatMat, FLYING));
  splinters.name = 'ski-splinters';
  splinters.count = 0;
}

function launch(p, s, kick) {
  // On ahead of you, up, and out to either side of where you hit it
  p.vx = s.vx * (0.3 + Math.random() * 0.45) + spread(kick);
  p.vz = s.vz * (0.3 + Math.random() * 0.45) + spread(kick);
  p.vy = Math.max(0, s.vy) + 7 + Math.random() * 11;
  p.spin = (4 + Math.random() * 9) * (Math.random() < 0.5 ? -1 : 1);
  p.axis = new THREE.Vector3(spread(2), spread(1), spread(2)).normalize();
  p.still = p.lain = false;
}

function smash(car, at, s) {
  const y = car.snow.ground(at.x, at.z);
  const wild = at !== car.signAt || !!car.line.wild;
  car.breakSign(at, true);
  _q.setFromAxisAngle(_n.set(0, 1, 0), at.yaw);
  for (const {geo, at: c, flat, half} of modelsOf(wild)) {
    const mesh = add(new THREE.Mesh(geo, boatMat));
    mesh.name = 'ski-sign-piece';
    _v.set(...c).applyQuaternion(_q);
    const p = {mesh, flat, half, q: _q.clone(), ground: car.snow.ground};
    Object.assign(p, {x: at.x + _v.x, y: y + _v.y, z: at.z + _v.z});
    launch(p, s, 16);
    if (flat === 'stump') p.still = true;
    pieces.push(p);
    place(p);
  }
  if (!splinters) makeSplinters();
  for (let k = 0; k < SPLINTERS; k++) {
    if (bits.length >= FLYING) bits.shift();
    const q = new THREE.Quaternion().random();
    const p = {q, half: 0.08, flat: 'y', ground: car.snow.ground};
    p.size = 0.6 + Math.random() * 1.3;
    p.x = at.x + spread(3);
    p.y = y + 2 + Math.random() * 8;
    p.z = at.z + spread(3);
    launch(p, s, 34);
    bits.push(p);
  }
  for (let k = 0; k < 12; k++) {
    _vel.x = s.vx * 0.3 + spread(20);
    _vel.y = 4 + Math.random() * 10;
    _vel.z = s.vz * 0.3 + spread(20);
    const px = at.x + spread(4);
    const pz = at.z + spread(4);
    const py = y + 1 + Math.random() * 9;
    snowPuff(px, py, pz, _vel, 1.4 + Math.random() * 2, 0.5);
    snowFleck(px, py, pz, _vel, 0.5, 0.5);
  }
  playSmash(false, 0.9, 0.55);
  playSnowThump(0.5);
  uiImpactHaptic('HEAVY');
}

function place({mesh, x, y, z, q}) {
  mesh.matrix.compose(_v.set(x, y, z), q, _one);
  mesh.matrixWorldNeedsUpdate = true;
}

function step(p, delta) {
  if (p.still) return false;
  const hard = stepPiece(p, delta, p.ground, p.half);
  _q.setFromAxisAngle(p.axis, p.spin * delta);
  p.q.premultiply(_q);
  if (p.lain) {
    // Coming to lie along the snow: a board on its face, a post on its side
    const {x, z} = p;
    _n.set(
      p.ground(x - 2, z) - p.ground(x + 2, z),
      4,
      p.ground(x, z - 2) - p.ground(x, z + 2)
    ).normalize();
    const board = p.flat !== 'y'; // (or cloth)
    _v.set(p.flat === 'x' ? 1 : 0, board ? 0 : 1, p.flat === 'z' ? 1 : 0);
    _v.applyQuaternion(p.q);
    if (board) {
      if (_v.dot(_n) < 0) _n.negate();
    } else {
      _n.multiplyScalar(-_v.dot(_n)).add(_v);
      if (_n.lengthSq() < 1e-4) _n.set(1, 0, 0);
      _n.normalize();
    }
    _q.setFromUnitVectors(_v, _n);
    if (!p.still) _q.slerp(_id, Math.exp(-delta * 9));
    p.q.premultiply(_q);
  }
  p.hard = hard;
  return true;
}

// What's light: out of the snow, end over end, and you hardly notice
function knocked(pole, s) {
  pole.broken = true;
  pole.stand(pole);
  down.push(pole);
  s.vx *= WRECK.LIGHT;
  s.vz *= WRECK.LIGHT;
  playSmash(false, 0.4, 0.45);
  playSnowBrush(0.5);
  uiImpactHaptic('MEDIUM');
  for (const {x, z} of new Set([pole.a, pole.b])) {
    for (let k = 0; k < 5; k++) {
      _vel.x = s.vx * 0.3 + spread(12);
      _vel.y = 5 + Math.random() * 8;
      _vel.z = s.vz * 0.3 + spread(12);
      snowPuff(x, pole.y + 0.5, z, _vel, 1.2 + Math.random() * 1.4, 0.5);
    }
  }
}

// A gate tears in two, the half you hit going further
function tearGate(car, gate, s, t) {
  const {a, b, hex} = gate;
  const along = Math.atan2(-(b.z - a.z), b.x - a.x);
  const model = lightModel(hex, () => gateHalf(hex));
  [a, b].forEach((foot, k) => {
    _q.setFromAxisAngle(_n.set(0, 1, 0), along + (k ? Math.PI : 0));
    const y = car.snow.ground(foot.x, foot.z);
    const near = 1 - Math.abs(t - k);
    throwLight(car, model, 'z', {x: foot.x, y, z: foot.z}, s, near);
  });
  knocked(gate, s);
}

function knockFlag(car, pole, s) {
  _q.setFromAxisAngle(_n.set(0, 1, 0), pole.yaw);
  const model = lightModel('flag', () => pennant(-1));
  throwLight(car, model, 'x', {...pole.a, y: pole.y}, s, 1);
  knocked(pole, s);
}

// (each about its own middle, and where that was)
function lightModel(key, make) {
  if (!models.has(key)) {
    const geo = make();
    geo.computeBoundingBox();
    const at = geo.boundingBox.getCenter(new THREE.Vector3());
    geo.translate(-at.x, -at.y, -at.z);
    geo.computeBoundingSphere();
    models.set(key, {geo, at});
  }
  return models.get(key);
}

// Turned as _q has it, its foot at `foot`; `near` (0 to 1) how squarely hit
function throwLight(car, {geo, at}, flat, foot, s, near) {
  const mesh = add(new THREE.Mesh(geo, boatMat));
  mesh.name = 'ski-light-piece';
  _v.copy(at).applyQuaternion(_q);
  const p = {mesh, flat, half: 0.2, q: _q.clone(), ground: car.snow.ground};
  Object.assign(p, {x: foot.x + _v.x, y: foot.y + _v.y, z: foot.z + _v.z});
  launch(p, s, 0);
  // Batted on ahead a little quicker than you go, so you see it fly
  const hard = 0.55 + 0.45 * near;
  const fast = hard * (1.15 + Math.random() * 0.25);
  p.vx = s.vx * fast + spread(16);
  p.vz = s.vz * fast + spread(16);
  p.vy = s.vy + (16 + Math.random() * 7) * hard;
  // The skis take its foot: it goes over backwards, away from you
  p.axis.set(-s.vz, spread(s.speed * 0.5), s.vx).normalize();
  p.spin = (5 + Math.random() * 4) * hard;
  pieces.push(p);
  place(p);
}

const down = []; // what's been knocked out of the snow
/** Whatever you ran into between `from` and where `s` is now. Returns how
 *  hard you went into another skier, or -1. */
export function smashThrough(car, s, from) {
  around.center.set(s.x, s.y, s.z);
  const signs = car.signAt ? [car.signAt, ...car.branchesAt] : [];
  for (const at of signs) {
    if (at.broken || Math.hypot(at.x - s.x, at.z - s.z) > 24) continue;
    const hit = hitsSign(s, from, at, car.snow.ground(at.x, at.z));
    if (!hit) continue;
    if (s.speed < WRECK.SLOW) {
      // Too slow to break it
      if (hit === 'post') Object.assign(s, {x: from.x, z: from.z});
      continue;
    }
    smash(car, at, s);
    if (hit === 'post') {
      tumble(s);
    } else {
      s.vx *= WRECK.KEEP;
      s.vz *= WRECK.KEEP;
      s.bendRate += 5;
    }
  }
  for (const gate of car.gatesAt) {
    const t = hitsPole(gate, s, from);
    if (t >= 0) tearGate(car, gate, s, t);
  }
  for (const pole of car.snow.poles) {
    if (pole && hitsPole(pole, s, from) >= 0) knockFlag(car, pole, s);
  }
  let most = -1;
  if (!(s.fallen > 0)) {
    for (const p of car.people) {
      if (p.end > 0.5) most = Math.max(most, shove(s, p));
    }
  }
  return most;
}

/** Each frame while skiing. */
export function stepWreck(delta) {
  delta = Math.min(delta, 0.1); // (as far as you go in a frame: ski.js)
  for (const p of pieces) {
    if (!step(p, delta)) continue;
    place(p);
    if (p.hard > 9) {
      _vel.x = _vel.z = 0;
      _vel.y = 4;
      snowPuff(p.x, p.y, p.z, _vel, 1.6, 0.45);
    }
  }
  if (!bits.length) return;
  bits.forEach((p, i) => {
    step(p, delta);
    _m.compose(_v.set(p.x, p.y, p.z), p.q, _s.set(1, 1, p.size));
    splinters.setMatrixAt(i, _m);
  });
  splinters.count = bits.length;
  splinters.instanceMatrix.needsUpdate = true;
}

/** Everything stands as it did, for another run. */
export function mendAll(car) {
  for (const {mesh} of pieces) scene.remove(mesh);
  pieces.length = bits.length = 0;
  if (splinters) splinters.count = 0;
  for (const pole of down) {
    pole.broken = false;
    pole.stand(pole);
  }
  down.length = 0;
  for (const at of [car.signAt, ...car.branchesAt]) {
    if (at?.broken) car.breakSign(at, false);
  }
}
