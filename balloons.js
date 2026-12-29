// --- BALLOONS: IN THE WORLD ---
// The balloon battle's balloons (balloon-logic.js has the rules,
// multiplayer.js runs the game): bright low poly balloons on short strings,
// bobbing in place, gold ones a little bigger with a warm glow. Taken ones
// go with a burst of confetti in their colour and a chime, and trail
// behind whoever holds them, smaller. A marker at the screen's edge points
// to the nearest free one (or a rival's trail once none are left), with
// how far it is.
import * as THREE from 'three';
import {scene} from './scene.js';
import {getCameraWorldPosition} from './sky.js';
import {sparkBurst} from './particles.js';
import {playBalloonLost, playBalloonPop} from './sfx-events.js';
import {formatDistance, screenPlacement} from './waypoint.js';
import {BALLOON, balloonAt, ownBalloonShown} from './balloon-logic.js';
import {t} from './i18n.js';

const COLORS = [0xff4d5e, 0x3fa9ff, 0xffd23f, 0x7bd66b, 0xff8fd0, 0xa07bff];
const GOLD = 0xffc23d;

// A teardrop: a lathe of a rounded profile, narrowing to a knot at the
// bottom; size 1 is a balloon 1 unit across its middle
function balloonGeometry() {
  const pts = [];
  const N = 9;
  for (let k = 0; k <= N; k++) {
    const a = (k / N) * Math.PI;
    // From the knot (bottom) to the top: wider above the middle
    const y = -Math.cos(a) * 1.15 + 0.1;
    const r = Math.sin(a) * (1 - 0.28 * Math.cos(a) ** 3) * (k === 0 ? 0 : 1);
    pts.push(new THREE.Vector2(Math.max(0.0001, r), y));
  }
  const body = new THREE.LatheGeometry(pts, 10);
  const knot = new THREE.ConeGeometry(0.16, 0.22, 6);
  knot.translate(0, -1.12, 0);
  const merged = mergeTwo(body, knot);
  body.dispose();
  knot.dispose();
  return merged;
}

// Two non-indexed geometries as one (position + normal), flat shaded
function mergeTwo(a, b) {
  const pa = a.toNonIndexed();
  const pb = b.toNonIndexed();
  const pos = new Float32Array(
    pa.attributes.position.array.length + pb.attributes.position.array.length
  );
  pos.set(pa.attributes.position.array, 0);
  pos.set(pb.attributes.position.array, pa.attributes.position.array.length);
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.computeVertexNormals();
  pa.dispose();
  pb.dispose();
  return out;
}

const STRING_LENGTH = 1.6;
// The knot, below a balloon's middle, where its string starts
const KNOT = 1.2;
// How far a towed balloon leans back (0: upright, 1: 45 degrees)
const LEAN = 0.55;
// How thick a towed string is, and how much it ripples (a dangling one's
// go with its balloon's size)
const TOW_WIDTH = 5;

// A string 1 long hanging down from the origin, with a lazy ripple to it
function stringGeometry() {
  const g = new THREE.CylinderGeometry(0.03, 0.03, 1, 3, 8, true);
  g.translate(0, -0.5, 0);
  const pos = g.attributes.position;
  for (let k = 0; k < pos.count; k++) {
    const d = -pos.getY(k);
    // Still at both ends, where it's tied
    const sway = Math.sin(d * Math.PI) * 0.12;
    pos.setX(k, pos.getX(k) + Math.sin(d * Math.PI * 2) * 0.12);
    pos.setZ(k, pos.getZ(k) + sway);
  }
  return g;
}

let bodyGeo = null;
let stringGeo = null;
let plainMesh = null;
let goldMesh = null;
let stringMesh = null;
// The round showing: {balloons, popped, out(wave)} and each balloon's slot
let shown = null;
const slotOf = new Map();
let marker = null;
let markerText = null;
let markerKey = '';
// The last pop here, for a quick run of them to climb in pitch
let lastPopAt = -Infinity;
let chain = 0;

function ensureMeshes(capacity) {
  if (plainMesh && plainMesh.count >= 0 && plainMesh.userData.cap >= capacity) {
    return;
  }
  disposeMeshes();
  bodyGeo ??= balloonGeometry();
  stringGeo ??= stringGeometry();
  const plainMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    flatShading: true,
    // Seen through haze from across the arena, as a race's next gate is
    fog: false,
  });
  const goldMat = new THREE.MeshLambertMaterial({
    color: GOLD,
    emissive: 0x8a5a00,
    flatShading: true,
    fog: false,
  });
  const stringMat = new THREE.MeshBasicMaterial({color: 0xf4f0e8});
  plainMesh = new THREE.InstancedMesh(bodyGeo, plainMat, capacity);
  goldMesh = new THREE.InstancedMesh(bodyGeo, goldMat, capacity);
  stringMesh = new THREE.InstancedMesh(stringGeo, stringMat, capacity * 2);
  for (const m of [plainMesh, goldMesh, stringMesh]) {
    m.userData.cap = capacity;
    m.frustumCulled = false;
    m.count = 0;
    m.name = 'balloons';
    scene.add(m);
  }
  const color = new THREE.Color();
  for (let k = 0; k < capacity; k++) {
    plainMesh.setColorAt(k, color.setHex(COLORS[k % COLORS.length]));
  }
  plainMesh.instanceColor.needsUpdate = true;
}

function disposeMeshes() {
  for (const m of [plainMesh, goldMesh, stringMesh]) {
    if (!m) continue;
    scene.remove(m);
    m.material.dispose();
    m.dispose();
  }
  plainMesh = goldMesh = stringMesh = null;
}

function ensureMarker() {
  if (marker) return;
  const parent = document.getElementById('friend-markers');
  if (!parent) return;
  marker = document.createElement('div');
  marker.className = 'friend-marker race-marker balloon-marker';
  marker.hidden = true;
  const mark = document.createElement('div');
  mark.className = 'friend-mark';
  markerText = document.createElement('div');
  markerText.className = 'friend-text';
  marker.append(mark, markerText);
  marker.style.setProperty('--friend-color', '#ff4d5e');
  parent.append(marker);
}

/** A balloon's colour (hex), as drawn. */
export function balloonColor(b) {
  return b.gold ? GOLD : COLORS[(slotOf.get(b.i) ?? b.i) % COLORS.length];
}

/**
 * Shows a round's balloons ([{i, x, y, z, gold, wave, phase}] from
 * balloonLayout); `popped` is the live claims ({i: {by, at}}), and
 * out(wave) whether a wave is out yet.
 */
export function showBalloons(balloons, popped, out) {
  hideBalloons();
  shown = {balloons, popped, out};
  slotOf.clear();
  let plain = 0;
  for (const b of balloons) if (!b.gold) slotOf.set(b.i, plain++);
  ensureMeshes(balloons.length);
  ensureMarker();
  chain = 0;
  lastPopAt = -Infinity;
}

/** Takes the balloons away (the round over, or leaving). */
export function hideBalloons() {
  shown = null;
  for (const m of [plainMesh, goldMesh, stringMesh]) if (m) m.count = 0;
  if (marker) marker.hidden = true;
  markerKey = '';
}

/**
 * A balloon going pop at `at` ({x, y, z}): confetti in its colour; `mine`
 * (this player popped it) adds the chime, climbing on a quick run.
 */
export function popBalloon(b, at, mine) {
  const c = new THREE.Color(balloonColor(b));
  const light = c.clone().lerp(new THREE.Color(0xffffff), 0.5);
  sparkBurst(at.x, at.y, at.z, b.gold ? 34 : 22, c, light, 26, -30, 1.6);
  if (!mine) return;
  const now = performance.now();
  chain = now - lastPopAt < BALLOON.CHAIN_MS ? chain + 1 : 0;
  lastPopAt = now;
  playBalloonPop(chain, b.gold);
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _at = {x: 0, y: 0, z: 0};
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const _axis = new THREE.Vector3();
const _knot = new THREE.Vector3();
const _to = new THREE.Vector3();
const _spin = new THREE.Quaternion();

/** One of this player's balloons stolen: a falling pair of notes. */
export function lostBalloon() {
  playBalloonLost();
}

/**
 * Places the balloons, each frame, `sinceGo` ms into the round: free ones
 * where they float, taken ones where `trailed` ({i: {x, y, z, by, drawn}})
 * has them: behind whoever holds them, leaning back, each one's string tied
 * to the one ahead and the first one's to the plane.
 * `from` is the player, for the marker; `me` their id, so their own trail
 * isn't marked.
 */
export function updateBalloons(from, sinceGo, trailed = new Map(), me = '') {
  if (!shown || !plainMesh) return;
  const {balloons, popped, out} = shown;
  let nPlain = 0;
  let nGold = 0;
  let nString = 0;
  let nearest = null;
  let nearestD = Infinity;
  const s = Math.max(0, sinceGo) / 1000;
  let nearestFree = null;
  const eye = getCameraWorldPosition();
  const view = eye.distanceTo(from);
  for (const b of balloons) {
    let size = b.gold ? BALLOON.GOLD_SIZE : BALLOON.SIZE;
    const taken = popped[b.i] ? trailed.get(b.i) : null;
    const free = !popped[b.i];
    if (free) {
      if (!out(b.wave)) continue;
      balloonAt(b, sinceGo, _at);
      // A slow lean with the sway, and a lazy turn
      _e.set(
        Math.sin(s * 0.7 + b.phase) * 0.08,
        s * 0.2 + b.phase,
        Math.cos(s * 0.6 + b.phase) * 0.08
      );
      _q.setFromEuler(_e);
      _p.set(_at.x, _at.y, _at.z);
    } else {
      if (!taken) continue;
      const {drawn} = taken;
      _p.set(drawn.x, drawn.y, drawn.z);
      size *= drawn.scale;
      if (taken.by === me) size *= ownBalloonShown(eye.distanceTo(_p), view);
      // Leaning back from whatever's towing it, swaying a little
      _axis.set(drawn.x - drawn.tie.x, 0, drawn.z - drawn.tie.z);
      if (_axis.lengthSq() > 1e-6) _axis.normalize().multiplyScalar(LEAN);
      _axis.x += Math.sin(s * 1.3 + b.phase) * 0.08;
      _axis.z += Math.cos(s * 1.1 + b.phase) * 0.08;
      _axis.y = 1;
      _axis.normalize();
      _q.setFromUnitVectors(UP, _axis);
      _q.multiply(_spin.setFromAxisAngle(UP, s * 0.2 + b.phase));
      // Its knot, for its string and the next one's
      _knot.copy(_p).addScaledVector(_axis, -KNOT * size);
      drawn.knot = {x: _knot.x, y: _knot.y, z: _knot.z};
      _at.x = taken.x;
      _at.y = taken.y;
      _at.z = taken.z;
      // Shrunk away, right by the camera (its string too)
      drawn.gone = size < 0.05;
      if (drawn.gone) continue;
    }
    _s.setScalar(size);
    _m.compose(_p, _q, _s);
    if (b.gold) goldMesh.setMatrixAt(nGold++, _m);
    else plainMesh.setMatrixAt(nPlain++, _m);
    // The plain ones' colours go by slot: keep each in its own
    if (!b.gold) {
      const k = nPlain - 1;
      const want = COLORS[slotOf.get(b.i) % COLORS.length];
      plainMesh.getColorAt(k, _c);
      if (_c.getHex() !== want) {
        plainMesh.setColorAt(k, _c.setHex(want));
        plainMesh.instanceColor.needsUpdate = true;
      }
    }
    if (free) {
      _knot
        .set(0, -KNOT * size, 0)
        .applyQuaternion(_q)
        .add(_p);
      _s.set(size, size * STRING_LENGTH, size);
      _m.compose(_knot, _q, _s);
      stringMesh.setMatrixAt(nString++, _m);
    }
    if (taken?.by === me) continue;
    _p.set(_at.x, _at.y, _at.z);
    const d = from.distanceToSquared(_p);
    if (free && d < (nearestFree?.d ?? Infinity)) {
      nearestFree = {b, x: _at.x, y: _at.y, z: _at.z, d};
    }
    if (d < nearestD) {
      nearestD = d;
      nearest = {b, x: _at.x, y: _at.y, z: _at.z};
    }
  }
  // The towed ones' strings, now every knot is placed
  for (const [i, {drawn}] of trailed) {
    if (!drawn.knot || drawn.gone || !popped[i]) continue;
    const tie = drawn.tie.tail ? drawn.tie : drawn.tie.knot;
    if (!tie) continue;
    _knot.copy(drawn.knot);
    _to.copy(tie).sub(_knot);
    const length = _to.length();
    if (length < 0.01) continue;
    _q.setFromUnitVectors(DOWN, _to.divideScalar(length));
    const w = TOW_WIDTH * (drawn.scale / BALLOON.TRAIL_SCALE);
    _m.compose(_knot, _q, _s.set(w, length, w));
    stringMesh.setMatrixAt(nString++, _m);
  }
  // Free balloons first; once they're all taken, the nearest rival's
  if (nearestFree) nearest = nearestFree;
  plainMesh.count = nPlain;
  goldMesh.count = nGold;
  stringMesh.count = nString;
  for (const m of [plainMesh, goldMesh, stringMesh]) {
    m.instanceMatrix.needsUpdate = true;
  }
  placeMarker(from, nearest);
}

function placeMarker(from, nearest) {
  if (!marker) return;
  if (!nearest) {
    marker.hidden = true;
    return;
  }
  const place = screenPlacement(nearest.x, nearest.y, nearest.z);
  // On screen and close: the balloon speaks for itself
  const dist = Math.sqrt(
    from.distanceToSquared(_p.set(nearest.x, nearest.y, nearest.z))
  );
  if (place.onScreen && dist < 250) {
    marker.hidden = true;
    return;
  }
  marker.hidden = false;
  marker.classList.toggle('offscreen', !place.onScreen);
  marker.style.transform = `translate(${place.sx.toFixed(1)}px, ${place.sy.toFixed(1)}px)`;
  if (!place.onScreen) {
    marker.style.setProperty('--friend-angle', `${place.angle.toFixed(3)}rad`);
  }
  const w = window.innerWidth;
  const along = THREE.MathUtils.clamp((place.sx - 80) / (w - 160), 0, 1);
  marker.style.setProperty('--friend-shift', `${(-100 * along).toFixed(0)}%`);
  const color = nearest.b.gold ? '#ffc23d' : '#ff4d5e';
  const key = `${nearest.b.gold}|${formatDistance(dist)}`;
  if (key === markerKey) return;
  markerKey = key;
  marker.style.setProperty('--friend-color', color);
  markerText.textContent = `${nearest.b.gold ? t('Gold balloon') : t('Balloon')} · ${formatDistance(dist)}`;
}

/**
 * A row of balloons for the model debug page (debug/debug-models.html):
 * each plain colour and a gold one, `size` across their middles.
 */
export function buildBalloonPreview(size = 4) {
  bodyGeo ??= balloonGeometry();
  const group = new THREE.Group();
  const string = stringGeometry();
  string.scale(1, STRING_LENGTH, 1);
  string.translate(0, -KNOT, 0);
  const stringMat = new THREE.MeshBasicMaterial({color: 0xf4f0e8});
  const all = [...COLORS, GOLD];
  all.forEach((color, k) => {
    const gold = color === GOLD;
    const mat = new THREE.MeshLambertMaterial({
      color,
      emissive: gold ? 0x8a5a00 : 0x000000,
      flatShading: true,
    });
    const s = gold ? (size * BALLOON.GOLD_SIZE) / BALLOON.SIZE : size;
    const body = new THREE.Mesh(bodyGeo, mat);
    const str = new THREE.Mesh(string, stringMat);
    for (const m of [body, str]) {
      m.scale.setScalar(s);
      m.position.set((k - (all.length - 1) / 2) * size * 2.6, size * 2, 0);
      group.add(m);
    }
  });
  return group;
}

/** Hides the marker (paused, or in VR), keeping the balloons. */
export function hideBalloonMarker() {
  if (marker) marker.hidden = true;
}
